import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Download,
  FolderOpen,
  HardDrive,
  ImagePlus,
  Lock,
  RefreshCw,
  Stamp,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  formatBytes,
  type StorageMode,
} from '../state/persistence';
import type { PersistenceStatus, StorageEstimateInfo } from '../state/useProjectStore';
import {
  INCH_DECIMAL_DEFAULTS,
  MM_DECIMAL_DEFAULTS,
  type AutoDetectMode,
  type BalloonStyle,
  type BalloonStylePreset,
  type ExportBrandingConfig,
  type Iso2768GeoClass,
  type Iso2768LinearClass,
  type PrintUnitMode,
  type ToleranceDefaults,
  type ZoneGridConfig,
} from '../types';
import { getBalloonShapeVertices } from '../utils/coordinateMath';
import { triggerFileDownload } from '../utils/exportExcel';
import { lookupIso2768Geometric, lookupIso2768Linear } from '../utils/iso2768';
import { parseStylePresetsJson, serializeStylePresetsJson } from '../utils/stylePresets';
import { useRestoreFocus } from '../hooks/useRestoreFocus';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  tolerances: ToleranceDefaults;
  onChangeTolerances: (next: ToleranceDefaults) => void;
  onSetUnitPreference: (pref: PrintUnitMode) => void;
  balloonStyle: BalloonStyle;
  onChangeBalloonStyle: (next: BalloonStyle) => void;
  exportBranding: ExportBrandingConfig;
  onChangeExportBranding: (next: ExportBrandingConfig) => void;
  stylePresets: BalloonStylePreset[];
  onSaveStylePreset: (name: string) => void;
  onDeleteStylePreset: (id: string) => void;
  onImportStylePresets: (presets: BalloonStylePreset[]) => void;
  autoDetectMode: AutoDetectMode;
  onChangeAutoDetectMode: (mode: AutoDetectMode) => void;
  zoneGrid: ZoneGridConfig;
  onChangeZoneGrid: (next: ZoneGridConfig) => void;
  storageMode: StorageMode;
  folderName: string | null;
  folderNeedsReconnect: boolean;
  directoryPickerSupported: boolean;
  storageEstimate: StorageEstimateInfo;
  currentProjectBytes: number;
  persistenceStatus: PersistenceStatus;
  onChooseLocalFolder: () => void;
  onSwitchToBrowserCache: () => void;
  onReconnectFolder: () => void;
  onReloadFromFolder: () => void;
  onRequestPersistentStorage: () => void;
  onClearBrowserCache: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const PresetShapeBadge: React.FC<{ style: BalloonStyle }> = ({ style }) => {
  const r = 9;
  const cx = 12;
  const cy = 12;
  const pts =
    style.shape !== 'circle'
      ? getBalloonShapeVertices(style.shape, r)
          .map((p) => `${(cx + p.x).toFixed(1)},${(cy + p.y).toFixed(1)}`)
          .join(' ')
      : '';

  return (
    <svg width={24} height={24} viewBox="0 0 24 24" className="shrink-0">
      {style.shape === 'circle' ? (
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={style.fillColor}
          fillOpacity={style.fillOpacity}
          stroke={style.strokeColor}
          strokeWidth={1.6}
        />
      ) : (
        <polygon
          points={pts}
          fill={style.fillColor}
          fillOpacity={style.fillOpacity}
          stroke={style.strokeColor}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      )}
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fill={style.textColor}
        fontSize={8.5}
        fontWeight={700}
        fontFamily="IBM Plex Mono, ui-monospace, monospace"
      >
        1
      </text>
    </svg>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  tolerances,
  onChangeTolerances,
  onSetUnitPreference,
  balloonStyle,
  onChangeBalloonStyle,
  exportBranding,
  onChangeExportBranding,
  stylePresets,
  onSaveStylePreset,
  onDeleteStylePreset,
  onImportStylePresets,
  autoDetectMode,
  onChangeAutoDetectMode,
  zoneGrid,
  onChangeZoneGrid,
  storageMode,
  folderName,
  folderNeedsReconnect,
  directoryPickerSupported,
  storageEstimate,
  currentProjectBytes,
  persistenceStatus,
  onChooseLocalFolder,
  onSwitchToBrowserCache,
  onReconnectFolder,
  onReloadFromFolder,
  onRequestPersistentStorage,
  onClearBrowserCache,
  onNotify,
}) => {
  useRestoreFocus(isOpen);
  const [colsInput, setColsInput] = useState(zoneGrid.cols.join(', '));
  const [rowsInput, setRowsInput] = useState(zoneGrid.rows.join(', '));
  const [presetNameInput, setPresetNameInput] = useState('');
  const presetFileRef = useRef<HTMLInputElement>(null);
  const logoFileRef = useRef<HTMLInputElement>(null);

  const handleLogoFileUpload = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    const allowedMime =
      file.type === '' ||
      file.type === 'image/png' ||
      file.type === 'image/jpeg' ||
      file.type === 'image/webp';
    const isSvg = file.type === 'image/svg+xml' || lowerName.endsWith('.svg');
    if (isSvg || !allowedMime) {
      onNotify('Please select a PNG, JPEG, or WebP logo file (SVG is not supported).', 'warning');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify('Logo file is too large. Please select an image under 10 MB.', 'warning');
      return;
    }

    try {
      const bitmap = await createImageBitmap(file);
      try {
        const maxW = 360;
        const maxH = 120;
        const scale = Math.min(1, maxW / Math.max(1, bitmap.width), maxH / Math.max(1, bitmap.height));
        const w = Math.max(1, Math.round(bitmap.width * scale));
        const h = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.drawImage(bitmap, 0, 0, w, h);
        const pngDataUrl = canvas.toDataURL('image/png');
        onChangeExportBranding({ ...exportBranding, companyLogoDataUrl: pngDataUrl });
        onNotify(`Loaded company logo "${file.name}" (${w}×${h}px, stored locally).`, 'success');
      } finally {
        bitmap.close();
      }
    } catch {
      onNotify('Could not read logo image. Please select a valid PNG, JPEG, or WebP file.', 'error');
    }
  };

  useEffect(() => {
    if (isOpen) {
      setColsInput(zoneGrid.cols.join(', '));
      setRowsInput(zoneGrid.rows.join(', '));
    }
  }, [isOpen, zoneGrid.cols, zoneGrid.rows]);

  if (!isOpen) return null;

  const updateDecimal = (key: keyof ToleranceDefaults['decimal'], raw: string) => {
    const val = parseFloat(raw);
    if (!Number.isNaN(val) && val >= 0) {
      onChangeTolerances({
        ...tolerances,
        decimal: { ...tolerances.decimal, [key]: val },
      });
    }
  };

  const applyZoneGrid = (colsText: string, rowsText: string) => {
    const cols = colsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const rows = rowsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (cols.length > 0 && rows.length > 0) {
      onChangeZoneGrid({ ...zoneGrid, cols, rows });
    }
  };

  const updateMarginPct = (side: keyof ZoneGridConfig['margins'], pctStr: string) => {
    const val = parseFloat(pctStr);
    if (!Number.isNaN(val) && val >= 0 && val <= 25) {
      onChangeZoneGrid({
        ...zoneGrid,
        margins: { ...zoneGrid.margins, [side]: +(val / 100).toFixed(4) },
      });
    }
  };

  const isoPreviewSizes = [2, 15, 60, 250, 800];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Title-Block Tolerances, ISO 2768, Zone Grid, and Balloon Styling"
        className="w-full max-w-xl rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Title-Block Tolerances, Zone Grid &amp; Balloon Styling
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6 max-h-[78vh] overflow-y-auto text-xs">
          {/* 1. Tolerance Standard & Units */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Tolerance Standard &amp; Print Units
              </h3>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Active: {tolerances.units.toUpperCase()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* ASME Decimal vs ISO 2768 */}
              <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => onChangeTolerances({ ...tolerances, mode: 'asme-decimal' })}
                  className={`h-7 px-3 text-xs font-medium rounded-[4px] transition-colors cursor-pointer ${
                    tolerances.mode === 'asme-decimal'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  ASME Decimal
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTolerances({ ...tolerances, mode: 'iso-2768' })}
                  className={`h-7 px-3 text-xs font-medium rounded-[4px] transition-colors cursor-pointer ${
                    tolerances.mode === 'iso-2768'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  ISO 2768-1 / 2
                </button>
              </div>

              {/* Unit Preference */}
              <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {(
                  [
                    ['auto', 'Follow Print'],
                    ['in', 'in'],
                    ['mm', 'mm'],
                  ] as Array<[PrintUnitMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSetUnitPreference(mode)}
                    className={`h-7 px-2.5 text-xs font-medium rounded-[4px] transition-colors cursor-pointer ${
                      tolerances.unitPreference === mode
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tolerances.detectionNote}
            </p>

            {tolerances.mode === 'asme-decimal' ? (
              <>
                <div className="grid grid-cols-5 gap-2 pt-1">
                  {(
                    [
                      ['x1', '.X (±)'],
                      ['x2', '.XX (±)'],
                      ['x3', '.XXX (±)'],
                      ['x4', '.XXXX (±)'],
                    ] as Array<[keyof ToleranceDefaults['decimal'], string]>
                  ).map(([key, label]) => (
                    <label key={key} className="space-y-1">
                      <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {label}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={tolerances.decimal[key]}
                        onChange={(e) => updateDecimal(key, e.target.value)}
                        className="w-full h-7 px-2 font-mono tabular-nums rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                      />
                    </label>
                  ))}

                  <label className="space-y-1">
                    <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Angle (±°)
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={tolerances.angleDeg}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!Number.isNaN(val) && val >= 0) {
                          onChangeTolerances({ ...tolerances, angleDeg: val });
                        }
                      }}
                      className="w-full h-7 px-2 font-mono tabular-nums rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onChangeTolerances({
                      ...tolerances,
                      decimal:
                        tolerances.units === 'mm'
                          ? { ...MM_DECIMAL_DEFAULTS }
                          : { ...INCH_DECIMAL_DEFAULTS },
                      angleDeg: 0.5,
                    })
                  }
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Reset to standard {tolerances.units === 'mm' ? 'Metric (mm)' : 'ASME Inch'} defaults
                </button>
              </>
            ) : (
              /* ISO 2768-1 & ISO 2768-2 Controls */
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      ISO 2768-1 Linear Class
                    </span>
                    <select
                      value={tolerances.isoLinearClass}
                      onChange={(e) =>
                        onChangeTolerances({
                          ...tolerances,
                          isoLinearClass: e.target.value as Iso2768LinearClass,
                        })
                      }
                      className="w-full h-7 px-2 font-mono rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="f">f — Fine</option>
                      <option value="m">m — Medium (Standard)</option>
                      <option value="c">c — Coarse</option>
                      <option value="v">v — Very Coarse</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      ISO 2768-2 Geometrical Class
                    </span>
                    <select
                      value={tolerances.isoGeoClass}
                      onChange={(e) =>
                        onChangeTolerances({
                          ...tolerances,
                          isoGeoClass: e.target.value as Iso2768GeoClass,
                        })
                      }
                      className="w-full h-7 px-2 font-mono rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="H">H — Fine Geometrical</option>
                      <option value="K">K — Medium Geometrical</option>
                      <option value="L">L — Coarse Geometrical</option>
                    </select>
                  </label>
                </div>

                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 space-y-1">
                  <div>
                    ISO 2768-{tolerances.isoLinearClass}
                    {tolerances.isoGeoClass} sample linear tolerances (mm):
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-800 dark:text-slate-100">
                    {isoPreviewSizes.map((sz) => {
                      const t = lookupIso2768Linear(sz, tolerances.isoLinearClass);
                      return (
                        <span key={sz}>
                          {sz}mm: {t !== null ? `±${t}` : '—'}
                        </span>
                      );
                    })}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Flatness (100mm): {lookupIso2768Geometric('flatness', 100, tolerances.isoGeoClass)} mm ·
                    Perp (100mm): {lookupIso2768Geometric('perpendicularity', 100, tolerances.isoGeoClass)} mm ·
                    Runout: {lookupIso2768Geometric('runout', 100, tolerances.isoGeoClass)} mm
                  </div>
                </div>
              </div>
            )}
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* 2. Balloon Shape, Opacity, Font Scale & Leaders */}
          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Balloon Shape, Leader &amp; PDF Styling
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Shape</span>
                <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  {(['circle', 'hexagon', 'square', 'flag'] as const).map((shape) => (
                    <button
                      key={shape}
                      type="button"
                      onClick={() => onChangeBalloonStyle({ ...balloonStyle, shape })}
                      className={`h-6 px-2 text-[11px] capitalize rounded-[4px] cursor-pointer ${
                        balloonStyle.shape === shape
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-medium'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {shape}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Leader Style
                </span>
                <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  {(['line', 'arrow', 'none'] as const).map((leaderStyle) => (
                    <button
                      key={leaderStyle}
                      type="button"
                      onClick={() => onChangeBalloonStyle({ ...balloonStyle, leaderStyle })}
                      className={`h-6 px-2.5 text-[11px] capitalize rounded-[4px] cursor-pointer ${
                        balloonStyle.leaderStyle === leaderStyle
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-medium'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {leaderStyle}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Custom & Built-in Balloon Style Presets */}
            <div className="space-y-2 p-3 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Style Presets
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={presetFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        const imported = parseStylePresetsJson(await f.text());
                        onImportStylePresets(imported);
                      } catch (err) {
                        onNotify(
                          err instanceof Error ? err.message : 'Failed to import presets JSON.',
                          'error'
                        );
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => presetFileRef.current?.click()}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    title="Import shared presets JSON"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Import</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const json = serializeStylePresetsJson(stylePresets);
                      const blob = new Blob([json], { type: 'application/json' });
                      triggerFileDownload(blob, 'printballoon_style_presets.json');
                      onNotify('Exported custom style presets JSON.', 'success');
                    }}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    title="Export custom presets as JSON"
                  >
                    <Download className="w-3 h-3" />
                    <span>Export</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {stylePresets.map((preset) => (
                  <div
                    key={preset.id}
                    className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-blue-500 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onChangeBalloonStyle({ ...preset.style })}
                      className="inline-flex items-center gap-1.5 h-7 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                      title={`Apply "${preset.name}" preset`}
                    >
                      <PresetShapeBadge style={preset.style} />
                      <span>{preset.name}</span>
                    </button>
                    {!preset.builtIn && (
                      <button
                        type="button"
                        onClick={() => onDeleteStylePreset(preset.id)}
                        className="inline-flex items-center justify-center w-6 h-7 text-slate-400 hover:text-red-600 border-l border-slate-200 dark:border-slate-700 cursor-pointer"
                        title={`Delete "${preset.name}"`}
                        aria-label={`Delete preset ${preset.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && presetNameInput.trim()) {
                      onSaveStylePreset(presetNameInput);
                      setPresetNameInput('');
                    }
                  }}
                  placeholder="Save current style as preset (e.g. Boeing FAIR Red)…"
                  className="flex-1 h-7 px-2 text-xs rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                />
                <button
                  type="button"
                  disabled={!presetNameInput.trim()}
                  onClick={() => {
                    onSaveStylePreset(presetNameInput);
                    setPresetNameInput('');
                  }}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save Preset</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Ring</span>
                <input
                  type="color"
                  value={balloonStyle.strokeColor}
                  onChange={(e) =>
                    onChangeBalloonStyle({ ...balloonStyle, strokeColor: e.target.value })
                  }
                  className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Fill</span>
                <input
                  type="color"
                  value={balloonStyle.fillColor}
                  onChange={(e) =>
                    onChangeBalloonStyle({ ...balloonStyle, fillColor: e.target.value })
                  }
                  className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Text</span>
                <input
                  type="color"
                  value={balloonStyle.textColor}
                  onChange={(e) =>
                    onChangeBalloonStyle({ ...balloonStyle, textColor: e.target.value })
                  }
                  className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3 items-center">
              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Radius</span>
                  <span className="font-mono tabular-nums">{balloonStyle.radiusPx} pt</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={22}
                  step={1}
                  value={balloonStyle.radiusPx}
                  onChange={(e) =>
                    onChangeBalloonStyle({ ...balloonStyle, radiusPx: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Font Size</span>
                  <span className="font-mono tabular-nums">
                    {Math.round((balloonStyle.fontScale ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.3}
                  step={0.05}
                  value={balloonStyle.fontScale ?? 1}
                  onChange={(e) =>
                    onChangeBalloonStyle({ ...balloonStyle, fontScale: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Fill Opacity</span>
                  <span className="font-mono tabular-nums">
                    {Math.round(balloonStyle.fillOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={balloonStyle.fillOpacity}
                  onChange={(e) =>
                    onChangeBalloonStyle({ ...balloonStyle, fillOpacity: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={balloonStyle.showCaptureBoxes}
                onChange={(e) =>
                  onChangeBalloonStyle({ ...balloonStyle, showCaptureBoxes: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Show capture boxes on canvas &amp; exported vector PDF</span>
            </label>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* 3. Drawing Zone Grid + Margins */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Drawing Border Zone Grid
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const c = ['8', '7', '6', '5', '4', '3', '2', '1'];
                    const r = ['D', 'C', 'B', 'A'];
                    setColsInput(c.join(', '));
                    setRowsInput(r.join(', '));
                    onChangeZoneGrid({ ...zoneGrid, cols: c, rows: r });
                  }}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  ASME (8→1 / D→A)
                </button>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <button
                  type="button"
                  onClick={() => {
                    const c = ['1', '2', '3', '4', '5', '6', '7', '8'];
                    const r = ['A', 'B', 'C', 'D'];
                    setColsInput(c.join(', '));
                    setRowsInput(r.join(', '));
                    onChangeZoneGrid({ ...zoneGrid, cols: c, rows: r });
                  }}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  ISO (1→8 / A→D)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Columns (left → right)
                </span>
                <input
                  type="text"
                  value={colsInput}
                  onChange={(e) => {
                    setColsInput(e.target.value);
                    applyZoneGrid(e.target.value, rowsInput);
                  }}
                  className="w-full h-7 px-2 font-mono rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Rows (top → bottom)
                </span>
                <input
                  type="text"
                  value={rowsInput}
                  onChange={(e) => {
                    setRowsInput(e.target.value);
                    applyZoneGrid(colsInput, e.target.value);
                  }}
                  className="w-full h-7 px-2 font-mono rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                />
              </label>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                <label key={side} className="space-y-1">
                  <span className="block text-[11px] capitalize text-slate-500 dark:text-slate-400">
                    {side} Margin %
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    step={0.5}
                    value={+(zoneGrid.margins[side] * 100).toFixed(1)}
                    onChange={(e) => updateMarginPct(side, e.target.value)}
                    className="w-full h-7 px-2 font-mono tabular-nums rounded bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                  />
                </label>
              ))}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* 4. Local Auto-Ballooning Detector Engine */}
          <section className="space-y-2.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Local Auto-Ballooning Engine
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  [
                    'auto',
                    'Auto (Recommended)',
                    'Vector PDF first; falls back to Sauvola scan detector on rasters.',
                  ],
                  [
                    'vector-only',
                    'Vector PDF Only',
                    'Fastest; reads CAD vector text runs and clusters stacked tolerances.',
                  ],
                  [
                    'scan-enhanced',
                    'Sauvola + Line Strip',
                    'Adaptive thresholding + CAD line removal for scans & stroked fonts.',
                  ],
                ] as Array<[AutoDetectMode, string, string]>
              ).map(([mode, title, desc]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeAutoDetectMode(mode)}
                  className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                    autoDetectMode === mode
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-slate-900 dark:text-slate-100'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="font-medium text-xs">{title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {desc}
                  </div>
                </button>
              ))}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* 5. Export Branding (Company Logo, Header Stamp & Custom Watermark) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Stamp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  PDF Report Branding &amp; Custom Watermark
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                100% local · Saved in browser &amp; project JSON
              </span>
            </div>

            <input
              ref={logoFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleLogoFileUpload(f);
                e.target.value = '';
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Company Logo */}
              <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                    Company Logo (FAIR PDF Report)
                  </span>
                  {exportBranding.companyLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeExportBranding({ ...exportBranding, companyLogoDataUrl: '' })
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>

                {exportBranding.companyLogoDataUrl ? (
                  <div className="flex items-center gap-3">
                    <div className="h-11 px-2 flex items-center justify-center rounded bg-white border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <img
                        src={exportBranding.companyLogoDataUrl}
                        alt="Company logo preview"
                        className="max-h-9 max-w-[140px] object-contain"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => logoFileRef.current?.click()}
                      className="h-7 px-2.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Replace…
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => logoFileRef.current?.click()}
                    className="w-full h-11 flex items-center justify-center gap-2 rounded border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>Upload PNG / JPG Logo…</span>
                  </button>
                )}
              </div>

              {/* Header Stamp Note */}
              <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                <label className="block space-y-1">
                  <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                    Custom Report Header Stamp
                  </span>
                  <input
                    type="text"
                    maxLength={160}
                    value={exportBranding.headerNote}
                    onChange={(e) =>
                      onChangeExportBranding({ ...exportBranding, headerNote: e.target.value })
                    }
                    placeholder="e.g. AS9100D CERTIFIED • CAGE 1A2B3"
                    className="w-full h-8 px-2.5 text-xs rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                  />
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Printed beneath the title bar on the Printable FAIR &amp; Shop PDF Report.
                </p>
              </div>
            </div>

            {/* Watermark Controls */}
            <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exportBranding.watermarkEnabled}
                    onChange={(e) =>
                      onChangeExportBranding({
                        ...exportBranding,
                        watermarkEnabled: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Stamp Diagonal Watermark on Exported PDFs</span>
                </label>
                {exportBranding.watermarkEnabled && exportBranding.watermarkText.trim() && (
                  <span
                    className="px-2 py-0.5 rounded font-mono text-[10px] font-bold tracking-wider border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    style={{
                      color: exportBranding.watermarkColor,
                      opacity: Math.max(0.45, exportBranding.watermarkOpacity * 2.4),
                    }}
                  >
                    {exportBranding.watermarkText}
                  </span>
                )}
              </div>

              {exportBranding.watermarkEnabled && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      'CONTROLLED COPY',
                      'PRELIMINARY',
                      'FOR REFERENCE ONLY',
                      'ITAR / PROPRIETARY',
                      'APPROVED FAIR',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          onChangeExportBranding({ ...exportBranding, watermarkText: preset })
                        }
                        className={`h-6 px-2 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                          exportBranding.watermarkText === preset
                            ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <label className="sm:col-span-6 space-y-1">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Watermark Text
                      </span>
                      <input
                        type="text"
                        maxLength={80}
                        value={exportBranding.watermarkText}
                        onChange={(e) =>
                          onChangeExportBranding({
                            ...exportBranding,
                            watermarkText: e.target.value,
                          })
                        }
                        placeholder="Enter custom watermark text…"
                        className="w-full h-7 px-2 font-mono text-xs rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
                      />
                    </label>

                    <label className="sm:col-span-2 space-y-1">
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Color
                      </span>
                      <input
                        type="color"
                        value={exportBranding.watermarkColor}
                        onChange={(e) =>
                          onChangeExportBranding({
                            ...exportBranding,
                            watermarkColor: e.target.value,
                          })
                        }
                        className="w-full h-7 p-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                      />
                    </label>

                    <label className="sm:col-span-4 space-y-1">
                      <span className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Opacity</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(exportBranding.watermarkOpacity * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={5}
                        max={35}
                        step={1}
                        value={Math.round(exportBranding.watermarkOpacity * 100)}
                        onChange={(e) =>
                          onChangeExportBranding({
                            ...exportBranding,
                            watermarkOpacity: Number(e.target.value) / 100,
                          })
                        }
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportBranding.watermarkApplyToBalloonedPdf}
                        onChange={(e) =>
                          onChangeExportBranding({
                            ...exportBranding,
                            watermarkApplyToBalloonedPdf: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                      <span>Apply to Ballooned Drawing PDFs</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exportBranding.watermarkApplyToFairReport}
                        onChange={(e) =>
                          onChangeExportBranding({
                            ...exportBranding,
                            watermarkApplyToFairReport: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                      <span>Apply to Printable FAIR PDF Report</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Local Storage & Offline Persistence */}
          <section className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Local Storage &amp; Offline Persistence
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                100% Local · Zero Cloud
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onSwitchToBrowserCache}
                className={`flex items-start gap-2.5 p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                  storageMode === 'browser'
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <HardDrive className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Browser Cache (IndexedDB)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Universal offline default stored in this browser
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={onChooseLocalFolder}
                disabled={!directoryPickerSupported}
                className={`flex items-start gap-2.5 p-2.5 rounded-md border text-left transition-colors ${
                  !directoryPickerSupported
                    ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800'
                    : storageMode === 'folder'
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 cursor-pointer'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer'
                }`}
              >
                <FolderOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Direct Local Folder
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {directoryPickerSupported
                      ? folderName
                        ? `Linked: ${folderName}`
                        : 'Save .printballoon.json & PDFs directly to disk'
                      : 'Requires Chrome or Edge desktop'}
                  </div>
                </div>
              </button>
            </div>

            {storageMode === 'folder' && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs">
                <div className="text-slate-700 dark:text-slate-200">
                  <span className="font-medium">Linked folder:</span>{' '}
                  <span className="font-mono">{folderName ?? 'None'}</span>
                  {folderNeedsReconnect && (
                    <span className="ml-2 text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                      (Cached — Reconnect Folder to resume disk writes)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    hidden={!folderNeedsReconnect}
                    onClick={onReconnectFolder}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
                  >
                    <Unlock className="w-3 h-3" />
                    <span>Reconnect Folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={onReloadFromFolder}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reload from Folder</span>
                  </button>
                </div>
              </div>
            )}

            {/* Browser Cache Storage Bar */}
            {(() => {
              const quota = storageEstimate.quota;
              const usage = storageEstimate.usage;
              const pct = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
              const barWidth = usage > 0 ? Math.max(2, pct) : 0;
              const barColor =
                pct > 80
                  ? 'bg-red-500'
                  : pct > 50
                    ? 'bg-amber-500'
                    : 'bg-blue-600 dark:bg-blue-500';
              return (
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {storageMode === 'folder'
                        ? 'Local Mirror Cache'
                        : storageEstimate.supported
                          ? `${formatBytes(usage)} used`
                          : 'Local IndexedDB'}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Current: {formatBytes(currentProjectBytes)}
                      {storageEstimate.supported && quota > 0
                        ? ` · ${pct.toFixed(1)}% of ${formatBytes(quota)}`
                        : ''}
                    </span>
                  </div>
                  {storageEstimate.supported && (
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Lock Offline Storage + Clear Browser Cache */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  id="lockStorageBtn"
                  type="button"
                  hidden={persistenceStatus === 'unavailable'}
                  disabled={persistenceStatus === 'persisted'}
                  onClick={onRequestPersistentStorage}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-70 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    {persistenceStatus === 'persisted'
                      ? 'Storage Locked'
                      : 'Lock Offline Storage'}
                  </span>
                </button>
                <span id="persistStatus" className="text-[11px] text-slate-500 dark:text-slate-400">
                  {persistenceStatus === 'persisted'
                    ? 'Persistent (Locked)'
                    : persistenceStatus === 'best-effort'
                      ? 'Best-Effort (Browser-managed)'
                      : 'Persistence API unavailable'}
                </span>
              </div>

              <button
                type="button"
                onClick={onClearBrowserCache}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/60 cursor-pointer"
                title="Clears IndexedDB browser cache only. Never deletes files inside a linked Direct Local Folder."
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Browser Cache</span>
              </button>
            </div>
          </section>
        </div>

        <div className="flex justify-end px-5 py-3 bg-slate-50 dark:bg-[#0B0F17] border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 text-xs font-medium rounded-md text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
