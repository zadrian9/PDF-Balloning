import React, { useState } from 'react';
import { X } from 'lucide-react';
import {
  INCH_DECIMAL_DEFAULTS,
  MM_DECIMAL_DEFAULTS,
  type BalloonStyle,
  type PrintUnitMode,
  type ToleranceDefaults,
  type ZoneGridConfig,
} from '../types';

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
        aria-label="Title-Block Tolerances and Styling"
        className="w-full max-w-lg rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Title-Block Tolerances &amp; Drawing Settings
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
          {/* 1. Units & Title-Block Decimal Tolerances */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Print Units &amp; General Tolerances
              </h3>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Active: {tolerances.units.toUpperCase()}
              </span>
            </div>

            <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {(
                [
                  ['auto', 'Follow Print (Auto)'],
                  ['in', 'Inch (in)'],
                  ['mm', 'Metric (mm)'],
                ] as Array<[PrintUnitMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onSetUnitPreference(mode)}
                  className={`h-7 px-3 text-xs font-medium rounded-[4px] transition-colors cursor-pointer ${
                    tolerances.unitPreference === mode
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tolerances.detectionNote}
            </p>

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

            <div className="flex items-center gap-2 pt-0.5">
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
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* 2. Balloon & Export Styling */}
          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Balloon &amp; Vector PDF Style
            </h3>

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
            </div>

            <div className="grid grid-cols-2 gap-4 items-center">
              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Balloon Radius</span>
                  <span className="font-mono tabular-nums">{balloonStyle.radiusPx} pt</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={22}
                  step={1}
                  value={balloonStyle.radiusPx}
                  onChange={(e) =>
                    onChangeBalloonStyle({
                      ...balloonStyle,
                      radiusPx: Number(e.target.value),
                    })
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer pt-3">
                <input
                  type="checkbox"
                  checked={balloonStyle.showCaptureBoxes}
                  onChange={(e) =>
                    onChangeBalloonStyle({
                      ...balloonStyle,
                      showCaptureBoxes: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Show capture boxes on canvas &amp; PDF</span>
              </label>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* 3. Drawing Zone Grid */}
          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Drawing Border Zone Grid
            </h3>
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
