import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Layers, Loader2, ShieldCheck } from 'lucide-react';
import type {
  BalloonItem,
  BalloonSource,
  BalloonStyle,
  NormalizedPoint,
  NormalizedRect,
  OcrRotation,
  ToolMode,
  ZoneGridConfig,
} from '../types';
import {
  clamp01,
  computeDrawingZone,
  computeLeaderSegment,
  normalizeRect,
} from '../utils/coordinateMath';
import { recognizeCanvasRegion } from '../utils/ocrEngine';
import {
  extractVectorTextInBox,
  renderPdfPageToCanvas,
  type PdfDocumentProxy,
  type RenderedPageMetrics,
} from '../utils/pdfEngine';

interface DrawingCanvasProps {
  pdfDoc: PdfDocumentProxy | null;
  currentPage: number;
  zoom: number;
  tool: ToolMode;
  ocrRotation: OcrRotation;
  balloons: BalloonItem[];
  balloonStyle: BalloonStyle;
  zoneGrid: ZoneGridConfig;
  selectedId: string | null;
  isLoadingDoc: boolean;
  isOcrRunning: boolean;
  onSetOcrRunning: (running: boolean) => void;
  onSelectBalloon: (id: string | null) => void;
  onAddManualBalloon: (nx: number, ny: number) => void;
  onAddCapturedBalloon: (box: NormalizedRect, text: string, source: BalloonSource) => void;
  onMoveBalloon: (id: string, nx: number, ny: number) => void;
  onOpenFile: (file: File) => void;
  onLoadSample: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const DrawingCanvas: React.FC<DrawingCanvasProps> = ({
  pdfDoc,
  currentPage,
  zoom,
  tool,
  ocrRotation,
  balloons,
  balloonStyle,
  zoneGrid,
  selectedId,
  isLoadingDoc,
  isOcrRunning,
  onSetOcrRunning,
  onSelectBalloon,
  onAddManualBalloon,
  onAddCapturedBalloon,
  onMoveBalloon,
  onOpenFile,
  onLoadSample,
  onNotify,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [metrics, setMetrics] = useState<RenderedPageMetrics | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Live rubber-band box capture state
  const [draftBoxStart, setDraftBoxStart] = useState<NormalizedPoint | null>(null);
  const [draftBoxEnd, setDraftBoxEnd] = useState<NormalizedPoint | null>(null);

  // Live balloon drag state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragPos, setDragPos] = useState<NormalizedPoint | null>(null);

  // Live cursor zone readout
  const [cursorZone, setCursorZone] = useState<string>('');

  // Render active PDF page whenever pdfDoc, currentPage, or zoom changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!pdfDoc || !canvas) {
      setMetrics(null);
      return;
    }

    const token: { cancelled: boolean; cancel?: () => void } = { cancelled: false };
    setIsRendering(true);

    renderPdfPageToCanvas(pdfDoc, currentPage, zoom, canvas, token)
      .then((rendered) => {
        if (!token.cancelled && rendered) {
          setMetrics(rendered);
        }
      })
      .catch((err) => {
        if (!token.cancelled) {
          onNotify(
            err instanceof Error ? err.message : 'Failed to render PDF sheet.',
            'error'
          );
        }
      })
      .finally(() => {
        if (!token.cancelled) setIsRendering(false);
      });

    return () => {
      token.cancelled = true;
      token.cancel?.();
    };
  }, [pdfDoc, currentPage, zoom, onNotify]);

  const pageBalloons = useMemo(
    () => balloons.filter((b) => b.page === currentPage),
    [balloons, currentPage]
  );

  const clientToNormalized = useCallback(
    (clientX: number, clientY: number): NormalizedPoint | null => {
      const stage = stageRef.current;
      if (!stage) return null;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: clamp01((clientX - rect.left) / rect.width),
        y: clamp01((clientY - rect.top) / rect.height),
      };
    },
    []
  );

  const handleStagePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !metrics) return;
    const pt = clientToNormalized(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'balloon') {
      onAddManualBalloon(pt.x, pt.y);
      return;
    }

    if (tool === 'box') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftBoxStart(pt);
      setDraftBoxEnd(pt);
      return;
    }

    if (tool === 'select') {
      onSelectBalloon(null);
    }
  };

  const handleBalloonPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    balloon: BalloonItem
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectBalloon(balloon.id);

    if (tool === 'select') {
      const svg = e.currentTarget.ownerSVGElement;
      if (svg) svg.setPointerCapture(e.pointerId);
      setDraggingId(balloon.id);
      setDragPos({ x: balloon.x, y: balloon.y });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToNormalized(e.clientX, e.clientY);
    if (!pt) return;

    setCursorZone(computeDrawingZone(pt.x, pt.y, currentPage, zoneGrid));

    if (draggingId) {
      setDragPos(pt);
      return;
    }

    if (draftBoxStart) {
      setDraftBoxEnd(pt);
    }
  };

  const handleStagePointerUp = async (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingId && dragPos) {
      onMoveBalloon(draggingId, dragPos.x, dragPos.y);
      setDraggingId(null);
      setDragPos(null);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
      return;
    }

    if (draftBoxStart && draftBoxEnd && metrics && pdfDoc) {
      const box = normalizeRect(
        draftBoxStart.x,
        draftBoxStart.y,
        draftBoxEnd.x,
        draftBoxEnd.y
      );
      setDraftBoxStart(null);
      setDraftBoxEnd(null);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }

      const pixelW = box.w * metrics.cssWidth;
      const pixelH = box.h * metrics.cssHeight;
      if (pixelW < 6 || pixelH < 6) {
        return;
      }

      // Hybrid Capture Priority:
      // Step 1: Query PDF.js vector text first (instant, zero OCR overhead)
      try {
        const vectorText = await extractVectorTextInBox(pdfDoc, currentPage, box);
        if (vectorText) {
          onAddCapturedBalloon(box, vectorText, 'pdf-text');
          return;
        }
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'Vector text read failed; trying local OCR.',
          'warning'
        );
      }

      // Step 2: Vector text was empty -> fall back to local on-device Tesseract WASM OCR
      const canvas = canvasRef.current;
      if (!canvas) {
        onAddCapturedBalloon(box, '', 'manual');
        return;
      }

      onSetOcrRunning(true);
      try {
        const ocr = await recognizeCanvasRegion(canvas, box, ocrRotation);
        onAddCapturedBalloon(box, ocr.text, 'ocr');
        if (!ocr.text) {
          onNotify(
            'Local OCR found no text in selection — try adjusting OCR rotation (0° / 90° / 270°) or edit directly in table.',
            'warning'
          );
        }
      } catch (err) {
        onNotify(
          err instanceof Error
            ? `Local OCR failed: ${err.message}`
            : 'Local OCR failed on selected region.',
          'error'
        );
        onAddCapturedBalloon(box, '', 'manual');
      } finally {
        onSetOcrRunning(false);
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onOpenFile(file);
    }
  };

  const draftRect =
    draftBoxStart && draftBoxEnd
      ? normalizeRect(draftBoxStart.x, draftBoxStart.y, draftBoxEnd.x, draftBoxEnd.y)
      : null;

  const scaledRadius = Math.max(8, balloonStyle.radiusPx * zoom);
  const svgCursor =
    tool === 'box' || tool === 'balloon'
      ? 'cursor-crosshair'
      : draggingId
        ? 'cursor-grabbing'
        : 'cursor-default';

  return (
    <div
      className={`relative flex-1 min-h-0 min-w-0 overflow-auto bg-slate-200/80 dark:bg-[#070A10] transition-colors ${
        isDragOver ? 'ring-2 ring-inset ring-blue-600 bg-blue-50/40 dark:bg-blue-950/20' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,.json,.balloon.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onOpenFile(f);
          e.target.value = '';
        }}
      />

      {/* Active OCR progress banner */}
      {isOcrRunning && (
        <div className="sticky top-3 left-0 right-0 z-20 flex justify-center pointer-events-none px-4">
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-slate-900/95 dark:bg-slate-800 text-white text-xs font-medium shadow-md border border-slate-700">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
            <span>Running local on-device OCR ({ocrRotation}°)…</span>
          </div>
        </div>
      )}

      {!pdfDoc ? (
        /* Zero-State Engineering Print Drop Zone */
        <div className="h-full w-full flex items-center justify-center p-6">
          <div className="w-full max-w-xl rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center">
            <div className="mx-auto w-11 h-11 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 mb-4">
              <FileUp className="w-5 h-5" />
            </div>

            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Open an engineering print to start ballooning
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Drop a multi-page CAD vector PDF, scanned raster print (PNG/JPG), or saved{' '}
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                .balloon.json
              </span>{' '}
              project here.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={isLoadingDoc}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>{isLoadingDoc ? 'Opening print…' : 'Open PDF or Image'}</span>
              </button>

              <button
                type="button"
                disabled={isLoadingDoc}
                onClick={onLoadSample}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              >
                <Layers className="w-4 h-4" />
                <span>Load Sample 2-Sheet CAD Print</span>
              </button>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-500 shrink-0" />
              <span>
                100% local browser execution · Zero uploads, zero external APIs, ITAR-safe
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* Active PDF Canvas + Crisp Vector SVG Balloon Layer */
        <div className="min-h-full min-w-full flex items-start justify-center p-6">
          <div
            ref={stageRef}
            className="relative bg-white shadow-md border border-slate-300 dark:border-slate-700 select-none shrink-0"
            style={{
              width: metrics ? `${metrics.cssWidth}px` : undefined,
              height: metrics ? `${metrics.cssHeight}px` : undefined,
            }}
          >
            <canvas ref={canvasRef} className="block" />

            {metrics && (
              <svg
                width={metrics.cssWidth}
                height={metrics.cssHeight}
                viewBox={`0 0 ${metrics.cssWidth} ${metrics.cssHeight}`}
                className={`absolute inset-0 ${svgCursor}`}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerLeave={() => setCursorZone('')}
              >
                {/* Render balloons, capture boxes, and perimeter-anchored leader lines */}
                {pageBalloons.map((b) => {
                  const isSelected = b.id === selectedId;
                  const activeX = draggingId === b.id && dragPos ? dragPos.x : b.x;
                  const activeY = draggingId === b.id && dragPos ? dragPos.y : b.y;
                  const cx = activeX * metrics.cssWidth;
                  const cy = activeY * metrics.cssHeight;

                  const boxPx = b.box
                    ? {
                        minX: b.box.x * metrics.cssWidth,
                        minY: b.box.y * metrics.cssHeight,
                        maxX: (b.box.x + b.box.w) * metrics.cssWidth,
                        maxY: (b.box.y + b.box.h) * metrics.cssHeight,
                        w: b.box.w * metrics.cssWidth,
                        h: b.box.h * metrics.cssHeight,
                      }
                    : null;

                  const leader =
                    boxPx && balloonStyle.leaderStyle !== 'none'
                      ? computeLeaderSegment({ x: cx, y: cy }, scaledRadius, boxPx)
                      : null;

                  const label = b.charNo || '?';
                  const fontSize =
                    label.length <= 2
                      ? scaledRadius * 0.96
                      : label.length === 3
                        ? scaledRadius * 0.78
                        : scaledRadius * 0.64;

                  return (
                    <g key={b.id}>
                      {/* Capture Box */}
                      {boxPx && balloonStyle.showCaptureBoxes && (
                        <rect
                          x={boxPx.minX}
                          y={boxPx.minY}
                          width={boxPx.w}
                          height={boxPx.h}
                          fill={isSelected ? '#2563EB' : balloonStyle.strokeColor}
                          fillOpacity={isSelected ? 0.1 : 0.05}
                          stroke={isSelected ? '#2563EB' : balloonStyle.strokeColor}
                          strokeOpacity={isSelected ? 0.9 : 0.6}
                          strokeWidth={isSelected ? 1.5 : 1}
                          className="pointer-events-none"
                        />
                      )}

                      {/* Perimeter-anchored Leader Line */}
                      {leader && (
                        <line
                          x1={leader.x1}
                          y1={leader.y1}
                          x2={leader.x2}
                          y2={leader.y2}
                          stroke={isSelected ? '#2563EB' : balloonStyle.strokeColor}
                          strokeWidth={Math.max(1.2, 1.35 * zoom)}
                          strokeLinecap="round"
                          className="pointer-events-none"
                        />
                      )}

                      {/* Draggable Balloon Ring */}
                      <g
                        onPointerDown={(e) => handleBalloonPointerDown(e, b)}
                        className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
                      >
                        {isSelected && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={scaledRadius + 4}
                            fill="none"
                            stroke="#2563EB"
                            strokeWidth={1.75}
                            strokeDasharray="3 2"
                          />
                        )}

                        <circle
                          cx={cx}
                          cy={cy}
                          r={scaledRadius}
                          fill={balloonStyle.fillColor}
                          fillOpacity={balloonStyle.fillOpacity}
                          stroke={balloonStyle.strokeColor}
                          strokeWidth={Math.max(1.5, 1.8 * zoom)}
                        />

                        <text
                          x={cx}
                          y={cy}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={balloonStyle.textColor}
                          fontSize={fontSize}
                          fontWeight={700}
                          fontFamily="IBM Plex Mono, ui-monospace, monospace"
                          className="pointer-events-none select-none"
                        >
                          {label}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* Active Rubber-Band Box Capture Preview */}
                {draftRect && (
                  <rect
                    x={draftRect.x * metrics.cssWidth}
                    y={draftRect.y * metrics.cssHeight}
                    width={draftRect.w * metrics.cssWidth}
                    height={draftRect.h * metrics.cssHeight}
                    fill="#2563EB"
                    fillOpacity={0.12}
                    stroke="#2563EB"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    className="pointer-events-none"
                  />
                )}
              </svg>
            )}

            {isRendering && (
              <div className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Rendering…</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quiet bottom-left coordinate/zone HUD when drawing is active */}
      {pdfDoc && metrics && (
        <div className="sticky bottom-2.5 left-2.5 inline-flex items-center gap-2 ml-2.5 mb-2 px-2.5 py-1 rounded bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 pointer-events-none">
          <span>{cursorZone || `Sht ${currentPage}`}</span>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          <span>
            {Math.round(metrics.pdfWidth)}×{Math.round(metrics.pdfHeight)} pt
          </span>
          {metrics.rotation !== 0 && (
            <>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span>Page Rot {metrics.rotation}°</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
