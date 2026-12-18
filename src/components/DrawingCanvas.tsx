import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Check,
  Clock,
  Cloud,
  Eye,
  EyeOff,
  FileUp,
  GitBranchPlus,
  Group,
  Layers,
  Loader2,
  MoveUpRight,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AlignmentKind,
  AutoDetectCandidate,
  AutoDetectMode,
  BalloonDeltaStatus,
  BalloonItem,
  BalloonSource,
  BalloonStyle,
  DistributionKind,
  NormalizedPoint,
  NormalizedRect,
  OcrRotation,
  RecentSessionSummary,
  RevisionCloud,
  ToleranceDefaults,
  ToolMode,
  ZoneGridConfig,
} from '../types';
import { runAutoBalloonDetection } from '../utils/autoBalloon';
import {
  buildRevisionCloudPath,
  clamp01,
  computeArrowheadWings,
  computeDrawingZone,
  computeLeaderSegment,
  computePointLeaderSegment,
  getBalloonShapeVertices,
  normalizeRect,
} from '../utils/coordinateMath';
import { recognizeCanvasRegion } from '../utils/ocrEngine';
import {
  extractVectorTextInBox,
  renderPdfPageToCanvas,
  type PdfDocumentProxy,
  type RenderedPageMetrics,
} from '../utils/pdfEngine';

export interface DrawingCanvasHandle {
  fitWidth: () => void;
  fitPage: () => void;
  focusBalloon: (balloonId: string) => void;
  reReadSelectedBalloon: () => Promise<void>;
  runAutoDetectPage: () => Promise<void>;
}

interface DrawingCanvasProps {
  pdfDoc: PdfDocumentProxy | null;
  currentPage: number;
  zoom: number;
  onChangeZoom: (zoom: number) => void;
  tool: ToolMode;
  ocrRotation: OcrRotation;
  tolerances: ToleranceDefaults;
  balloons: BalloonItem[];
  revisionClouds: RevisionCloud[];
  balloonStyle: BalloonStyle;
  zoneGrid: ZoneGridConfig;
  selectedIds: string[];
  selectedCloudId: string | null;
  isLoadingDoc: boolean;
  isOcrRunning: boolean;
  previousPdfDoc: PdfDocumentProxy | null;
  previousFileName: string;
  diffOverlayEnabled: boolean;
  onToggleDiffOverlay: () => void;
  diffOpacity: number;
  onChangeDiffOpacity: (opacity: number) => void;
  onClearDiffOverlay: () => void;
  autoCandidates: AutoDetectCandidate[];
  isAutoDetecting: boolean;
  autoDetectMode: AutoDetectMode;
  onSetAutoDetecting: (running: boolean) => void;
  onSetAutoCandidates: (candidates: AutoDetectCandidate[]) => void;
  onToggleAutoCandidate: (id: string) => void;
  onCommitAutoCandidates: (onlySelected?: boolean) => void;
  onDismissAutoCandidates: () => void;
  recentSessions: RecentSessionSummary[];
  resumeCandidate: RecentSessionSummary | null;
  onResumeSession: (id: string) => void;
  onDismissResume: () => void;
  onRemoveRecentSession: (id: string) => void;
  onClearRecentSessions: () => void;
  onSetOcrRunning: (running: boolean) => void;
  onSelectSingle: (id: string | null) => void;
  onSelectCloud: (id: string | null) => void;
  onToggleSelect: (id: string) => void;
  onSetSelection: (ids: string[]) => void;
  onAddManualBalloon: (nx: number, ny: number) => void;
  onAddCapturedBalloon: (box: NormalizedRect, text: string, source: BalloonSource) => void;
  onMoveBalloonsByDelta: (ids: string[], dx: number, dy: number) => void;
  onAlignSelected: (alignment: AlignmentKind) => void;
  onDistributeSelected: (axis: DistributionKind) => void;
  onGroupSelected: () => void;
  onAddSubBalloon: (parentId: string) => void;
  onUpdateBalloonBox: (id: string, box: NormalizedRect) => void;
  onSetBalloonLeaderTarget: (id: string, target: NormalizedPoint | undefined) => void;
  onAddRevisionCloud: (rect: NormalizedRect) => void;
  onUpdateRevisionCloud: (
    id: string,
    patch: Partial<Pick<RevisionCloud, 'label' | 'color' | 'rect'>>
  ) => void;
  onDeleteRevisionCloud: (id: string) => void;
  onApplyReReadText: (id: string, text: string, source: BalloonSource) => void;
  onOpenFile: (file: File) => void;
  onLoadSample: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

function getDeltaColor(status?: BalloonDeltaStatus): string | null {
  if (status === 'Added') return '#059669';
  if (status === 'Modified') return '#D97706';
  if (status === 'Deleted') return '#64748B';
  return null;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString();
}

export const DrawingCanvas = forwardRef<DrawingCanvasHandle, DrawingCanvasProps>(
  (
    {
      pdfDoc,
      currentPage,
      zoom,
      onChangeZoom,
      tool,
      ocrRotation,
      tolerances,
      balloons,
      revisionClouds,
      balloonStyle,
      zoneGrid,
      selectedIds,
      selectedCloudId,
      isLoadingDoc,
      isOcrRunning,
      previousPdfDoc,
      previousFileName,
      diffOverlayEnabled,
      onToggleDiffOverlay,
      diffOpacity,
      onChangeDiffOpacity,
      onClearDiffOverlay,
      autoCandidates,
      isAutoDetecting,
      autoDetectMode,
      onSetAutoDetecting,
      onSetAutoCandidates,
      onToggleAutoCandidate,
      onCommitAutoCandidates,
      onDismissAutoCandidates,
      recentSessions,
      resumeCandidate,
      onResumeSession,
      onDismissResume,
      onRemoveRecentSession,
      onClearRecentSessions,
      onSetOcrRunning,
      onSelectSingle,
      onSelectCloud,
      onToggleSelect,
      onSetSelection,
      onAddManualBalloon,
      onAddCapturedBalloon,
      onMoveBalloonsByDelta,
      onAlignSelected,
      onDistributeSelected,
      onGroupSelected,
      onAddSubBalloon,
      onUpdateBalloonBox,
      onSetBalloonLeaderTarget,
      onAddRevisionCloud,
      onUpdateRevisionCloud,
      onDeleteRevisionCloud,
      onApplyReReadText,
      onOpenFile,
      onLoadSample,
      onNotify,
    },
    ref
  ) => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const prevCanvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [metrics, setMetrics] = useState<RenderedPageMetrics | null>(null);
    const [isRendering, setIsRendering] = useState(false);
    const [isDragOver, setIsDragOver] = useState(false);

    // Spacebar panning & middle-click panning
    const [isSpaceDown, setIsSpaceDown] = useState(false);
    const panStateRef = useRef<{
      startX: number;
      startY: number;
      scrollLeft: number;
      scrollTop: number;
    } | null>(null);
    const [isPanning, setIsPanning] = useState(false);

    // Pending cursor-centered zoom scroll adjustment
    const pendingZoomAnchorRef = useRef<{
      normX: number;
      normY: number;
      viewportOffsetX: number;
      viewportOffsetY: number;
    } | null>(null);

    // Pending balloon ID to center in viewport after page render
    const pendingFocusBalloonIdRef = useRef<string | null>(null);

    // Live rubber-band box capture OR select marquee state
    const [draftBoxStart, setDraftBoxStart] = useState<NormalizedPoint | null>(null);
    const [draftBoxEnd, setDraftBoxEnd] = useState<NormalizedPoint | null>(null);
    const [marqueeStart, setMarqueeStart] = useState<NormalizedPoint | null>(null);
    const [marqueeEnd, setMarqueeEnd] = useState<NormalizedPoint | null>(null);

    // Live multi-balloon drag state
    const [dragBalloonIds, setDragBalloonIds] = useState<string[] | null>(null);
    const dragOriginRef = useRef<NormalizedPoint | null>(null);
    const [dragDelta, setDragDelta] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

    // Live capture box corner resize state
    const [resizeState, setResizeState] = useState<{
      balloonId: string;
      corner: ResizeCorner;
      origBox: NormalizedRect;
      liveBox: NormalizedRect;
    } | null>(null);

    // Live manual leader arrowhead drag state
    const [dragLeaderState, setDragLeaderState] = useState<{
      balloonId: string;
      liveTarget: NormalizedPoint;
    } | null>(null);

    // Live cursor zone readout
    const [cursorZone, setCursorZone] = useState<string>('');

    const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
    const pageBalloons = useMemo(
      () => balloons.filter((b) => b.page === currentPage),
      [balloons, currentPage]
    );
    const pageClouds = useMemo(
      () => revisionClouds.filter((c) => c.page === currentPage),
      [revisionClouds, currentPage]
    );
    const selectedCloud = useMemo(
      () => pageClouds.find((c) => c.id === selectedCloudId) ?? null,
      [pageClouds, selectedCloudId]
    );
    const selectedOnPage = useMemo(
      () => pageBalloons.filter((b) => selectedIdSet.has(b.id)),
      [pageBalloons, selectedIdSet]
    );
    const pageCandidates = useMemo(
      () => autoCandidates.filter((c) => c.page === currentPage),
      [autoCandidates, currentPage]
    );
    const selectedCandidateCount = useMemo(
      () => pageCandidates.filter((c) => c.selected).length,
      [pageCandidates]
    );

    // Track Spacebar for CAD-style pan + Escape/blur to cancel in-flight drags & pans
    useEffect(() => {
      const cancelTransientInteractions = () => {
        panStateRef.current = null;
        setIsPanning(false);
        setDraftBoxStart(null);
        setDraftBoxEnd(null);
        setMarqueeStart(null);
        setMarqueeEnd(null);
        setDragBalloonIds(null);
        dragOriginRef.current = null;
        setDragDelta({ dx: 0, dy: 0 });
        setResizeState(null);
        setDragLeaderState(null);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.code === 'Space' && !isTypingTarget(e.target)) {
          e.preventDefault();
          setIsSpaceDown(true);
        } else if (e.key === 'Escape') {
          cancelTransientInteractions();
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') {
          setIsSpaceDown(false);
        }
      };
      const onBlur = () => {
        setIsSpaceDown(false);
        cancelTransientInteractions();
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      };
    }, []);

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

