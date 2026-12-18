import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  INCH_DECIMAL_DEFAULTS,
  MM_DECIMAL_DEFAULTS,
  type BalloonStyle,
  type Iso2768GeoClass,
  type Iso2768LinearClass,
  type PrintUnitMode,
  type ToleranceDefaults,
  type ZoneGridConfig,
} from '../types';
import { lookupIso2768Geometric, lookupIso2768Linear } from '../utils/iso2768';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  tolerances: ToleranceDefaults;
  onChangeTolerances: (next: ToleranceDefaults) => void;
  onSetUnitPreference: (pref: PrintUnitMode) => void;
  balloonStyle: BalloonStyle;
  onChangeBalloonStyle: (next: BalloonStyle) => void;
  zoneGrid: ZoneGridConfig;
  onChangeZoneGrid: (next: ZoneGridConfig) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  tolerances,
  onChangeTolerances,
  onSetUnitPreference,
  balloonStyle,
  onChangeBalloonStyle,
  zoneGrid,
  onChangeZoneGrid,
}) => {
  const [colsInput, setColsInput] = useState(zoneGrid.cols.join(', '));
  const [rowsInput, setRowsInput] = useState(zoneGrid.rows.join(', '));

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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onChangeBalloonStyle({
                    ...balloonStyle,
                    strokeColor: '#DC2626',
                    fillColor: '#FFFFFF',
                    textColor: '#DC2626',
                  })
                }
                className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Red Ring (Default)
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeBalloonStyle({
                    ...balloonStyle,
                    strokeColor: '#DC2626',
                    fillColor: '#DC2626',
                    textColor: '#FFFFFF',
                  })
                }
                className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Solid Red
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeBalloonStyle({
                    ...balloonStyle,
                    strokeColor: '#1D4ED8',
                    fillColor: '#FFFFFF',
                    textColor: '#1D4ED8',
                  })
                }
                className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cobalt Ring
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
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
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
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
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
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
