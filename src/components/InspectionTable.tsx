import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hash, Search, Trash2 } from 'lucide-react';
import {
  GDT_SYMBOLS,
  type BalloonItem,
  type CharDesignator,
  type DrawingUnit,
  type FairHeader,
  type FeatureType,
  type TableMode,
} from '../types';

interface InspectionTableProps {
  tableMode: TableMode;
  onChangeTableMode: (mode: TableMode) => void;
  fairHeader: FairHeader;
  onChangeFairHeader: (header: FairHeader) => void;
  balloons: BalloonItem[];
  selectedId: string | null;
  onSelectBalloon: (id: string) => void;
  onUpdateField: <K extends keyof BalloonItem>(
    id: string,
    field: K,
    value: BalloonItem[K]
  ) => void;
  onDeleteBalloon: (id: string) => void;
  onRenumber: () => void;
}

const DESIGNATOR_OPTIONS: CharDesignator[] = [
  '',
  'Critical',
  'Major',
  'Key',
  'Safety',
  'Minor',
];

const FEATURE_TYPE_OPTIONS: FeatureType[] = [
  'Linear',
  'Diameter',
  'Radius',
  'Angle',
  'Thread',
  'GD&T',
  'Surface',
  'Note',
];

const UNIT_OPTIONS: DrawingUnit[] = ['in', 'mm', 'deg', ''];

interface ActiveInputMeta {
  balloonId: string;
  field: 'requirement' | 'comments' | 'results' | 'tooling';
  el: HTMLInputElement;
}

