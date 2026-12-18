import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanelLeftClose } from 'lucide-react';
import type { BalloonItem, RevisionCloud } from '../types';
import { renderPdfPageToCanvas, type PdfDocumentProxy } from '../utils/pdfEngine';
import { evaluateSampleStatus } from './InspectionTable';

interface SheetThumbnailDrawerProps {
  pdfDoc: PdfDocumentProxy | null;
  pageCount: number;
  currentPage: number;
  balloons: BalloonItem[];
  revisionClouds: RevisionCloud[];
  shopSampleCount: number;
  onSelectPage: (page: number) => void;
  onClose: () => void;
}

interface ThumbnailTileProps {
  pdfDoc: PdfDocumentProxy;
  pageNumber: number;
  isActive: boolean;
  balloonCount: number;
  failCount: number;
  cloudCount: number;
  onSelect: () => void;
}

const ThumbnailTile: React.FC<ThumbnailTileProps> = ({
  pdfDoc,
  pageNumber,
  isActive,
  balloonCount,
  failCount,
  cloudCount,
  onSelect,
}) => {
  const containerRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !canvasRef.current) return;
    const canvasEl = canvasRef.current;
    const token: { cancelled: boolean; cancel?: () => void } = { cancelled: false };
    setRendered(false);
    renderPdfPageToCanvas(pdfDoc, pageNumber, 0.2, canvasEl, token)
      .then((m) => {
        if (!token.cancelled && m) {
          // Allow CSS max-w-full/max-h-full to fit the sheet proportionally regardless of page size
          canvasEl.style.width = '';
          canvasEl.style.height = '';
          setRendered(true);
        }
      })
      .catch(() => {
        // Ignore thumbnail cancel/render errors
      });
    return () => {
      token.cancelled = true;
      token.cancel?.();
    };
  }, [pdfDoc, pageNumber, visible]);

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={onSelect}
      className={`w-full text-left p-1.5 rounded-md border transition-colors cursor-pointer ${
        isActive
          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 ring-1 ring-blue-500/40'
          : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
      }`}
    >
      <div className="relative w-full aspect-[4/3] bg-slate-100 dark:bg-slate-950 rounded-xs overflow-hidden flex items-center justify-center border border-slate-200/70 dark:border-slate-800">
        <canvas
          ref={canvasRef}
          className={`w-auto h-auto max-w-full max-h-full object-contain transition-opacity ${
            rendered ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {!rendered && (
          <span className="absolute text-[10px] font-mono text-slate-400">Sht {pageNumber}</span>
        )}
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
        <span
          className={`font-semibold ${
            isActive ? 'text-blue-700 dark:text-blue-300' : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          Sht {pageNumber}
        </span>

        <div className="flex items-center gap-1">
          {cloudCount > 0 && (
            <span
              className="px-1 py-0.2 rounded text-[10px] bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300"
              title={`${cloudCount} revision cloud(s)`}
            >
              R{cloudCount}
            </span>
          )}
          {failCount > 0 && (
            <span
              className="px-1 py-0.2 rounded text-[10px] font-bold bg-red-100 dark:bg-red-950/80 text-red-700 dark:text-red-300"
              title={`${failCount} out-of-tolerance characteristic(s)`}
            >
              {failCount}F
            </span>
          )}
          <span
            className="px-1 py-0.2 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            title={`${balloonCount} characteristic(s) on sheet ${pageNumber}`}
          >
            {balloonCount}
          </span>
        </div>
      </div>
    </button>
  );
};

export const SheetThumbnailDrawer: React.FC<SheetThumbnailDrawerProps> = ({
  pdfDoc,
  pageCount,
  currentPage,
  balloons,
  revisionClouds,
  shopSampleCount,
  onSelectPage,
  onClose,
}) => {
  const sheetStats = useMemo(() => {
    const map = new Map<number, { count: number; fails: number; clouds: number }>();
    for (let p = 1; p <= pageCount; p++) {
      map.set(p, { count: 0, fails: 0, clouds: 0 });
    }
    for (const b of balloons) {
      const entry = map.get(b.page);
      if (!entry) continue;
      entry.count++;
      if (evaluateSampleStatus(b, shopSampleCount).status === 'FAIL') {
        entry.fails++;
      }
    }
    for (const c of revisionClouds) {
      const entry = map.get(c.page);
      if (entry) entry.clouds++;
    }
    return map;
  }, [balloons, pageCount, revisionClouds, shopSampleCount]);

  if (!pdfDoc || pageCount <= 0) return null;

  return (
    <aside
      className="w-36 shrink-0 flex flex-col bg-slate-50 dark:bg-[#0D1320] border-r border-slate-200 dark:border-slate-800 select-none"
      aria-label="Drawing sheet thumbnails"
    >
      <div className="h-8 shrink-0 flex items-center justify-between px-2.5 border-b border-slate-200 dark:border-slate-800">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
          Sheets ({pageCount})
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          title="Hide sheet thumbnails"
          aria-label="Hide sheet thumbnails"
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {Array.from({ length: pageCount }, (_, i) => i + 1).map((pageNumber) => {
          const stats = sheetStats.get(pageNumber) ?? { count: 0, fails: 0, clouds: 0 };
          return (
            <ThumbnailTile
              key={pageNumber}
              pdfDoc={pdfDoc}
              pageNumber={pageNumber}
              isActive={pageNumber === currentPage}
              balloonCount={stats.count}
              failCount={stats.fails}
              cloudCount={stats.clouds}
              onSelect={() => onSelectPage(pageNumber)}
            />
          );
        })}
      </div>
    </aside>
  );
};