    const hasMatchingPrevPage = Boolean(
      previousPdfDoc && currentPage <= previousPdfDoc.numPages
    );

    // Render previous revision canvas underneath/overlaid when visual diff is active
    useEffect(() => {
      const prevCanvas = prevCanvasRef.current;
      if (!previousPdfDoc || !diffOverlayEnabled || !hasMatchingPrevPage || !prevCanvas) return;

      const token: { cancelled: boolean; cancel?: () => void } = { cancelled: false };

      renderPdfPageToCanvas(previousPdfDoc, currentPage, zoom, prevCanvas, token).catch(() => {
        // Ignore cancelled diff render errors
      });

      return () => {
        token.cancelled = true;
        token.cancel?.();
      };
    }, [previousPdfDoc, diffOverlayEnabled, hasMatchingPrevPage, currentPage, zoom]);

    const scrollBalloonIntoCenter = useCallback(
      (balloon: BalloonItem, pageMetrics: RenderedPageMetrics) => {
        const scroller = scrollContainerRef.current;
        const stage = stageRef.current;
        if (!scroller || !stage) return;

        const scrollerRect = scroller.getBoundingClientRect();
        const stageRect = stage.getBoundingClientRect();
        const stageLeftInContent = stageRect.left - scrollerRect.left + scroller.scrollLeft;
        const stageTopInContent = stageRect.top - scrollerRect.top + scroller.scrollTop;

        const targetX = stageLeftInContent + balloon.x * pageMetrics.cssWidth;
        const targetY = stageTopInContent + balloon.y * pageMetrics.cssHeight;

        const padX = Math.min(80, scroller.clientWidth * 0.2);
        const padY = Math.min(80, scroller.clientHeight * 0.2);
        const visibleX =
          targetX >= scroller.scrollLeft + padX &&
          targetX <= scroller.scrollLeft + scroller.clientWidth - padX;
        const visibleY =
          targetY >= scroller.scrollTop + padY &&
          targetY <= scroller.scrollTop + scroller.clientHeight - padY;

        if (!visibleX || !visibleY) {
          scroller.scrollTo({
            left: Math.max(0, targetX - scroller.clientWidth / 2),
            top: Math.max(0, targetY - scroller.clientHeight / 2),
            behavior: 'smooth',
          });
        }
      },
      []
    );

    // Complete deferred focus-balloon scroll once a page switch finishes rendering
    useEffect(() => {
      const pendingId = pendingFocusBalloonIdRef.current;
      if (!pendingId || !metrics) return;
      const target = balloons.find((b) => b.id === pendingId);
      if (!target || target.page !== currentPage) return;
      pendingFocusBalloonIdRef.current = null;
      requestAnimationFrame(() => scrollBalloonIntoCenter(target, metrics));
    }, [balloons, currentPage, metrics, scrollBalloonIntoCenter]);

    // Apply cursor-centered scroll offset right after zoom metrics settle
    useEffect(() => {
      const anchor = pendingZoomAnchorRef.current;
      const scroller = scrollContainerRef.current;
      const stage = stageRef.current;
      if (!anchor || !scroller || !stage || !metrics) return;

      pendingZoomAnchorRef.current = null;
      requestAnimationFrame(() => {
        const scrollerRect = scroller.getBoundingClientRect();
        const stageRect = stage.getBoundingClientRect();
        const stageLeftInContent = stageRect.left - scrollerRect.left + scroller.scrollLeft;
        const stageTopInContent = stageRect.top - scrollerRect.top + scroller.scrollTop;

        const targetX = stageLeftInContent + anchor.normX * metrics.cssWidth;
        const targetY = stageTopInContent + anchor.normY * metrics.cssHeight;

        scroller.scrollLeft = Math.max(0, targetX - anchor.viewportOffsetX);
        scroller.scrollTop = Math.max(0, targetY - anchor.viewportOffsetY);
      });
    }, [metrics]);