export const InspectionTable: React.FC<InspectionTableProps> = ({
  tableMode,
  onChangeTableMode,
  fairHeader,
  onChangeFairHeader,
  balloons,
  selectedId,
  onSelectBalloon,
  onUpdateField,
  onDeleteBalloon,
  onRenumber,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const activeInputRef = useRef<ActiveInputMeta | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  // Smoothly scroll newly selected row into view
  useEffect(() => {
    if (!selectedId) return;
    const row = rowRefs.current.get(selectedId);
    if (row) {
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedId]);

  const filteredBalloons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return balloons;
    return balloons.filter(
      (b) =>
        b.charNo.toLowerCase().includes(q) ||
        b.refLocation.toLowerCase().includes(q) ||
        b.requirement.toLowerCase().includes(q) ||
        b.tooling.toLowerCase().includes(q) ||
        b.comments.toLowerCase().includes(q) ||
        b.nominal.toLowerCase().includes(q)
    );
  }, [balloons, searchQuery]);

  const handleInsertSymbol = (symbol: string) => {
    const active = activeInputRef.current;
    if (active && document.contains(active.el)) {
      const target = balloons.find((b) => b.id === active.balloonId);
      if (target) {
        const currentVal = target[active.field] ?? '';
        const start = active.el.selectionStart ?? currentVal.length;
        const end = active.el.selectionEnd ?? currentVal.length;
        const nextVal = currentVal.slice(0, start) + symbol + currentVal.slice(end);
        onUpdateField(active.balloonId, active.field, nextVal);
        requestAnimationFrame(() => {
          active.el.focus();
          const caret = start + symbol.length;
          active.el.setSelectionRange(caret, caret);
        });
        return;
      }
    }

    // Fallback: append to currently selected balloon's requirement field
    const fallbackId = selectedId ?? balloons[balloons.length - 1]?.id;
    if (!fallbackId) return;
    const target = balloons.find((b) => b.id === fallbackId);
    if (!target) return;
    onUpdateField(fallbackId, 'requirement', `${target.requirement}${symbol}`);
  };

  const cellInputCls =
    'w-full h-7 px-1.5 text-xs bg-transparent text-slate-900 dark:text-slate-100 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none transition-colors';

  const monoCellInputCls = `${cellInputCls} font-mono tabular-nums`;

  return (
    <section className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0F1522] text-slate-900 dark:text-slate-100">
      {/* Top Sub-bar: Mode Toggle + Count + Search + Renumber */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div
            className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            role="tablist"
            aria-label="Inspection table view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tableMode === 'as9102'}
              onClick={() => onChangeTableMode('as9102')}
              className={`h-6 px-2.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap cursor-pointer ${
                tableMode === 'as9102'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              AS9102 Form 3
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tableMode === 'shop'}
              onClick={() => onChangeTableMode('shop')}
              className={`h-6 px-2.5 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap cursor-pointer ${
                tableMode === 'shop'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Shop Sheet
            </button>
          </div>

          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {balloons.length} {balloons.length === 1 ? 'characteristic' : 'characteristics'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter #, zone, callout…"
              aria-label="Filter characteristics"
              className="h-7 w-44 pl-7 pr-2 text-xs rounded-md bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
            />
          </div>

          <button
            type="button"
            disabled={balloons.length === 0}
            onClick={onRenumber}
            className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            title="Auto-renumber all characteristics sequentially (1..N)"
          >
            <Hash className="w-3.5 h-3.5" />
            <span>Renumber 1..N</span>
          </button>
        </div>
      </div>

      {/* AS9102 Rev C Header Block (Fields 1–4) */}
      <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2 px-3 py-1.5 bg-white dark:bg-[#0F1522] border-b border-slate-200 dark:border-slate-800">
        <label className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            1. Part No.
          </span>
          <input
            type="text"
            value={fairHeader.partNumber}
            onChange={(e) =>
              onChangeFairHeader({ ...fairHeader, partNumber: e.target.value })
            }
            placeholder="e.g. 12345-01"
            className="h-6 flex-1 min-w-0 px-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-blue-600"
          />
        </label>

        <label className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            2. Part Name
          </span>
          <input
            type="text"
            value={fairHeader.partName}
            onChange={(e) =>
              onChangeFairHeader({ ...fairHeader, partName: e.target.value })
            }
            placeholder="Component name"
            className="h-6 flex-1 min-w-0 px-1.5 text-xs bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-blue-600"
          />
        </label>

        <label className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            3. Serial No.
          </span>
          <input
            type="text"
            value={fairHeader.serialNumber}
            onChange={(e) =>
              onChangeFairHeader({ ...fairHeader, serialNumber: e.target.value })
            }
            placeholder="SN / Lot"
            className="h-6 flex-1 min-w-0 px-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-blue-600"
          />
        </label>

        <label className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            4. FAIR ID
          </span>
          <input
            type="text"
            value={fairHeader.fairIdentifier}
            onChange={(e) =>
              onChangeFairHeader({ ...fairHeader, fairIdentifier: e.target.value })
            }
            placeholder="FAIR-001"
            className="h-6 flex-1 min-w-0 px-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-blue-600"
          />
        </label>
      </div>

      {/* One-Click GD&T Symbol Insert Bar */}
      <div className="shrink-0 flex items-center gap-1 px-3 py-1 bg-slate-50/70 dark:bg-[#111827]/70 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1.5 whitespace-nowrap shrink-0">
          GD&amp;T
        </span>
        {GDT_SYMBOLS.map((item) => (
          <button
            key={item.symbol}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInsertSymbol(item.symbol)}
            title={`Insert ${item.label} (${item.symbol})`}
            className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 text-xs font-mono rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shrink-0 cursor-pointer"
          >
            {item.symbol}
          </button>
        ))}
      </div>

      {/* Scrollable Data Grid */}
      <div className="flex-1 min-h-0 overflow-auto">
        {balloons.length === 0 ? (
          <div className="h-full min-h-[120px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              No characteristics captured yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md">
              Use <span className="font-medium text-slate-700 dark:text-slate-200">Box Capture</span>{' '}
              to drag around any dimension callout on the print, or switch to{' '}
              <span className="font-medium text-slate-700 dark:text-slate-200">Balloon</span> to
              click-place numbered characteristics manually.
            </p>
          </div>
        ) : tableMode === 'as9102' ? (
          /* AS9102 Rev C Form 3 Table (Fields 5–12) */
          <table className="w-full border-collapse text-left min-w-[920px]">
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <tr className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-2 px-2 w-16 text-center border-r border-slate-200/80 dark:border-slate-800">
                  5. Char
                </th>
                <th className="py-2 px-2 w-36 border-r border-slate-200/80 dark:border-slate-800">
                  6. Ref. Location
                </th>
                <th className="py-2 px-2 w-28 border-r border-slate-200/80 dark:border-slate-800">
                  7. Designator
                </th>
                <th className="py-2 px-2 min-w-[220px] border-r border-slate-200/80 dark:border-slate-800">
                  8. Requirement
                </th>
                <th className="py-2 px-2 w-32 border-r border-slate-200/80 dark:border-slate-800">
                  9. Results
                </th>
                <th className="py-2 px-2 w-40 border-r border-slate-200/80 dark:border-slate-800">
                  10. Tooling / Gauge
                </th>
                <th className="py-2 px-2 w-28 border-r border-slate-200/80 dark:border-slate-800">
                  11. NCR #
                </th>
                <th className="py-2 px-2 min-w-[160px] border-r border-slate-200/80 dark:border-slate-800">
                  12. Comments
                </th>
                <th className="py-2 px-1.5 w-9 text-center" aria-label="Actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {filteredBalloons.map((b) => {
                const isSelected = b.id === selectedId;
                return (
                  <tr
                    key={b.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(b.id, el);
                      else rowRefs.current.delete(b.id);
                    }}
                    onClick={() => onSelectBalloon(b.id)}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="p-1 text-center border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.charNo}
                        onChange={(e) => onUpdateField(b.id, 'charNo', e.target.value)}
                        aria-label="Characteristic Number"
                        className="w-12 h-7 text-center text-xs font-mono font-semibold tabular-nums text-red-600 dark:text-red-400 bg-transparent rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.refLocation}
                        onChange={(e) => onUpdateField(b.id, 'refLocation', e.target.value)}
                        aria-label="Reference Location"
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <select
                        value={b.designator}
                        onChange={(e) =>
                          onUpdateField(b.id, 'designator', e.target.value as CharDesignator)
                        }
                        aria-label="Characteristic Designator"
                        className={`${cellInputCls} cursor-pointer`}
                      >
                        {DESIGNATOR_OPTIONS.map((opt) => (
                          <option
                            key={opt || 'none'}
                            value={opt}
                            className="bg-white dark:bg-slate-900"
                          >
                            {opt || '—'}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.requirement}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'requirement',
                            el: e.currentTarget,
                          };
                        }}
                        onChange={(e) => onUpdateField(b.id, 'requirement', e.target.value)}
                        placeholder="Enter requirement / callout"
                        aria-label="Requirement"
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.results}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'results',
                            el: e.currentTarget,
                          };
                        }}
                        onChange={(e) => onUpdateField(b.id, 'results', e.target.value)}
                        placeholder="Measured / OK"
                        aria-label="Results"
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.tooling}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'tooling',
                            el: e.currentTarget,
                          };
                        }}
                        onChange={(e) => onUpdateField(b.id, 'tooling', e.target.value)}
                        placeholder="CMM / Micrometer"
                        aria-label="Designed or Qualified Tooling"
                        className={cellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.ncrNumber}
                        onChange={(e) => onUpdateField(b.id, 'ncrNumber', e.target.value)}
                        aria-label="Nonconformance Number"
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.comments}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'comments',
                            el: e.currentTarget,
                          };
                        }}
                        onChange={(e) => onUpdateField(b.id, 'comments', e.target.value)}
                        aria-label="Comments"
                        className={cellInputCls}
                      />
                    </td>
                    <td className="p-1 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBalloon(b.id);
                        }}
                        className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                        title={`Delete balloon #${b.charNo}`}
                        aria-label={`Delete balloon ${b.charNo}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          /* Shop Floor Inspection Sheet Table */
          <table className="w-full border-collapse text-left min-w-[1040px]">
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <tr className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-2 px-2 w-14 text-center border-r border-slate-200/80 dark:border-slate-800">
                  #
                </th>
                <th className="py-2 px-2 w-32 border-r border-slate-200/80 dark:border-slate-800">
                  Zone
                </th>
                <th className="py-2 px-2 w-14 text-center border-r border-slate-200/80 dark:border-slate-800">
                  Qty
                </th>
                <th className="py-2 px-2 w-24 border-r border-slate-200/80 dark:border-slate-800">
                  Type
                </th>
                <th className="py-2 px-2 min-w-[180px] border-r border-slate-200/80 dark:border-slate-800">
                  Requirement
                </th>
                <th className="py-2 px-2 w-24 text-right border-r border-slate-200/80 dark:border-slate-800">
                  Nominal
                </th>
                <th className="py-2 px-2 w-20 text-right border-r border-slate-200/80 dark:border-slate-800">
                  +Tol
                </th>
                <th className="py-2 px-2 w-20 text-right border-r border-slate-200/80 dark:border-slate-800">
                  -Tol
                </th>
                <th className="py-2 px-2 w-24 text-right border-r border-slate-200/80 dark:border-slate-800">
                  Min
                </th>
                <th className="py-2 px-2 w-24 text-right border-r border-slate-200/80 dark:border-slate-800">
                  Max
                </th>
                <th className="py-2 px-2 w-16 text-center border-r border-slate-200/80 dark:border-slate-800">
                  Units
                </th>
                <th className="py-2 px-2 w-36 border-r border-slate-200/80 dark:border-slate-800">
                  Tooling
                </th>
                <th className="py-2 px-1.5 w-9 text-center" aria-label="Actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {filteredBalloons.map((b) => {
                const isSelected = b.id === selectedId;
                return (
                  <tr
                    key={b.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(b.id, el);
                      else rowRefs.current.delete(b.id);
                    }}
                    onClick={() => onSelectBalloon(b.id)}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="p-1 text-center border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.charNo}
                        onChange={(e) => onUpdateField(b.id, 'charNo', e.target.value)}
                        aria-label="Balloon Number"
                        className="w-11 h-7 text-center text-xs font-mono font-semibold tabular-nums text-red-600 dark:text-red-400 bg-transparent rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.refLocation}
                        onChange={(e) => onUpdateField(b.id, 'refLocation', e.target.value)}
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.qty}
                        onChange={(e) => onUpdateField(b.id, 'qty', e.target.value)}
                        className={`${monoCellInputCls} text-center`}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <select
                        value={b.featureType}
                        onChange={(e) =>
                          onUpdateField(b.id, 'featureType', e.target.value as FeatureType)
                        }
                        className={`${cellInputCls} cursor-pointer`}
                      >
                        {FEATURE_TYPE_OPTIONS.map((ft) => (
                          <option
                            key={ft}
                            value={ft}
                            className="bg-white dark:bg-slate-900"
                          >
                            {ft}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.requirement}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'requirement',
                            el: e.currentTarget,
                          };
                        }}
                        onChange={(e) => onUpdateField(b.id, 'requirement', e.target.value)}
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.nominal}
                        onChange={(e) => onUpdateField(b.id, 'nominal', e.target.value)}
                        placeholder="0.000"
                        aria-label="Nominal"
                        className={`${monoCellInputCls} text-right font-medium`}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.tolPlus}
                        onChange={(e) => onUpdateField(b.id, 'tolPlus', e.target.value)}
                        placeholder="+0.005"
                        aria-label="Plus Tolerance"
                        className={`${monoCellInputCls} text-right text-emerald-700 dark:text-emerald-400`}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.tolMinus}
                        onChange={(e) => onUpdateField(b.id, 'tolMinus', e.target.value)}
                        placeholder="-0.005"
                        aria-label="Minus Tolerance"
                        className={`${monoCellInputCls} text-right text-amber-700 dark:text-amber-400`}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.min}
                        onChange={(e) => onUpdateField(b.id, 'min', e.target.value)}
                        aria-label="Minimum Limit"
                        className={`${monoCellInputCls} text-right`}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.max}
                        onChange={(e) => onUpdateField(b.id, 'max', e.target.value)}
                        aria-label="Maximum Limit"
                        className={`${monoCellInputCls} text-right`}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <select
                        value={b.units}
                        onChange={(e) =>
                          onUpdateField(b.id, 'units', e.target.value as DrawingUnit)
                        }
                        aria-label="Units"
                        className={`${monoCellInputCls} text-center cursor-pointer`}
                      >
                        {UNIT_OPTIONS.map((u) => (
                          <option
                            key={u || 'empty'}
                            value={u}
                            className="bg-white dark:bg-slate-900"
                          >
                            {u || '—'}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.tooling}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'tooling',
                            el: e.currentTarget,
                          };
                        }}
                        onChange={(e) => onUpdateField(b.id, 'tooling', e.target.value)}
                        placeholder="Caliper / Pin"
                        aria-label="Tooling"
                        className={cellInputCls}
                      />
                    </td>
                    <td className="p-1 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBalloon(b.id);
                        }}
                        className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                        title={`Delete balloon #${b.charNo}`}
                        aria-label={`Delete balloon ${b.charNo}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
