import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cloud,
  Columns2,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderOpen,
  GitCompareArrows,
  HardDrive,
  HelpCircle,
  Loader2,
  Maximize2,
  Moon,
  MousePointer2,
  MoveHorizontal,
  PanelLeft,
  PlusCircle,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Rows2,
  Save,
  ScanSearch,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  Unlock,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { SaveStatus } from '../state/useProjectStore';
import type { StorageMode } from '../state/persistence';
import type {
  OcrRotation,
  SplitOrientation,
  ThemeMode,
  ToleranceDefaults,
  ToolMode,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface ToolbarProps {
  hasDocument: boolean;
  fileName: string;
  pageCount: number;
  currentPage: number;
  onChangePage: (page: number) => void;
  onRotateSheet: (deltaDeg: 90 | -90) => void;
  zoom: number;
  onChangeZoom: (zoom: number) => void;
  onFitWidth: () => void;
  onFitPage: () => void;
  tool: ToolMode;
  onChangeTool: (tool: ToolMode) => void;
  ocrRotation: OcrRotation;
  onChangeOcrRotation: (rot: OcrRotation) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  splitOrientation: SplitOrientation;
  onToggleSplitOrientation: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  tolerances: ToleranceDefaults;
  balloonCount: number;
  isExporting: boolean;
  isAutoDetecting: boolean;
  hasDiffOverlay: boolean;
  diffOverlayEnabled: boolean;
  shopSampleCount: number;
  onAutoDetectPage: () => void;
  onToggleDiffOverlay: () => void;
  onOpenFairForms: (tab: 'form1' | 'form2' | 'template') => void;
  onOpenReadinessCheck: () => void;
  onOpenFile: (file: File) => void;
  onSwapRevision: (file: File) => void;
  onLoadProjectJson: (file: File) => void;
  onSaveProjectJson: () => void;
  onExportPdf: () => void;
  onExportCurrentSheetPdf: () => void;
  onExportBatchSheetZip: () => void;
  onExportFullPackageZip: () => void;
  onExportAs9102: () => void;
  onExportShopSheet: () => void;
  onExportPdfReport: () => void;
  onExportCsv: () => void;
  onOpenSettings: () => void;
  showThumbnails: boolean;
  onToggleThumbnails: () => void;
  onOpenShortcuts: () => void;
  storageMode: StorageMode;
  folderName: string | null;
  folderNeedsReconnect: boolean;
  saveStatus: SaveStatus;
  onReconnectFolder: () => void;
}

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

export const Toolbar: React.FC<ToolbarProps> = ({
  hasDocument,
  fileName,
  pageCount,
  currentPage,
  onChangePage,
  onRotateSheet,
  zoom,
  onChangeZoom,
  onFitWidth,
  onFitPage,
  tool,
  onChangeTool,
  ocrRotation,
  onChangeOcrRotation,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  splitOrientation,
  onToggleSplitOrientation,
  theme,
  onToggleTheme,
  tolerances,
  balloonCount,
  isExporting,
  isAutoDetecting,
  hasDiffOverlay,
  diffOverlayEnabled,
  shopSampleCount,
  onAutoDetectPage,
  onToggleDiffOverlay,
  onOpenFairForms,
  onOpenReadinessCheck,
  onOpenFile,
  onSwapRevision,
  onLoadProjectJson,
  onSaveProjectJson,
  onExportPdf,
  onExportCurrentSheetPdf,
  onExportBatchSheetZip,
  onExportFullPackageZip,
  onExportAs9102,
  onExportShopSheet,
  onExportPdfReport,
  onExportCsv,
  onOpenSettings,
  showThumbnails,
  onToggleThumbnails,
  onOpenShortcuts,
  storageMode,
  folderName,
  folderNeedsReconnect,
  saveStatus,
  onReconnectFolder,
}) => {
  const openInputRef = useRef<HTMLInputElement>(null);
  const swapInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    if (exportOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [exportOpen]);

  const stepZoom = (direction: -1 | 1) => {
    if (direction === 1) {
      const next = ZOOM_STEPS.find((z) => z > zoom + 0.01) ?? Math.min(4, +(zoom + 0.25).toFixed(2));
      onChangeZoom(next);
    } else {
      const prev =
        [...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.01) ??
        Math.max(0.25, +(zoom - 0.25).toFixed(2));
      onChangeZoom(prev);
    }
  };

  const tolShortLabel =
    tolerances.mode === 'iso-2768'
      ? `ISO ${tolerances.isoLinearClass}${tolerances.isoGeoClass}`
      : tolerances.units;

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-2 px-3 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 select-none z-30">
      <input
        ref={openInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,.json,.balloon.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onOpenFile(file);
          e.target.value = '';
        }}
      />
      <input
        ref={swapInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onSwapRevision(file);
          e.target.value = '';
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,.balloon.json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onLoadProjectJson(file);
          e.target.value = '';
        }}
      />

      {/* Left: Brand + Document + Undo/Redo */}
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 pr-2 border-r border-slate-200 dark:border-slate-800">
          PrintBalloon
        </span>

        <button
          type="button"
          onClick={() => openInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Open PDF drawing, raster scan, or .balloon.json"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Open</span>
        </button>

        {hasDocument && (
          <button
            type="button"
            onClick={() => swapInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Swap PDF revision underneath existing balloons and launch Red/Cyan Visual Diff"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Swap Rev</span>
          </button>
        )}

        {hasDocument && hasDiffOverlay && (
          <button
            type="button"
            onClick={onToggleDiffOverlay}
            className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              diffOverlayEnabled
                ? 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-200 border-cyan-300 dark:border-cyan-700'
                : 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Toggle Red/Cyan Visual Revision Diff overlay"
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Diff</span>
          </button>
        )}

        <div className="flex items-center gap-0.5 pl-1 border-l border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors shrink-0 cursor-pointer"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors shrink-0 cursor-pointer"
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="hidden 2xl:flex items-center gap-0.5 pl-1 border-l border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            title="Import .balloon.json project"
            aria-label="Import project JSON"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onSaveProjectJson}
            disabled={!hasDocument && balloonCount === 0}
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
            title="Save .balloon.json project"
            aria-label="Save project JSON"
          >
            <Save className="w-3.5 h-3.5" />
          </button>
        </div>

        {fileName && (
          <span
            className="hidden 2xl:inline-block text-xs text-slate-500 dark:text-slate-400 truncate max-w-[140px] pl-1"
            title={fileName}
          >
            {fileName}
          </span>
        )}
      </div>

      {/* Center: Tool Mode + OCR Rotation + Page + Zoom / Fit */}
      <div className="flex-1 min-w-0 flex items-center justify-start 2xl:justify-center gap-1.5 overflow-x-auto no-scrollbar px-1">
        <div
          className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 shrink-0"
          role="group"
          aria-label="Ballooning tools"
        >
          <button
            type="button"
            onClick={() => onChangeTool('select')}
            className={`inline-flex items-center gap-1.5 h-7 px-2 text-xs font-medium rounded-[5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'select'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Select, multi-select marquee, drag, and resize boxes (V)"
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Select</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTool('balloon')}
            className={`inline-flex items-center gap-1.5 h-7 px-2 text-xs font-medium rounded-[5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'balloon'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Click anywhere on print to place numbered balloon (B)"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Balloon</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTool('box')}
            className={`inline-flex items-center gap-1.5 h-7 px-2 text-xs font-medium rounded-[5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'box'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Drag box around callout to extract vector text or local OCR (C)"
          >
            <ScanText className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Box Capture</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTool('auto-area')}
            className={`inline-flex items-center gap-1.5 h-7 px-2 text-xs font-medium rounded-[5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'auto-area'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Drag area to locally auto-detect dimensional callouts for review (A)"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Auto Area</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTool('cloud')}
            className={`inline-flex items-center gap-1.5 h-7 px-2 text-xs font-medium rounded-[5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === 'cloud'
                ? 'bg-red-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Drag scalloped Revision Cloud around drawing changes (R)"
          >
            <Cloud className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Cloud</span>
          </button>
        </div>

        {hasDocument && (
          <button
            type="button"
            disabled={isAutoDetecting}
            onClick={onAutoDetectPage}
            className="inline-flex items-center gap-1.5 h-8 px-2 text-xs font-medium rounded-md text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Locally detect all dimensional callouts on the active sheet for review"
          >
            {isAutoDetecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline">Auto Page</span>
          </button>
        )}

        {/* OCR Rotation Selector (Auto / 0° / 90° / 270°) */}
        <div
          className="inline-flex items-center gap-1 pl-1.5 border-l border-slate-200 dark:border-slate-800 shrink-0"
          title="OCR orientation: Auto automatically compares 270° and 90° on tall vertical callouts"
        >
          <span className="hidden 2xl:inline text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
            OCR
          </span>
          <select
            value={String(ocrRotation)}
            onChange={(e) => {
              const v = e.target.value;
              onChangeOcrRotation(v === 'auto' ? 'auto' : (Number(v) as 0 | 90 | 270));
            }}
            aria-label="OCR Rotation"
            className="h-7 px-1.5 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
          >
            <option value="auto">Auto</option>
            <option value="0">0°</option>
            <option value="90">90°</option>
            <option value="270">270°</option>
          </select>
        </div>

        {/* Sheet Navigation + Thumbnail Drawer Toggle */}
        {hasDocument && (
          <div className="inline-flex items-center gap-0.5 pl-2 border-l border-slate-200 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={onToggleThumbnails}
              className={`inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors cursor-pointer ${
                showThumbnails
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Toggle multi-sheet thumbnail sidebar"
              aria-label="Toggle sheet thumbnails"
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangePage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors cursor-pointer"
              title="Previous sheet"
              aria-label="Previous sheet"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              <select
                value={currentPage}
                onChange={(e) => onChangePage(Number(e.target.value))}
                aria-label="Jump to sheet"
                className="h-7 px-1.5 text-xs font-mono tabular-nums rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
              >
                {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
                  <option key={p} value={p}>
                    Sht {p}
                  </option>
                ))}
              </select>
              <span className="text-slate-400 dark:text-slate-500">/ {pageCount}</span>
            </div>

            <button
              type="button"
              onClick={() => onChangePage(Math.min(pageCount, currentPage + 1))}
              disabled={currentPage >= pageCount}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors cursor-pointer"
              title="Next sheet"
              aria-label="Next sheet"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />

            <button
              type="button"
              onClick={() => onRotateSheet(-90)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Rotate active sheet 90° CCW (rotates PDF sheet and balloons in sync)"
              aria-label="Rotate sheet 90 degrees counter-clockwise"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onRotateSheet(90)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Rotate active sheet 90° CW (rotates PDF sheet and balloons in sync)"
              aria-label="Rotate sheet 90 degrees clockwise"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Zoom + Fit Controls */}
        {hasDocument && (
          <div className="inline-flex items-center gap-0.5 pl-2 border-l border-slate-200 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeZoom(1)}
              className="h-7 px-1.5 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              title="Reset zoom to 100%"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onFitWidth}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Fit to Width"
              aria-label="Fit to Width"
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onFitPage}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Fit to Page"
              aria-label="Fit to Page"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Right: FAIR Forms, Settings, PWA Install, Split Layout, Theme, Export */}
      <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => onOpenFairForms('form1')}
          className="inline-flex items-center gap-1.5 h-8 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="AS9102 Form 1 (Part Accountability), Form 2 (Materials & Processes), and Shop Template Editor"
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">FAIR Forms</span>
        </button>

        <button
          id="folderReconnectBtn"
          type="button"
          hidden={!folderNeedsReconnect}
          onClick={onReconnectFolder}
          className="inline-flex items-center gap-1 h-8 px-2 text-xs font-medium rounded-md text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 border border-amber-300 dark:border-amber-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Reconnect write permission to your linked local folder"
        >
          <Unlock className="w-3.5 h-3.5" />
          <span>Reconnect Folder</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2 text-[11px] font-medium rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title={`Local storage: ${
            storageMode === 'folder' && folderName ? folderName : 'Browser Cache (IndexedDB)'
          }${saveStatus === 'saving' ? ' — Saving…' : saveStatus === 'cached-disconnected' ? ' — Cached (Reconnect Folder)' : ''}`}
        >
          <HardDrive className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
          <span className="max-w-[110px] truncate">
            {storageMode === 'folder' && folderName ? folderName : 'Browser Cache'}
          </span>
          {saveStatus === 'saving' && (
            <span className="text-[10px] text-blue-600 dark:text-blue-400">Saving…</span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 h-8 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Title-block tolerances, ISO 2768, zone grid, and balloon styling"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Settings</span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {tolShortLabel}
          </span>
        </button>

        <PWAInstallButton />

        <button
          type="button"
          onClick={onToggleSplitOrientation}
          className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-colors shrink-0 cursor-pointer"
          title={
            splitOrientation === 'horizontal'
              ? 'Switch to Side-by-Side split'
              : 'Switch to Top/Bottom split'
          }
          aria-label="Toggle split layout orientation"
        >
          {splitOrientation === 'horizontal' ? (
            <Columns2 className="w-4 h-4" />
          ) : (
            <Rows2 className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-colors shrink-0 cursor-pointer"
          title="Help, keyboard shortcuts & AI agent guide (?)"
          aria-label="Help and Reference"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-colors shrink-0 cursor-pointer"
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          aria-label="Toggle color theme"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <div className="relative" ref={exportMenuRef}>
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            disabled={isExporting || (!hasDocument && balloonCount === 0)}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-md text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExporting ? 'Exporting…' : 'Export'}</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-80" />
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-76 rounded-lg bg-white dark:bg-[#161F2E] border border-slate-200 dark:border-slate-700 shadow-lg py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onOpenReadinessCheck();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <div className="font-semibold">Run FAIR Readiness Audit</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Check Forms 1–3, NCRs &amp; numbering before release
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportFullPackageZip();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-800 dark:text-slate-100 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
              >
                <FolderArchive className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div>
                  <div className="font-semibold">Full Inspection Package (.zip)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ballooned PDFs + Report PDF + FAIR + Shop + CSV + JSON
                  </div>
                </div>
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />

              <button
                type="button"
                disabled={!hasDocument}
                onClick={() => {
                  setExportOpen(false);
                  onExportPdf();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <FileText className="w-4 h-4 text-red-600 shrink-0" />
                <div>
                  <div className="font-medium">Ballooned PDF (All Sheets, Vector)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Stamps shapes, arrows &amp; boxes onto PDF
                  </div>
                </div>
              </button>

              {hasDocument && pageCount > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false);
                      onExportCurrentSheetPdf();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0 ml-0.5" />
                    <span>Current Sheet Only (Sheet {currentPage} PDF)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportOpen(false);
                      onExportBatchSheetZip();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FolderArchive className="w-3.5 h-3.5 text-slate-500 shrink-0 ml-0.5" />
                    <span>Batch Per-Sheet PDFs ({pageCount} files, .zip)</span>
                  </button>
                </>
              )}

              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />

              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportAs9102();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                <div>
                  <div className="font-medium">AS9102 Rev C FAIR (Forms 1–3, .xlsx)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    3-tab workbook with formula-synced Fields 1–4
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportShopSheet();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                <div>
                  <div className="font-medium">Shop Inspection Sheet (.xlsx)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    N={shopSampleCount} samples, live Pass/Fail &amp; OOT highlight
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportPdfReport();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div>
                  <div className="font-medium">Printable FAIR &amp; Shop Report (.pdf)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Vector Forms 1–3 summary report with PASS/FAIL badges
                  </div>
                </div>
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />

              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportCsv();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-4 h-4 text-slate-500 shrink-0" />
                <span>Export CSV (.csv)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onSaveProjectJson();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Save className="w-4 h-4 text-slate-500 shrink-0" />
                <span>Save Project (.balloon.json)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