    // Smooth Ctrl/Cmd + Wheel zoom centered on cursor
    useEffect(() => {
      const scroller = scrollContainerRef.current;
      if (!scroller) return;

      const handleWheel = (e: WheelEvent) => {
        if (!(e.ctrlKey || e.metaKey) || !pdfDoc || !metrics) return;
        e.preventDefault();

        const stage = stageRef.current;
        if (stage) {
          const stageRect = stage.getBoundingClientRect();
          const scrollerRect = scroller.getBoundingClientRect();
          const normX = clamp01((e.clientX - stageRect.left) / Math.max(1, stageRect.width));
          const normY = clamp01((e.clientY - stageRect.top) / Math.max(1, stageRect.height));
          pendingZoomAnchorRef.current = {
            normX,
            normY,
            viewportOffsetX: e.clientX - scrollerRect.left,
            viewportOffsetY: e.clientY - scrollerRect.top,
          };
        }

        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        const nextZoom = Math.max(0.25, Math.min(4.0, +(zoom * factor).toFixed(3)));
        onChangeZoom(nextZoom);
      };

      scroller.addEventListener('wheel', handleWheel, { passive: false });
      return () => scroller.removeEventListener('wheel', handleWheel);
    }, [metrics, onChangeZoom, pdfDoc, zoom]);

    const extractHybridBoxText = useCallback(
      async (box: NormalizedRect): Promise<{ text: string; source: BalloonSource }> => {
        if (pdfDoc) {
          try {
            const vectorText = await extractVectorTextInBox(pdfDoc, currentPage, box);
            if (vectorText) {
              return { text: vectorText, source: 'pdf-text' };
            }
          } catch (err) {
            onNotify(
              err instanceof Error ? err.message : 'Vector text read failed; trying local OCR.',
              'warning'
            );
          }
        }

        const canvas = canvasRef.current;
        if (!canvas) {
          return { text: '', source: 'manual' };
        }

        onSetOcrRunning(true);
        try {
          const ocr = await recognizeCanvasRegion(canvas, box, ocrRotation);
          if (!ocr.text) {
            onNotify(
              `Local OCR (${ocr.usedRotation}°) found no text — resize capture box or edit directly in table.`,
              'warning'
            );
          }
          return { text: ocr.text, source: 'ocr' };
        } catch (err) {
          onNotify(
            err instanceof Error
              ? `Local OCR failed: ${err.message}`
              : 'Local OCR failed on selected region.',
            'error'
          );
          return { text: '', source: 'manual' };
        } finally {
          onSetOcrRunning(false);
        }
      },
      [currentPage, ocrRotation, onNotify, onSetOcrRunning, pdfDoc]
    );

    const reReadSelectedBalloon = useCallback(async () => {
      if (selectedOnPage.length !== 1) return;
      const target = selectedOnPage[0];
      if (!target.box) {
        onNotify('Selected balloon has no capture box to re-read.', 'warning');
        return;
      }
      const { text, source } = await extractHybridBoxText(target.box);
      onApplyReReadText(target.id, text, source);
      if (text) {
        onNotify(`Re-read #${target.charNo} via ${source === 'ocr' ? 'local OCR' : 'PDF vector text'}.`, 'success');
      }
    }, [extractHybridBoxText, onApplyReReadText, onNotify, selectedOnPage]);

    const runAutoDetect = useCallback(
      async (region?: NormalizedRect) => {
        if (!pdfDoc) return;
        onSetAutoDetecting(true);
        try {
          const { candidates, usedProvider } = await runAutoBalloonDetection({
            pdfDoc,
            pageNumber: currentPage,
            region,
            tolerances,
            zoneGrid,
            canvas: canvasRef.current,
            ocrRotation,
            mode: autoDetectMode,
          });
          onSetAutoCandidates(candidates);
          if (candidates.length === 0) {
            onNotify(
              region
                ? 'No dimensional callouts detected in the selected area.'
                : 'No dimensional callouts auto-detected on this sheet.',
              'warning'
            );
          } else {
            onNotify(
              `Proposed ${candidates.length} ${candidates.length === 1 ? 'callout' : 'callouts'} via ${usedProvider.label}. Click to toggle, then Accept.`,
              'success'
            );
          }
        } catch (err) {
          onNotify(
            err instanceof Error ? err.message : 'Auto-detection failed on this sheet.',
            'error'
          );
        } finally {
          onSetAutoDetecting(false);
        }
      },
      [
        autoDetectMode,
        currentPage,
        ocrRotation,
        onNotify,
        onSetAutoCandidates,
        onSetAutoDetecting,
        pdfDoc,
        tolerances,
        zoneGrid,
      ]
    );

    const runAutoDetectPage = useCallback(async () => {
      await runAutoDetect(undefined);
    }, [runAutoDetect]);

    useImperativeHandle(
      ref,
      () => ({
        fitWidth: () => {
          const scroller = scrollContainerRef.current;
          if (!scroller || !metrics) return;
          const availW = Math.max(200, scroller.clientWidth - 48);
          const next = Math.max(0.25, Math.min(4.0, +(availW / metrics.pdfWidth).toFixed(3)));
          onChangeZoom(next);
        },
        fitPage: () => {
          const scroller = scrollContainerRef.current;
          if (!scroller || !metrics) return;
          const availW = Math.max(200, scroller.clientWidth - 48);
          const availH = Math.max(200, scroller.clientHeight - 48);
          const next = Math.max(
            0.25,
            Math.min(4.0, +Math.min(availW / metrics.pdfWidth, availH / metrics.pdfHeight).toFixed(3))
          );
          onChangeZoom(next);
        },
        focusBalloon: (balloonId: string) => {
          const target = balloons.find((b) => b.id === balloonId);
          if (!target) return;
          if (target.page === currentPage && metrics) {
            scrollBalloonIntoCenter(target, metrics);
          } else {
            pendingFocusBalloonIdRef.current = balloonId;
          }
        },
        reReadSelectedBalloon,
        runAutoDetectPage,
      }),
      [
        balloons,
        currentPage,
        metrics,
        onChangeZoom,
        reReadSelectedBalloon,
        runAutoDetectPage,
        scrollBalloonIntoCenter,
      ]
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

    // Viewport panning via Middle-click or Space + Left-click
    const handleContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      const scroller = scrollContainerRef.current;
      if (!scroller) return;
      if (e.button === 1 || (e.button === 0 && isSpaceDown)) {
        e.preventDefault();
        panStateRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: scroller.scrollLeft,
          scrollTop: scroller.scrollTop,
        };
        setIsPanning(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    };

    const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const pan = panStateRef.current;
      const scroller = scrollContainerRef.current;
      if (!pan || !scroller) return;
      scroller.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
      scroller.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
    };

    const handleContainerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (panStateRef.current) {
        panStateRef.current = null;
        setIsPanning(false);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
    };

    const handleStagePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button !== 0 || isSpaceDown || !metrics) return;
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (!pt) return;

      if (tool === 'balloon') {
        onSelectCloud(null);
        onAddManualBalloon(pt.x, pt.y);
        return;
      }

      if (tool === 'box' || tool === 'auto-area' || tool === 'cloud') {
        onSelectCloud(null);
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraftBoxStart(pt);
        setDraftBoxEnd(pt);
        return;
      }

      if (tool === 'select') {
        e.currentTarget.setPointerCapture(e.pointerId);
        setMarqueeStart(pt);
        setMarqueeEnd(pt);
        onSelectCloud(null);
        if (!e.shiftKey) {
          onSelectSingle(null);
        }
      }
    };

    const handleBalloonPointerDown = (
      e: React.PointerEvent<SVGGElement>,
      balloon: BalloonItem
    ) => {
      if (tool !== 'select' || e.button !== 0 || isSpaceDown) return;
      e.stopPropagation();
      onSelectCloud(null);

      if (e.shiftKey) {
        onToggleSelect(balloon.id);
        return;
      }

      const alreadySelected = selectedIdSet.has(balloon.id);
      const idsToDrag = alreadySelected ? selectedIds : [balloon.id];
      if (!alreadySelected) {
        onSelectSingle(balloon.id);
      }

      const pt = clientToNormalized(e.clientX, e.clientY);
      if (!pt) return;
      const svg = e.currentTarget.ownerSVGElement;
      if (svg) svg.setPointerCapture(e.pointerId);
      dragOriginRef.current = pt;
      setDragBalloonIds(idsToDrag);
      setDragDelta({ dx: 0, dy: 0 });
    };

    const handleLeaderTipDown = (
      e: React.PointerEvent<SVGElement>,
      balloon: BalloonItem
    ) => {
      if (e.button !== 0 || isSpaceDown || !balloon.leaderTarget) return;
      e.stopPropagation();
      const svg = e.currentTarget.ownerSVGElement;
      if (svg) svg.setPointerCapture(e.pointerId);
      setDragLeaderState({
        balloonId: balloon.id,
        liveTarget: balloon.leaderTarget,
      });
    };

    const handleCornerResizeDown = (
      e: React.PointerEvent<SVGRectElement>,
      balloon: BalloonItem,
      corner: ResizeCorner
    ) => {
      if (e.button !== 0 || isSpaceDown || !balloon.box) return;
      e.stopPropagation();
      const svg = e.currentTarget.ownerSVGElement;
      if (svg) svg.setPointerCapture(e.pointerId);
      setResizeState({
        balloonId: balloon.id,
        corner,
        origBox: balloon.box,
        liveBox: balloon.box,
      });
    };

    const handleStagePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      if (isPanning) return;
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (!pt) return;

      setCursorZone(computeDrawingZone(pt.x, pt.y, currentPage, zoneGrid));

      if (dragLeaderState) {
        setDragLeaderState((prev) => (prev ? { ...prev, liveTarget: pt } : null));
        return;
      }

      if (resizeState) {
        const { origBox, corner } = resizeState;
        const x1 = origBox.x;
        const y1 = origBox.y;
        const x2 = origBox.x + origBox.w;
        const y2 = origBox.y + origBox.h;

        let nx1 = x1;
        let ny1 = y1;
        let nx2 = x2;
        let ny2 = y2;
        if (corner === 'nw') {
          nx1 = pt.x;
          ny1 = pt.y;
        } else if (corner === 'ne') {
          nx2 = pt.x;
          ny1 = pt.y;
        } else if (corner === 'sw') {
          nx1 = pt.x;
          ny2 = pt.y;
        } else {
          nx2 = pt.x;
          ny2 = pt.y;
        }

        const nextBox = normalizeRect(nx1, ny1, nx2, ny2);
        setResizeState((prev) => (prev ? { ...prev, liveBox: nextBox } : null));
        return;
      }

      if (dragBalloonIds && dragOriginRef.current) {
        setDragDelta({
          dx: pt.x - dragOriginRef.current.x,
          dy: pt.y - dragOriginRef.current.y,
        });
        return;
      }

      if (marqueeStart) {
        setMarqueeEnd(pt);
        return;
      }

      if (draftBoxStart) {
        setDraftBoxEnd(pt);
      }
    };

    const handleStagePointerUp = async (e: React.PointerEvent<SVGSVGElement>) => {
      if (dragLeaderState) {
        const { balloonId, liveTarget } = dragLeaderState;
        setDragLeaderState(null);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        onSetBalloonLeaderTarget(balloonId, liveTarget);
        return;
      }

      if (resizeState) {
        const { balloonId, liveBox } = resizeState;
        setResizeState(null);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        if (metrics && liveBox.w * metrics.cssWidth >= 4 && liveBox.h * metrics.cssHeight >= 4) {
          onUpdateBalloonBox(balloonId, liveBox);
        }
        return;
      }

      if (dragBalloonIds) {
        const ids = dragBalloonIds;
        const { dx, dy } = dragDelta;
        setDragBalloonIds(null);
        dragOriginRef.current = null;
        setDragDelta({ dx: 0, dy: 0 });
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        if (Math.abs(dx) > 0.0005 || Math.abs(dy) > 0.0005) {
          onMoveBalloonsByDelta(ids, dx, dy);
        }
        return;
      }

      if (marqueeStart && marqueeEnd) {
        const rect = normalizeRect(marqueeStart.x, marqueeStart.y, marqueeEnd.x, marqueeEnd.y);
        setMarqueeStart(null);
        setMarqueeEnd(null);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }

        if (metrics && rect.w * metrics.cssWidth >= 5 && rect.h * metrics.cssHeight >= 5) {
          const hitIds = pageBalloons
            .filter(
              (b) =>
                b.x >= rect.x &&
                b.x <= rect.x + rect.w &&
                b.y >= rect.y &&
                b.y <= rect.y + rect.h
            )
            .map((b) => b.id);
          if (e.shiftKey) {
            onSetSelection(Array.from(new Set([...selectedIds, ...hitIds])));
          } else {
            onSetSelection(hitIds);
          }
        }
        return;
      }

      if (draftBoxStart && draftBoxEnd && metrics && pdfDoc) {
        const box = normalizeRect(draftBoxStart.x, draftBoxStart.y, draftBoxEnd.x, draftBoxEnd.y);
        setDraftBoxStart(null);
        setDraftBoxEnd(null);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }

        if (box.w * metrics.cssWidth < 6 || box.h * metrics.cssHeight < 6) {
          return;
        }

        if (tool === 'cloud') {
          onAddRevisionCloud(box);
          return;
        }

        if (tool === 'auto-area') {
          await runAutoDetect(box);
          return;
        }

        const { text, source } = await extractHybridBoxText(box);
        onAddCapturedBalloon(box, text, source);
      }
    };

    const handleStagePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
      setDragLeaderState(null);
      setResizeState(null);
      setDragBalloonIds(null);
      dragOriginRef.current = null;
      setDragDelta({ dx: 0, dy: 0 });
      setMarqueeStart(null);
      setMarqueeEnd(null);
      setDraftBoxStart(null);
      setDraftBoxEnd(null);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) onOpenFile(file);
    };

    const draftRect =
      draftBoxStart && draftBoxEnd
        ? normalizeRect(draftBoxStart.x, draftBoxStart.y, draftBoxEnd.x, draftBoxEnd.y)
        : null;

    const marqueeRect =
      marqueeStart && marqueeEnd
        ? normalizeRect(marqueeStart.x, marqueeStart.y, marqueeEnd.x, marqueeEnd.y)
        : null;

    const scaledRadius = Math.max(8, balloonStyle.radiusPx * zoom);
    const fontScale = balloonStyle.fontScale ?? 1;
    const svgCursor = isPanning
      ? 'cursor-grabbing'
      : isSpaceDown
        ? 'cursor-grab'
        : tool === 'box' || tool === 'balloon' || tool === 'auto-area' || tool === 'cloud'
          ? 'cursor-crosshair'
          : dragBalloonIds || dragLeaderState
            ? 'cursor-grabbing'
            : 'cursor-default';

    const singleSelectedWithBox =
      selectedOnPage.length === 1 && selectedOnPage[0].box ? selectedOnPage[0] : null;
    const singleSelectedManual =
      selectedOnPage.length === 1 && !selectedOnPage[0].box ? selectedOnPage[0] : null;

    return (
      <div
        ref={scrollContainerRef}
        onPointerDown={handleContainerPointerDown}
        onPointerMove={handleContainerPointerMove}
        onPointerUp={handleContainerPointerUp}
        onPointerCancel={handleContainerPointerUp}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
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

        {/* Crash Recovery "Resume Previous Session?" Banner */}
        {!pdfDoc && resumeCandidate && (
          <div className="sticky top-3 left-0 right-0 z-20 flex justify-center px-4">
            <div className="w-full max-w-2xl flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-md bg-white dark:bg-[#111827] border border-blue-200 dark:border-blue-800/80 shadow-sm text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <RotateCcw className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    Resume previous session?
                  </span>{' '}
                  <span className="text-slate-600 dark:text-slate-400 truncate">
                    {resumeCandidate.fileName} · {resumeCandidate.balloonCount}{' '}
                    {resumeCandidate.balloonCount === 1 ? 'characteristic' : 'characteristics'} ·{' '}
                    {formatRelativeTime(resumeCandidate.savedAt)}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onResumeSession(resumeCandidate.id)}
                  className="h-7 px-3 rounded text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 transition-colors cursor-pointer"
                >
                  Resume
                </button>
                <button
                  type="button"
                  onClick={onDismissResume}
                  className="inline-flex items-center justify-center w-7 h-7 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Dismiss resume prompt"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Contextual Multi-Select Alignment / Re-read OCR Action Bar */}
        {pdfDoc && selectedOnPage.length > 0 && (
          <div className="sticky top-2.5 left-0 right-0 z-20 flex justify-center pointer-events-none px-4">
            <div className="pointer-events-auto inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-700 shadow-md text-xs">
              <span className="px-1.5 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {selectedOnPage.length === 1
                  ? `#${selectedOnPage[0].charNo}`
                  : `${selectedOnPage.length} selected`}
              </span>

              {selectedOnPage.length === 1 && (
                <>
                  {singleSelectedWithBox && (
                    <button
                      type="button"
                      disabled={isOcrRunning}
                      onClick={reReadSelectedBalloon}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      title="Re-read vector text or local OCR from current capture box"
                    >
                      <ScanSearch className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Re-read Text/OCR</span>
                    </button>
                  )}
                  {singleSelectedManual && (
                    <button
                      type="button"
                      onClick={() => {
                        if (singleSelectedManual.leaderTarget) {
                          onSetBalloonLeaderTarget(singleSelectedManual.id, undefined);
                        } else {
                          const tx =
                            singleSelectedManual.x > 0.1
                              ? singleSelectedManual.x - 0.045
                              : singleSelectedManual.x + 0.045;
                          const ty =
                            singleSelectedManual.y < 0.9
                              ? singleSelectedManual.y + 0.045
                              : singleSelectedManual.y - 0.045;
                          onSetBalloonLeaderTarget(singleSelectedManual.id, {
                            x: clamp01(tx),
                            y: clamp01(ty),
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={
                        singleSelectedManual.leaderTarget
                          ? 'Remove manual leader arrowhead'
                          : 'Attach draggable leader arrowhead pointing to a feature'
                      }
                    >
                      <MoveUpRight className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{singleSelectedManual.leaderTarget ? 'Remove Leader' : 'Add Leader'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onAddSubBalloon(selectedOnPage[0].id)}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Add grouped sub-balloon (e.g., 5.1 / 5.2 or 5A / 5B)"
                  >
                    <GitBranchPlus className="w-3.5 h-3.5" />
                    <span>Add Sub</span>
                  </button>
                </>
              )}

              {selectedOnPage.length >= 2 && (
                <>
                  <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />
                  <button
                    type="button"
                    onClick={() => onAlignSelected('left')}
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Align Left"
                    aria-label="Align Left"
                  >
                    <AlignStartVertical className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('right')}
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Align Right"
                    aria-label="Align Right"
                  >
                    <AlignEndVertical className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('top')}
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Align Top"
                    aria-label="Align Top"
                  >
                    <AlignStartHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('bottom')}
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Align Bottom"
                    aria-label="Align Bottom"
                  >
                    <AlignEndHorizontal className="w-3.5 h-3.5" />
                  </button>

                  {selectedOnPage.length >= 3 && (
                    <>
                      <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />
                      <button
                        type="button"
                        onClick={() => onDistributeSelected('horizontal')}
                        className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Distribute Horizontally"
                        aria-label="Distribute Horizontally"
                      >
                        <AlignHorizontalSpaceAround className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDistributeSelected('vertical')}
                        className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Distribute Vertically"
                        aria-label="Distribute Vertically"
                      >
                        <AlignVerticalSpaceAround className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />
                  <button
                    type="button"
                    onClick={onGroupSelected}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Group selected balloons as sub-numbers"
                  >
                    <Group className="w-3.5 h-3.5" />
                    <span>Group</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Contextual Revision Cloud Editor Bar */}
        {pdfDoc && selectedCloud && (
          <div className="sticky top-2.5 left-0 right-0 z-20 flex justify-center pointer-events-none px-4">
            <div className="pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-700 shadow-md text-xs">
              <Cloud className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
              <span className="font-medium text-slate-700 dark:text-slate-200">Rev Cloud</span>
              <input
                type="text"
                value={selectedCloud.label}
                onChange={(e) =>
                  onUpdateRevisionCloud(selectedCloud.id, { label: e.target.value })
                }
                placeholder="REV C"
                aria-label="Revision cloud label"
                className="h-6 w-24 px-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
              <div className="flex items-center gap-1">
                {['#DC2626', '#D97706', '#2563EB', '#059669'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onUpdateRevisionCloud(selectedCloud.id, { color: hex })}
                    aria-label={`Set revision cloud color ${hex}`}
                    className={`w-4 h-4 rounded-xs border cursor-pointer ${
                      selectedCloud.color === hex
                        ? 'ring-2 ring-offset-1 ring-blue-500 border-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => onDeleteRevisionCloud(selectedCloud.id)}
                className="inline-flex items-center gap-1 h-6 px-2 rounded text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                title="Delete revision cloud (Delete)"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        )}

        {/* Active OCR / Auto-Detect Progress Banner */}
        {(isOcrRunning || isAutoDetecting) && (
          <div className="sticky top-12 left-0 right-0 z-20 flex justify-center pointer-events-none px-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-slate-900/95 dark:bg-slate-800 text-white text-xs font-medium shadow-md border border-slate-700">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
              <span>
                {isAutoDetecting
                  ? 'Scanning drawing locally for dimensional callouts…'
                  : `Running local on-device OCR (${ocrRotation === 'auto' ? 'Auto' : `${ocrRotation}°`})…`}
              </span>
            </div>
          </div>
        )}

        {/* Phase 3: Revision Diff Control Bar */}
        {pdfDoc && previousPdfDoc && (
          <div className="sticky top-2.5 left-0 right-0 z-20 flex justify-center pointer-events-none px-4 mt-1">
            <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-md bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-700 shadow-md text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Visual Diff
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-500 inline-block" />
                Prev: <span className="max-w-[110px] truncate font-mono">{previousFileName || 'Rev A'}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-cyan-500 inline-block" />
                Current
              </span>
              {!hasMatchingPrevPage && (
                <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  No Sheet {currentPage} in previous rev
                </span>
              )}
              <button
                type="button"
                disabled={!hasMatchingPrevPage}
                onClick={onToggleDiffOverlay}
                className={`inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] font-medium border disabled:opacity-45 cursor-pointer ${
                  diffOverlayEnabled && hasMatchingPrevPage
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {diffOverlayEnabled && hasMatchingPrevPage ? (
                  <Eye className="w-3 h-3" />
                ) : (
                  <EyeOff className="w-3 h-3" />
                )}
                <span>{diffOverlayEnabled && hasMatchingPrevPage ? 'Overlay ON' : 'Overlay OFF'}</span>
              </button>
              {diffOverlayEnabled && hasMatchingPrevPage && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={diffOpacity}
                    onChange={(e) => onChangeDiffOpacity(Number(e.target.value))}
                    className="w-16 accent-blue-600"
                    aria-label="Diff overlay opacity"
                  />
                </label>
              )}
              <button
                type="button"
                onClick={onClearDiffOverlay}
                className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="Close Revision Diff mode"
                aria-label="Close Revision Diff mode"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Phase 3: Auto-Ballooning Candidate Review Bar */}
        {pdfDoc && pageCandidates.length > 0 && (
          <div className="sticky top-2.5 left-0 right-0 z-20 flex justify-center pointer-events-none px-4 mt-1">
            <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-md bg-emerald-50/95 dark:bg-emerald-950/95 border border-emerald-300 dark:border-emerald-700 shadow-md text-xs text-emerald-950 dark:text-emerald-100">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-medium">
                {selectedCandidateCount} of {pageCandidates.length} proposed callouts selected
              </span>
              <span className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 hidden sm:inline">
                (Click any dashed box to toggle)
              </span>
              <button
                type="button"
                disabled={selectedCandidateCount === 0}
                onClick={() => onCommitAutoCandidates(true)}
                className="inline-flex items-center gap-1 h-6 px-2.5 rounded text-[11px] font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                <span>Accept Selected ({selectedCandidateCount})</span>
              </button>
              <button
                type="button"
                onClick={() => onCommitAutoCandidates(false)}
                className="inline-flex items-center h-6 px-2 rounded text-[11px] font-medium bg-white dark:bg-emerald-900 text-emerald-900 dark:text-emerald-100 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-800 cursor-pointer"
              >
                Accept All
              </button>
              <button
                type="button"
                onClick={onDismissAutoCandidates}
                className="inline-flex items-center h-6 px-2 rounded text-[11px] text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/60 dark:hover:bg-emerald-800/60 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {!pdfDoc ? (
          /* Zero-State Drop Zone + Local Recent Drawings */
          <div className="min-h-full w-full flex flex-col items-center justify-center p-6 gap-5">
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
                  100% local browser execution · Auto-saved to IndexedDB · Zero uploads
                </span>
              </div>
            </div>

            {recentSessions.length > 0 && (
              <div className="w-full max-w-xl rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Recent Local Drawings</span>
                  </div>
                  <button
                    type="button"
                    onClick={onClearRecentSessions}
                    className="text-[11px] text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                  >
                    Clear all
                  </button>
                </div>
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-44 overflow-y-auto">
                  {recentSessions.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onResumeSession(item.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.fileName}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.partNumber ? `${item.partNumber} · ` : ''}
                          {item.balloonCount} chars · {item.pageCount}{' '}
                          {item.pageCount === 1 ? 'sheet' : 'sheets'} ·{' '}
                          {formatRelativeTime(item.savedAt)}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveRecentSession(item.id)}
                        className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        title="Remove from recent drawings"
                        aria-label={`Remove ${item.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Active PDF Canvas + Crisp Vector SVG Balloon Overlay */
          <div className="min-h-full min-w-full flex items-start justify-center p-6">
            <div
              ref={stageRef}
              className="relative bg-white shadow-md border border-slate-300 dark:border-slate-700 select-none shrink-0"
              style={{
                width: metrics ? `${metrics.cssWidth}px` : undefined,
                height: metrics ? `${metrics.cssHeight}px` : undefined,
              }}
            >
              {/* Current revision canvas (tinted cyan when visual diff overlay is active) */}
              <div className="relative isolate w-full h-full">
                <canvas ref={canvasRef} className="block" />
                {previousPdfDoc && diffOverlayEnabled && hasMatchingPrevPage && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: '#06B6D4', mixBlendMode: 'screen' }}
                  />
                )}
              </div>

              {/* Previous revision canvas (tinted red and multiplied over current for crisp visual diff) */}
              {previousPdfDoc && diffOverlayEnabled && hasMatchingPrevPage && (
                <div
                  className="absolute inset-0 pointer-events-none isolate overflow-hidden"
                  style={{ mixBlendMode: 'multiply', opacity: diffOpacity }}
                >
                  <canvas ref={prevCanvasRef} className="block" />
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: '#EF4444', mixBlendMode: 'screen' }}
                  />
                </div>
              )}

              {metrics && (
                <svg
                  width={metrics.cssWidth}
                  height={metrics.cssHeight}
                  viewBox={`0 0 ${metrics.cssWidth} ${metrics.cssHeight}`}
                  className={`absolute inset-0 z-10 ${svgCursor}`}
                  onPointerDown={handleStagePointerDown}
                  onPointerMove={handleStagePointerMove}
                  onPointerUp={handleStagePointerUp}
                  onPointerCancel={handleStagePointerCancel}
                  onPointerLeave={() => setCursorZone('')}
                >
                  {/* Scalloped Revision Cloud Markups */}
                  {pageClouds.map((cloud) => {
                    const rx = cloud.rect.x * metrics.cssWidth;
                    const ry = cloud.rect.y * metrics.cssHeight;
                    const rw = cloud.rect.w * metrics.cssWidth;
                    const rh = cloud.rect.h * metrics.cssHeight;
                    const isCloudSel = cloud.id === selectedCloudId;
                    const scallop = Math.max(10, Math.min(20, Math.min(rw, rh) * 0.25)) * Math.max(0.85, zoom * 0.9);
                    const cloudPath = buildRevisionCloudPath(rx, ry, rw, rh, scallop);
                    const strokeColor = cloud.color || '#DC2626';

                    return (
                      <g
                        key={cloud.id}
                        className={tool === 'select' ? 'cursor-pointer' : 'pointer-events-none'}
                        pointerEvents={tool === 'select' ? 'auto' : 'none'}
                        onPointerDown={(e) => {
                          if (tool !== 'select' || e.button !== 0 || isSpaceDown) return;
                          e.stopPropagation();
                          onSelectSingle(null);
                          onSelectCloud(cloud.id);
                        }}
                      >
                        <path
                          d={cloudPath}
                          fill={strokeColor}
                          fillOpacity={isCloudSel ? 0.1 : 0.04}
                          stroke={isCloudSel ? '#2563EB' : strokeColor}
                          strokeWidth={Math.max(1.6, 1.8 * zoom)}
                          strokeLinejoin="round"
                        />
                        {cloud.label.trim() && (
                          <text
                            x={rx + rw}
                            y={Math.max(12, ry - 4)}
                            textAnchor="end"
                            fill={isCloudSel ? '#2563EB' : strokeColor}
                            fontSize={Math.max(10, 11 * zoom)}
                            fontWeight={700}
                            fontFamily="IBM Plex Mono, ui-monospace, monospace"
                            className="select-none"
                          >
                            {cloud.label}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {pageBalloons.map((b) => {
                    const isSelected = selectedIdSet.has(b.id);
                    const isDraggingThis = Boolean(dragBalloonIds?.includes(b.id));
                    const activeX = isDraggingThis ? clamp01(b.x + dragDelta.dx) : b.x;
                    const activeY = isDraggingThis ? clamp01(b.y + dragDelta.dy) : b.y;
                    const cx = activeX * metrics.cssWidth;
                    const cy = activeY * metrics.cssHeight;

                    const activeBox =
                      resizeState && resizeState.balloonId === b.id
                        ? resizeState.liveBox
                        : b.box;

                    const boxPx = activeBox
                      ? {
                          minX: activeBox.x * metrics.cssWidth,
                          minY: activeBox.y * metrics.cssHeight,
                          maxX: (activeBox.x + activeBox.w) * metrics.cssWidth,
                          maxY: (activeBox.y + activeBox.h) * metrics.cssHeight,
                          w: activeBox.w * metrics.cssWidth,
                          h: activeBox.h * metrics.cssHeight,
                        }
                      : null;

                    const effectiveLeaderTarget =
                      !boxPx
                        ? dragLeaderState && dragLeaderState.balloonId === b.id
                          ? dragLeaderState.liveTarget
                          : b.leaderTarget
                        : undefined;

                    const manualTargetPx = effectiveLeaderTarget
                      ? {
                          x: effectiveLeaderTarget.x * metrics.cssWidth,
                          y: effectiveLeaderTarget.y * metrics.cssHeight,
                        }
                      : null;

                    const leader =
                      balloonStyle.leaderStyle !== 'none'
                        ? boxPx
                          ? computeLeaderSegment({ x: cx, y: cy }, scaledRadius, boxPx)
                          : manualTargetPx
                            ? computePointLeaderSegment(
                                { x: cx, y: cy },
                                scaledRadius,
                                manualTargetPx
                              )
                            : null
                        : null;

                    const arrowWings =
                      leader && balloonStyle.leaderStyle === 'arrow'
                        ? computeArrowheadWings(leader, 7.5 * Math.max(0.85, zoom), 3.2 * Math.max(0.85, zoom))
                        : null;

                    const label = b.charNo || '?';
                    const baseFontSize =
                      label.length <= 2
                        ? scaledRadius * 0.96
                        : label.length === 3
                          ? scaledRadius * 0.78
                          : scaledRadius * 0.64;
                    const fontSize = baseFontSize * fontScale;

                    const shapePoints =
                      balloonStyle.shape !== 'circle'
                        ? getBalloonShapeVertices(balloonStyle.shape, scaledRadius)
                            .map((p) => `${(cx + p.x).toFixed(1)},${(cy + p.y).toFixed(1)}`)
                            .join(' ')
                        : '';

                    const showResizeHandles =
                      tool === 'select' &&
                      isSelected &&
                      selectedOnPage.length === 1 &&
                      Boolean(boxPx);

                    const showLeaderHandle =
                      tool === 'select' &&
                      isSelected &&
                      selectedOnPage.length === 1 &&
                      Boolean(manualTargetPx);

                    const deltaColor = getDeltaColor(b.deltaStatus);
                    const effStroke = deltaColor ?? balloonStyle.strokeColor;
                    const effText = deltaColor ?? balloonStyle.textColor;
                    const isDeletedDelta = b.deltaStatus === 'Deleted';

                    return (
                      <g key={b.id}>
                        {/* Capture Box */}
                        {boxPx && (balloonStyle.showCaptureBoxes || showResizeHandles) && (
                          <rect
                            x={boxPx.minX}
                            y={boxPx.minY}
                            width={boxPx.w}
                            height={boxPx.h}
                            fill={isSelected ? '#2563EB' : effStroke}
                            fillOpacity={isSelected ? 0.1 : 0.05}
                            stroke={isSelected ? '#2563EB' : effStroke}
                            strokeOpacity={isSelected ? 0.92 : 0.6}
                            strokeWidth={isSelected ? 1.5 : 1}
                            strokeDasharray={isDeletedDelta ? '3 2' : undefined}
                            className="pointer-events-none"
                          />
                        )}

                        {/* Capture Box Corner Resize Handles */}
                        {showResizeHandles && boxPx && (
                          <>
                            {(
                              [
                                ['nw', boxPx.minX, boxPx.minY, 'cursor-nwse-resize'],
                                ['ne', boxPx.maxX, boxPx.minY, 'cursor-nesw-resize'],
                                ['sw', boxPx.minX, boxPx.maxY, 'cursor-nesw-resize'],
                                ['se', boxPx.maxX, boxPx.maxY, 'cursor-nwse-resize'],
                              ] as Array<[ResizeCorner, number, number, string]>
                            ).map(([corner, hx, hy, cursorCls]) => (
                              <rect
                                key={corner}
                                x={hx - 4}
                                y={hy - 4}
                                width={8}
                                height={8}
                                rx={1.5}
                                fill="#FFFFFF"
                                stroke="#2563EB"
                                strokeWidth={1.5}
                                className={cursorCls}
                                onPointerDown={(e) => handleCornerResizeDown(e, b, corner)}
                              />
                            ))}
                          </>
                        )}

                        {/* Perimeter-anchored or Manual Leader Line + Optional Arrowhead */}
                        {leader && (
                          <>
                            <line
                              x1={leader.x1}
                              y1={leader.y1}
                              x2={leader.x2}
                              y2={leader.y2}
                              stroke={isSelected ? '#2563EB' : effStroke}
                              strokeWidth={Math.max(1.2, 1.35 * zoom)}
                              strokeDasharray={isDeletedDelta ? '3 2' : undefined}
                              strokeLinecap="round"
                              className="pointer-events-none"
                            />
                            {arrowWings && (
                              <polygon
                                points={`${leader.x2},${leader.y2} ${arrowWings[0].x},${arrowWings[0].y} ${arrowWings[1].x},${arrowWings[1].y}`}
                                fill={isSelected ? '#2563EB' : effStroke}
                                className="pointer-events-none"
                              />
                            )}
                          </>
                        )}

                        {/* Draggable Manual Leader Tip Handle */}
                        {showLeaderHandle && manualTargetPx && (
                          <polygon
                            points={`${manualTargetPx.x},${manualTargetPx.y - 6} ${manualTargetPx.x + 6},${manualTargetPx.y} ${manualTargetPx.x},${manualTargetPx.y + 6} ${manualTargetPx.x - 6},${manualTargetPx.y}`}
                            fill="#FFFFFF"
                            stroke="#2563EB"
                            strokeWidth={1.75}
                            className="cursor-move"
                            onPointerDown={(e) => handleLeaderTipDown(e, b)}
                          >
                            <title>Drag leader arrowhead tip to point at feature</title>
                          </polygon>
                        )}

                        {/* Draggable Balloon Shape */}
                        <g
                          pointerEvents={tool === 'select' ? 'auto' : 'none'}
                          onPointerDown={(e) => handleBalloonPointerDown(e, b)}
                          className={
                            tool === 'select'
                              ? 'cursor-grab active:cursor-grabbing'
                              : 'pointer-events-none'
                          }
                        >
                          {isSelected && (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={scaledRadius + 4.5}
                              fill="none"
                              stroke="#2563EB"
                              strokeWidth={1.75}
                              strokeDasharray="3 2"
                            />
                          )}

                          {balloonStyle.shape === 'circle' ? (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={scaledRadius}
                              fill={balloonStyle.fillColor}
                              fillOpacity={balloonStyle.fillOpacity}
                              stroke={effStroke}
                              strokeWidth={Math.max(1.5, 1.8 * zoom)}
                              strokeDasharray={isDeletedDelta ? '3 2' : undefined}
                            />
                          ) : (
                            <polygon
                              points={shapePoints}
                              fill={balloonStyle.fillColor}
                              fillOpacity={balloonStyle.fillOpacity}
                              stroke={effStroke}
                              strokeWidth={Math.max(1.5, 1.8 * zoom)}
                              strokeDasharray={isDeletedDelta ? '3 2' : undefined}
                              strokeLinejoin="round"
                            />
                          )}

                          <text
                            x={cx}
                            y={cy}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={effText}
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

                  {/* Proposed Auto-Ballooning Candidate Boxes & Ghost Badges */}
                  {pageCandidates.map((cand, idx) => {
                    const bx = cand.box.x * metrics.cssWidth;
                    const by = cand.box.y * metrics.cssHeight;
                    const bw = cand.box.w * metrics.cssWidth;
                    const bh = cand.box.h * metrics.cssHeight;
                    const gx = cand.suggestedPoint.x * metrics.cssWidth;
                    const gy = cand.suggestedPoint.y * metrics.cssHeight;
                    const strokeColor = cand.selected ? '#059669' : '#94A3B8';

                    return (
                      <g
                        key={cand.id}
                        className="cursor-pointer"
                        onPointerDown={(e) => {
                          if (e.button !== 0 || isSpaceDown) return;
                          e.stopPropagation();
                          onToggleAutoCandidate(cand.id);
                        }}
                      >
                        <title>{`${cand.rawText} (${cand.featureType}) — Click to ${cand.selected ? 'deselect' : 'select'}`}</title>
                        <rect
                          x={bx}
                          y={by}
                          width={bw}
                          height={bh}
                          fill={strokeColor}
                          fillOpacity={cand.selected ? 0.14 : 0.05}
                          stroke={strokeColor}
                          strokeWidth={1.5}
                          strokeDasharray="4 2.5"
                        />
                        <circle
                          cx={gx}
                          cy={gy}
                          r={Math.max(8, scaledRadius * 0.82)}
                          fill="#FFFFFF"
                          fillOpacity={0.92}
                          stroke={strokeColor}
                          strokeWidth={1.6}
                          strokeDasharray="3 2"
                        />
                        <text
                          x={gx}
                          y={gy}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={strokeColor}
                          fontSize={Math.max(9, scaledRadius * 0.72)}
                          fontWeight={700}
                          fontFamily="IBM Plex Mono, ui-monospace, monospace"
                          className="pointer-events-none select-none"
                        >
                          {cand.selected ? `+${idx + 1}` : '×'}
                        </text>
                      </g>
                    );
                  })}

                  {/* Active Rubber-Band Box Capture / Auto-Area / Revision Cloud Preview */}
                  {draftRect &&
                    (tool === 'cloud' ? (
                      <path
                        d={buildRevisionCloudPath(
                          draftRect.x * metrics.cssWidth,
                          draftRect.y * metrics.cssHeight,
                          draftRect.w * metrics.cssWidth,
                          draftRect.h * metrics.cssHeight,
                          14
                        )}
                        fill="#DC2626"
                        fillOpacity={0.08}
                        stroke="#DC2626"
                        strokeWidth={1.6}
                        strokeDasharray="4 3"
                        className="pointer-events-none"
                      />
                    ) : (
                      <rect
                        x={draftRect.x * metrics.cssWidth}
                        y={draftRect.y * metrics.cssHeight}
                        width={draftRect.w * metrics.cssWidth}
                        height={draftRect.h * metrics.cssHeight}
                        fill={tool === 'auto-area' ? '#059669' : '#2563EB'}
                        fillOpacity={0.12}
                        stroke={tool === 'auto-area' ? '#059669' : '#2563EB'}
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        className="pointer-events-none"
                      />
                    ))}

                  {/* Active Select Marquee Preview */}
                  {marqueeRect && (
                    <rect
                      x={marqueeRect.x * metrics.cssWidth}
                      y={marqueeRect.y * metrics.cssHeight}
                      width={marqueeRect.w * metrics.cssWidth}
                      height={marqueeRect.h * metrics.cssHeight}
                      fill="#2563EB"
                      fillOpacity={0.08}
                      stroke="#2563EB"
                      strokeWidth={1.25}
                      strokeDasharray="3 2"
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

        {/* Quiet bottom-left coordinate/zone HUD */}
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
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>Ctrl+Wheel Zoom · Space+Drag Pan</span>
          </div>
        )}
      </div>
    );
  }
);

DrawingCanvas.displayName = 'DrawingCanvas';
