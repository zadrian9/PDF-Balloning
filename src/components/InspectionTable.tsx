import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  FileUp,
  Gauge,
  GitBranchPlus,
  GripVertical,
  Hash,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  SquareCode,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  GDT_SYMBOLS,
  type BalloonDeltaStatus,
  type BalloonItem,
  type BulkBalloonPatch,
  type CharDesignator,
  type DrawingUnit,
  type FairHeader,
  type FeatureType,
  type NumberingConfig,
  type TableMode,
} from '../types';
import { formatFeatureControlFrame } from '../utils/dimensionParser';

export type QualityQuickFilter = 'all' | 'unmeasured' | 'failed' | 'critical' | 'delta';

interface InspectionTableProps {
  tableMode: TableMode;
  onChangeTableMode: (mode: TableMode) => void;
  fairHeader: FairHeader;
  onChangeFairHeader: (header: FairHeader) => void;
  numbering: NumberingConfig;
  onChangeNumbering: (next: NumberingConfig) => void;
  balloons: BalloonItem[];
  selectedIds: string[];
  activeUnits: 'in' | 'mm';
  onSelectBalloon: (id: string, additive?: boolean) => void;
  onSetSelection: (ids: string[]) => void;
  onUpdateField: <K extends keyof BalloonItem>(
    id: string,
    field: K,
    value: BalloonItem[K]
  ) => void;
  onBulkUpdate: (ids: string[], patch: BulkBalloonPatch) => void;
  onUpdateMeasuredValue: (id: string, sampleIdx: number, value: string) => void;
  onReparseRequirement: (id: string) => void;
  onImportCmmCsv: (file: File) => void;
  onDeleteBalloon: (id: string) => void;
  onDeleteBalloons: (ids: string[]) => void;
  onRenumber: () => void;
  onAddSubBalloon: (parentId: string) => void;
  onInsertAfter: (afterId: string) => void;
  onReorderBalloon: (fromId: string, toId: string) => void;
  onConvertRowUnits: (id: string) => void;
  onConvertAllUnits: (target: 'in' | 'mm') => void;
  shopSampleCount: number;
  onOpenFairForms: (tab: 'form1' | 'form2' | 'template') => void;
  onOpenReadinessCheck: () => void;
}

export function evaluateSampleStatus(
  b: BalloonItem,
  sampleCount: number
): { status: 'PASS' | 'FAIL' | ''; outOfTol: boolean[] } {
  const hasMin = b.min.trim() !== '' && Number.isFinite(Number(b.min));
  const hasMax = b.max.trim() !== '' && Number.isFinite(Number(b.max));
  const minNum = hasMin ? Number(b.min) : -Infinity;
  const maxNum = hasMax ? Number(b.max) : Infinity;

  const outOfTol: boolean[] = [];
  let measuredCount = 0;
  let anyFail = false;

  for (let s = 0; s < sampleCount; s++) {
    const m0 = b.measuredValues[0];
    const raw =
      s === 0
        ? m0 !== undefined && m0 !== ''
          ? m0
          : (b.results ?? '')
        : (b.measuredValues[s] ?? '');
    const trimmed = raw.trim();
    const numericStr = /^[+-]?\d+,\d+$/.test(trimmed) ? trimmed.replace(',', '.') : trimmed;
    if ((hasMin || hasMax) && numericStr !== '' && Number.isFinite(Number(numericStr))) {
      const val = Number(numericStr);
      measuredCount++;
      const bad = val < minNum || val > maxNum;
      outOfTol.push(bad);
      if (bad) anyFail = true;
    } else {
      outOfTol.push(false);
    }
  }

  if (measuredCount === 0 || (!hasMin && !hasMax)) {
    return { status: '', outOfTol };
  }
  return { status: anyFail ? 'FAIL' : 'PASS', outOfTol };
}

const DESIGNATOR_OPTIONS: CharDesignator[] = [
  '',
  'Critical',
  'Major',
  'Key',
  'Safety',
  'Minor',
];

const DELTA_OPTIONS: BalloonDeltaStatus[] = ['', 'Added', 'Modified', 'Deleted'];

const FEATURE_TYPE_OPTIONS: FeatureType[] = [
  'Linear',
  'Diameter',
  'Radius',
  'Chamfer',
  'Angle',
  'Thread',
  'GD&T',
  'Surface',
  'Note',
];

const UNIT_OPTIONS: DrawingUnit[] = ['in', 'mm', 'deg', ''];

const FCF_SYMBOLS = ['⌖', '⊥', '∥', '⌭', '⏥', '○', '⌓', '↗', '⌰', '⌸', '⌹'];

interface ActiveInputMeta {
  balloonId: string;
  field: 'requirement' | 'comments' | 'results' | 'tooling';
  el: HTMLInputElement;
}

function hasAnyMeasurement(b: BalloonItem): boolean {
  if (b.results.trim() !== '') return true;
  return (b.measuredValues ?? []).some((v) => v.trim() !== '');
}

function isCriticalOrKey(b: BalloonItem): boolean {
  return b.designator === 'Critical' || b.designator === 'Key' || b.designator === 'Safety';
}

export const InspectionTable: React.FC<InspectionTableProps> = ({
  tableMode,
  onChangeTableMode,
  fairHeader,
  onChangeFairHeader,
  numbering,
  onChangeNumbering,
  balloons,
  selectedIds,
  activeUnits,
  onSelectBalloon,
  onSetSelection,
  onUpdateField,
  onBulkUpdate,
  onUpdateMeasuredValue,
  onReparseRequirement,
  onImportCmmCsv,
  onDeleteBalloon,
  onDeleteBalloons,
  onRenumber,
  onAddSubBalloon,
  onInsertAfter,
  onReorderBalloon,
  onConvertRowUnits,
  onConvertAllUnits,
  shopSampleCount,
  onOpenFairForms,
  onOpenReadinessCheck,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QualityQuickFilter>('all');
  const [rapidGageMode, setRapidGageMode] = useState(false);
  const [tablePage, setTablePage] = useState(0);
  const [showAllRows, setShowAllRows] = useState(false);
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  const [dragOverRowId, setDragOverRowId] = useState<string | null>(null);
  const [armedDragRowId, setArmedDragRowId] = useState<string | null>(null);
  const cmmFileInputRef = useRef<HTMLInputElement>(null);

  // Bulk Edit state for multi-selected balloons
  const [bulkDesignator, setBulkDesignator] = useState<'__keep__' | CharDesignator>('__keep__');
  const [bulkTooling, setBulkTooling] = useState('');
  const [bulkDelta, setBulkDelta] = useState<'__keep__' | BalloonDeltaStatus>('__keep__');

  // GD&T Feature Control Frame Builder state
  const [fcfOpen, setFcfOpen] = useState(false);
  const [fcfSymbol, setFcfSymbol] = useState('⌖');
  const [fcfDia, setFcfDia] = useState(true);
  const [fcfTol, setFcfTol] = useState('0.005');
  const [fcfMod, setFcfMod] = useState<'' | 'Ⓜ' | 'Ⓛ'>('Ⓜ');
  const [fcfA, setFcfA] = useState('A');
  const [fcfB, setFcfB] = useState('B');
  const [fcfC, setFcfC] = useState('C');

  const activeInputRef = useRef<ActiveInputMeta | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const measureInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const activeSelectedIds = useMemo(() => {
    const existing = new Set(balloons.map((b) => b.id));
    return selectedIds.filter((id) => existing.has(id));
  }, [balloons, selectedIds]);
  const selectedIdSet = useMemo(() => new Set(activeSelectedIds), [activeSelectedIds]);
  const primarySelectedId = activeSelectedIds[0] ?? null;

  useEffect(() => {
    if (activeSelectedIds.length < 2) {
      setBulkDesignator('__keep__');
      setBulkDelta('__keep__');
      setBulkTooling('');
    }
  }, [activeSelectedIds.length]);

  useEffect(() => {
    if (!primarySelectedId) return;
    const row = rowRefs.current.get(primarySelectedId);
    if (row) {
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [primarySelectedId]);

  const qualitySummary = useMemo(() => {
    let measured = 0;
    let pass = 0;
    let fail = 0;
    let openNcr = 0;
    let critical = 0;
    let delta = 0;

    for (const b of balloons) {
      if (hasAnyMeasurement(b)) measured++;
      const evalRes = evaluateSampleStatus(b, shopSampleCount);
      if (evalRes.status === 'PASS') pass++;
      else if (evalRes.status === 'FAIL') fail++;
      if (b.ncrNumber.trim() !== '') openNcr++;
      if (isCriticalOrKey(b)) critical++;
      if (b.deltaStatus && b.deltaStatus.trim() !== '') delta++;
    }

    const total = balloons.length;
    const pct = total > 0 ? Math.round((measured / total) * 100) : 0;
    const unmeasured = total - measured;
    return { total, measured, unmeasured, pct, pass, fail, openNcr, critical, delta };
  }, [balloons, shopSampleCount]);

  const filteredBalloons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return balloons.filter((b) => {
      if (quickFilter === 'unmeasured' && hasAnyMeasurement(b)) return false;
      if (quickFilter === 'failed' && evaluateSampleStatus(b, shopSampleCount).status !== 'FAIL') {
        return false;
      }
      if (quickFilter === 'critical' && !isCriticalOrKey(b)) return false;
      if (quickFilter === 'delta' && !(b.deltaStatus && b.deltaStatus.trim() !== '')) return false;

      if (!q) return true;
      return (
        b.charNo.toLowerCase().includes(q) ||
        b.refLocation.toLowerCase().includes(q) ||
        b.requirement.toLowerCase().includes(q) ||
        b.tooling.toLowerCase().includes(q) ||
        b.comments.toLowerCase().includes(q) ||
        b.nominal.toLowerCase().includes(q)
      );
    });
  }, [balloons, quickFilter, searchQuery, shopSampleCount]);

  const PAGE_SIZE = 100;
  const isPaginated = !showAllRows && filteredBalloons.length > PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(filteredBalloons.length / PAGE_SIZE));
  const safeTablePage = Math.min(tablePage, totalPages - 1);
  const pageStart = isPaginated ? safeTablePage * PAGE_SIZE : 0;
  const visibleBalloons = useMemo(
    () =>
      isPaginated
        ? filteredBalloons.slice(pageStart, pageStart + PAGE_SIZE)
        : filteredBalloons,
    [filteredBalloons, isPaginated, pageStart]
  );

  useEffect(() => {
    setTablePage(0);
  }, [searchQuery, quickFilter]);

  useEffect(() => {
    if (!primarySelectedId || !isPaginated) return;
    const idx = filteredBalloons.findIndex((b) => b.id === primarySelectedId);
    if (idx >= 0) {
      const targetPage = Math.floor(idx / PAGE_SIZE);
      if (targetPage !== safeTablePage) {
        setTablePage(targetPage);
      }
    }
  }, [filteredBalloons, isPaginated, primarySelectedId, safeTablePage]);

  const insertTextIntoActiveOrSelected = (snippet: string): string | null => {
    const active = activeInputRef.current;
    if (active && document.contains(active.el)) {
      const target = balloons.find((b) => b.id === active.balloonId);
      if (target) {
        const currentVal = target[active.field] ?? '';
        const start = active.el.selectionStart ?? currentVal.length;
        const end = active.el.selectionEnd ?? currentVal.length;
        const nextVal = currentVal.slice(0, start) + snippet + currentVal.slice(end);
        onUpdateField(active.balloonId, active.field, nextVal);
        requestAnimationFrame(() => {
          active.el.focus();
          const caret = start + snippet.length;
          active.el.setSelectionRange(caret, caret);
        });
        return active.balloonId;
      }
    }

    const fallbackId = primarySelectedId ?? balloons[balloons.length - 1]?.id;
    if (!fallbackId) return null;
    const target = balloons.find((b) => b.id === fallbackId);
    if (!target) return null;
    const spacer = target.requirement && !target.requirement.endsWith(' ') && snippet.startsWith('[') ? ' ' : '';
    onUpdateField(fallbackId, 'requirement', `${target.requirement}${spacer}${snippet}`);
    return fallbackId;
  };

  const fcfPreview = formatFeatureControlFrame({
    symbol: fcfSymbol,
    diameterZone: fcfDia,
    tolerance: fcfTol,
    materialModifier: fcfMod,
    datumA: fcfA,
    datumB: fcfB,
    datumC: fcfC,
  });

  const handleInsertFcf = () => {
    const targetId = insertTextIntoActiveOrSelected(fcfPreview);
    if (targetId) {
      onUpdateField(targetId, 'featureType', 'GD&T');
    }
    setFcfOpen(false);
  };

  const focusMeasurementCell = (balloonId: string, sampleIdx: number, centerCanvas: boolean) => {
    if (centerCanvas) {
      onSelectBalloon(balloonId, false);
    }
    requestAnimationFrame(() => {
      const targetInput = measureInputRefs.current.get(`${balloonId}:${sampleIdx}`);
      if (targetInput) {
        targetInput.focus();
        targetInput.select();
      }
    });
  };

  const handleToggleRapidGageMode = () => {
    const next = !rapidGageMode;
    setRapidGageMode(next);
    if (next && filteredBalloons.length > 0) {
      const startBalloon =
        filteredBalloons.find((b) => b.id === primarySelectedId) ??
        filteredBalloons.find((b) => !hasAnyMeasurement(b)) ??
        filteredBalloons[0];
      if (startBalloon) {
        focusMeasurementCell(startBalloon.id, 0, true);
      }
    }
  };

  const handleMeasurementKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    sampleIdx: number
  ) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const totalRows = filteredBalloons.length;
    if (totalRows === 0) return;

    const delta = e.shiftKey ? -1 : 1;
    let nextRow = rowIdx + delta;
    let nextSample = sampleIdx;

    if (tableMode === 'shop' && shopSampleCount > 1) {
      if (nextRow >= totalRows) {
        if (sampleIdx + 1 < shopSampleCount) {
          nextRow = 0;
          nextSample = sampleIdx + 1;
        } else {
          nextRow = totalRows - 1;
        }
      } else if (nextRow < 0) {
        if (sampleIdx - 1 >= 0) {
          nextRow = totalRows - 1;
          nextSample = sampleIdx - 1;
        } else {
          nextRow = 0;
        }
      }
    } else {
      nextRow = Math.max(0, Math.min(totalRows - 1, nextRow));
    }

    const nextBalloon = filteredBalloons[nextRow];
    if (!nextBalloon) return;
    focusMeasurementCell(nextBalloon.id, nextSample, rapidGageMode);
  };

  const cellInputCls =
    'w-full h-7 px-1.5 text-xs bg-transparent text-slate-900 dark:text-slate-100 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none transition-colors';

  const monoCellInputCls = `${cellInputCls} font-mono tabular-nums`;

  const oppositeUnit: 'in' | 'mm' = activeUnits === 'in' ? 'mm' : 'in';

  return (
    <section className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0F1522] text-slate-900 dark:text-slate-100">
      {/* Top Sub-bar: Mode Toggle + Count + Numbering Controls + Unit Convert + Filter */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 flex-wrap">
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

          {/* Freeze Numbering & Sub-Number Style */}
          <div className="inline-flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() =>
                onChangeNumbering({
                  ...numbering,
                  freezeNumbering: !numbering.freezeNumbering,
                })
              }
              className={`inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                numbering.freezeNumbering
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-800'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
              title={
                numbering.freezeNumbering
                  ? 'Numbering Frozen: deleting or inserting preserves downstream FAIR numbers'
                  : 'Auto-Renumbering active on delete/reorder'
              }
            >
              {numbering.freezeNumbering ? (
                <Lock className="w-3 h-3" />
              ) : (
                <Unlock className="w-3 h-3" />
              )}
              <span>{numbering.freezeNumbering ? 'Frozen #' : 'Auto #'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeNumbering({
                  ...numbering,
                  subNumberStyle: numbering.subNumberStyle === 'decimal' ? 'alpha' : 'decimal',
                })
              }
              className="h-6 px-2 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
              title="Toggle grouped sub-balloon format: Decimal (5.1) vs Alpha (5A)"
            >
              Sub: {numbering.subNumberStyle === 'decimal' ? '5.1' : '5A'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={balloons.length === 0}
            onClick={handleToggleRapidGageMode}
            className={`inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
              rapidGageMode
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700'
            }`}
            title="USB Digital Gage / Rapid Inspection Mode: press Enter (or USB caliper Send) in a measurement cell to auto-advance and pan/center the next balloon"
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>{rapidGageMode ? 'Gage: ON' : 'Gage Mode'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenReadinessCheck}
            className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            title="Run Pre-Export AS9102 FAIR Readiness Audit"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>QA Check</span>
          </button>

          {tableMode === 'as9102' ? (
            <button
              type="button"
              onClick={() => onOpenFairForms('form1')}
              className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              title="Edit AS9102 Rev C Form 1 (Part Accountability) and Form 2 (Materials & Processes)"
            >
              <ClipboardList className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Forms 1 &amp; 2</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenFairForms('template')}
                className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                title="Customize Shop Sheet columns, sample count (N=1/3/5/10), and Excel Pass/Fail formulas"
              >
                <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Template (N={shopSampleCount})</span>
              </button>
              {balloons.length > 0 && (
                <button
                  type="button"
                  onClick={() => onConvertAllUnits(oppositeUnit)}
                  className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap cursor-pointer"
                  title={`Convert all linear/diameter/radius dimensions by 25.4 to ${oppositeUnit}`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>All → {oppositeUnit}</span>
                </button>
              )}
            </>
          )}

          <input
            ref={cmmFileInputRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportCmmCsv(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={balloons.length === 0}
            onClick={() => cmmFileInputRef.current?.click()}
            className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            title="Import CMM / Keyence / Mitutoyo CSV or TSV measurement results matched by Characteristic No."
          >
            <FileUp className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Import CMM CSV</span>
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter #, zone, callout…"
              aria-label="Filter characteristics"
              className="h-7 w-40 pl-7 pr-2 text-xs rounded-md bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
            />
          </div>

          <button
            type="button"
            disabled={balloons.length === 0}
            onClick={onRenumber}
            className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            title="Renumber characteristics sequentially 1..N (preserving grouped sub-balloons)"
          >
            <Hash className="w-3.5 h-3.5" />
            <span>Renumber</span>
          </button>
        </div>
      </div>

      {/* USB Digital Gage Rapid Inspection Banner */}
      {rapidGageMode && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-900 text-[11px] text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2 min-w-0">
            <Gauge className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">
              <strong>USB Digital Gage Mode active:</strong> send or type a reading and press{' '}
              <kbd className="px-1 py-0.5 rounded bg-white/80 dark:bg-emerald-900/70 border border-emerald-300 dark:border-emerald-700 font-mono text-[10px]">
                Enter
              </kbd>{' '}
              (
              <kbd className="px-1 py-0.5 rounded bg-white/80 dark:bg-emerald-900/70 border border-emerald-300 dark:border-emerald-700 font-mono text-[10px]">
                Shift+Enter
              </kbd>{' '}
              for previous) to auto-advance &amp; center the next balloon on the drawing.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRapidGageMode(false)}
            className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/80 hover:bg-emerald-200 dark:hover:bg-emerald-800 shrink-0 cursor-pointer"
          >
            Exit
          </button>
        </div>
      )}

      {/* Feature 4: Inspection Completion & Quality Summary Bar */}
      {balloons.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1 bg-slate-50/90 dark:bg-[#0D1320] border-b border-slate-200 dark:border-slate-800 text-[11px]">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {qualitySummary.pct}% Inspected
              </span>
              <div className="w-20 h-1.5 rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 dark:bg-blue-500 transition-all"
                  style={{ width: `${qualitySummary.pct}%` }}
                />
              </div>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                ({qualitySummary.measured}/{qualitySummary.total})
              </span>
            </div>

            <span className="h-3.5 w-px bg-slate-300 dark:bg-slate-700" />

            <div className="flex items-center gap-2.5 font-mono tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">
                Pass: <strong>{qualitySummary.pass}</strong>
              </span>
              <span
                className={
                  qualitySummary.fail > 0
                    ? 'text-red-600 dark:text-red-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                Fail: <strong>{qualitySummary.fail}</strong>
              </span>
              <span
                className={
                  qualitySummary.openNcr > 0
                    ? 'text-amber-700 dark:text-amber-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                NCR: <strong>{qualitySummary.openNcr}</strong>
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                Crit/Key: <strong>{qualitySummary.critical}</strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Quick quality filters">
            {(
              [
                ['all', `All (${qualitySummary.total})`],
                ['unmeasured', `Unmeasured (${qualitySummary.unmeasured})`],
                ['failed', `Failed (${qualitySummary.fail})`],
                ['critical', `Critical/Key (${qualitySummary.critical})`],
                ['delta', `Delta (${qualitySummary.delta})`],
              ] as const
            ).map(([key, label]) => {
              const active = quickFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQuickFilter(key)}
                  className={`h-5 px-1.5 rounded text-[10px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? key === 'failed'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-slate-800 dark:bg-blue-600 text-white border-slate-800 dark:border-blue-600'
                      : 'bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            {filteredBalloons.length >= 2 && (
              <button
                type="button"
                onClick={() => onSetSelection(filteredBalloons.map((b) => b.id))}
                className="inline-flex items-center gap-1 h-5 px-1.5 ml-1 rounded text-[10px] font-medium border bg-white dark:bg-slate-800/80 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors whitespace-nowrap cursor-pointer"
                title={`Select all ${filteredBalloons.length} visible rows for bulk editing`}
              >
                <CheckSquare className="w-3 h-3" />
                <span>Select {filteredBalloons.length}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Multi-Select Bulk Edit Bar */}
      {activeSelectedIds.length >= 2 && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-blue-50/90 dark:bg-blue-950/45 border-b border-blue-200 dark:border-blue-900/80 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-semibold text-blue-900 dark:text-blue-200 whitespace-nowrap">
              <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              {activeSelectedIds.length} selected
            </span>

            <select
              value={bulkDesignator}
              onChange={(e) => setBulkDesignator(e.target.value as '__keep__' | CharDesignator)}
              aria-label="Bulk set designator"
              className="h-6 px-1.5 text-[11px] rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-blue-200 dark:border-blue-800 focus:outline-none focus:border-blue-600 cursor-pointer"
            >
              <option value="__keep__">Designator: Keep</option>
              <option value="">None</option>
              {DESIGNATOR_OPTIONS.filter(Boolean).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={bulkTooling}
              onChange={(e) => setBulkTooling(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  (bulkDesignator !== '__keep__' ||
                    bulkDelta !== '__keep__' ||
                    bulkTooling.trim() !== '')
                ) {
                  e.preventDefault();
                  const patch: BulkBalloonPatch = {};
                  if (bulkDesignator !== '__keep__') patch.designator = bulkDesignator;
                  if (bulkDelta !== '__keep__') patch.deltaStatus = bulkDelta;
                  if (bulkTooling.trim() !== '') patch.tooling = bulkTooling.trim();
                  onBulkUpdate(activeSelectedIds, patch);
                  setBulkDesignator('__keep__');
                  setBulkDelta('__keep__');
                  setBulkTooling('');
                }
              }}
              placeholder="Set Tooling (optional)…"
              aria-label="Bulk set tooling"
              className="h-6 w-36 px-2 text-[11px] rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 border border-blue-200 dark:border-blue-800 focus:outline-none focus:border-blue-600"
            />

            <select
              value={bulkDelta}
              onChange={(e) => setBulkDelta(e.target.value as '__keep__' | BalloonDeltaStatus)}
              aria-label="Bulk set delta status"
              className="h-6 px-1.5 text-[11px] rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-blue-200 dark:border-blue-800 focus:outline-none focus:border-blue-600 cursor-pointer"
            >
              <option value="__keep__">Delta: Keep</option>
              <option value="">None</option>
              {DELTA_OPTIONS.filter(Boolean).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={
                bulkDesignator === '__keep__' &&
                bulkDelta === '__keep__' &&
                bulkTooling.trim() === ''
              }
              onClick={() => {
                const patch: BulkBalloonPatch = {};
                if (bulkDesignator !== '__keep__') patch.designator = bulkDesignator;
                if (bulkDelta !== '__keep__') patch.deltaStatus = bulkDelta;
                if (bulkTooling.trim() !== '') patch.tooling = bulkTooling.trim();
                onBulkUpdate(activeSelectedIds, patch);
                setBulkDesignator('__keep__');
                setBulkDelta('__keep__');
                setBulkTooling('');
              }}
              className="h-6 px-2.5 rounded text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 transition-colors cursor-pointer"
            >
              Apply to {activeSelectedIds.length}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onDeleteBalloons(activeSelectedIds)}
              className="inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] font-medium text-red-700 dark:text-red-300 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
              title="Delete all selected balloons (Undoable with Ctrl+Z)"
            >
              <Trash2 className="w-3 h-3" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={() => onSetSelection([])}
              className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-500 hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
              title="Clear selection"
              aria-label="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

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

      {/* GD&T Symbol Insert Bar + Feature Control Frame Builder */}
      <div className="shrink-0 relative bg-slate-50/70 dark:bg-[#111827]/70 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1 px-3 py-1 overflow-x-auto">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap shrink-0">
            GD&amp;T
          </span>
          {GDT_SYMBOLS.map((item) => (
            <button
              key={item.symbol}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertTextIntoActiveOrSelected(item.symbol)}
              title={`Insert ${item.label} (${item.symbol})`}
              className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 text-xs font-mono rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shrink-0 cursor-pointer"
            >
              {item.symbol}
            </button>
          ))}

          <span className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1 shrink-0" />

          <button
            type="button"
            onClick={() => setFcfOpen((v) => !v)}
            className={`inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              fcfOpen
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-500'
            }`}
            title="Assemble a standardized GD&T Feature Control Frame [Symbol | Tol | Datums]"
          >
            <SquareCode className="w-3.5 h-3.5" />
            <span>FCF Builder</span>
          </button>
        </div>

        {/* Inline GD&T Feature Control Frame Builder Tray */}
        {fcfOpen && (
          <div className="px-3 py-2 bg-white dark:bg-[#0B0F17] border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
            <select
              value={fcfSymbol}
              onChange={(e) => setFcfSymbol(e.target.value)}
              aria-label="GD&T Characteristic"
              className="h-7 px-1.5 font-mono rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              {FCF_SYMBOLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={fcfDia}
                onChange={(e) => setFcfDia(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span className="font-mono">Ø</span>
            </label>

            <input
              type="text"
              value={fcfTol}
              onChange={(e) => setFcfTol(e.target.value)}
              placeholder="0.005"
              aria-label="GD&T Tolerance"
              className="h-7 w-20 px-2 font-mono tabular-nums rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-blue-600"
            />

            <select
              value={fcfMod}
              onChange={(e) => setFcfMod(e.target.value as '' | 'Ⓜ' | 'Ⓛ')}
              aria-label="Material Condition Modifier"
              className="h-7 px-1.5 font-mono rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              <option value="">RFS</option>
              <option value="Ⓜ">Ⓜ MMC</option>
              <option value="Ⓛ">Ⓛ LMC</option>
            </select>

            <div className="inline-flex items-center gap-1">
              <span className="text-[11px] text-slate-500">Datums</span>
              <input
                type="text"
                maxLength={3}
                value={fcfA}
                onChange={(e) => setFcfA(e.target.value)}
                placeholder="A"
                aria-label="Primary Datum"
                className="h-7 w-10 px-1.5 text-center font-mono uppercase rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <input
                type="text"
                maxLength={3}
                value={fcfB}
                onChange={(e) => setFcfB(e.target.value)}
                placeholder="B"
                aria-label="Secondary Datum"
                className="h-7 w-10 px-1.5 text-center font-mono uppercase rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <input
                type="text"
                maxLength={3}
                value={fcfC}
                onChange={(e) => setFcfC(e.target.value)}
                placeholder="C"
                aria-label="Tertiary Datum"
                className="h-7 w-10 px-1.5 text-center font-mono uppercase rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>

            <span className="px-2 py-1 font-mono text-xs text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">
              {fcfPreview}
            </span>

            <button
              type="button"
              disabled={balloons.length === 0}
              onClick={handleInsertFcf}
              className="h-7 px-3 rounded text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 cursor-pointer"
            >
              Insert FCF
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Data Grid */}
      <div className="flex-1 min-h-0 overflow-auto">
        {balloons.length === 0 ? (
          <div className="h-full min-h-[120px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              No characteristics captured yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md">
              Use <span className="font-medium text-slate-700 dark:text-slate-200">Box Capture (C)</span>{' '}
              to drag around any dimension callout, or press{' '}
              <span className="font-medium text-slate-700 dark:text-slate-200">B</span> to click-place
              numbered characteristics manually.
            </p>
          </div>
        ) : filteredBalloons.length === 0 ? (
          <div className="h-full min-h-[120px] flex flex-col items-center justify-center p-6 text-center">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              No characteristics match the current filter
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Showing 0 of {balloons.length} characteristic{balloons.length === 1 ? '' : 's'}.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuickFilter('all');
                setSearchQuery('');
              }}
              className="mt-2.5 h-7 px-3 rounded text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : tableMode === 'as9102' ? (
          <table className="w-full border-collapse text-left min-w-[980px]">
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <tr className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-2 px-1 w-7 text-center border-r border-slate-200/80 dark:border-slate-800" aria-label="Reorder" />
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
                <th className="py-2 px-2 w-36 border-r border-slate-200/80 dark:border-slate-800">
                  10. Tooling / Gauge
                </th>
                <th className="py-2 px-2 w-24 border-r border-slate-200/80 dark:border-slate-800">
                  11. NCR #
                </th>
                <th className="py-2 px-2 w-24 border-r border-slate-200/80 dark:border-slate-800">
                  Delta
                </th>
                <th className="py-2 px-2 min-w-[140px] border-r border-slate-200/80 dark:border-slate-800">
                  12. Comments
                </th>
                <th className="py-2 px-1.5 w-20 text-center" aria-label="Row actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {visibleBalloons.map((b, rowIdx) => {
                const isSelected = selectedIdSet.has(b.id);
                const isDropTarget = dragOverRowId === b.id && draggedRowId !== b.id;
                const rowEval = evaluateSampleStatus(b, 1);
                const isResultOot = rowEval.outOfTol[0] ?? false;
                return (
                  <tr
                    key={b.id}
                    draggable={armedDragRowId === b.id || draggedRowId === b.id}
                    onDragStart={(e) => {
                      if (armedDragRowId !== b.id) {
                        e.preventDefault();
                        return;
                      }
                      setDraggedRowId(b.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', b.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (draggedRowId && draggedRowId !== b.id) {
                        setDragOverRowId(b.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverRowId === b.id) setDragOverRowId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = draggedRowId || e.dataTransfer.getData('text/plain');
                      if (from && from !== b.id) {
                        onReorderBalloon(from, b.id);
                      }
                      setDraggedRowId(null);
                      setDragOverRowId(null);
                      setArmedDragRowId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedRowId(null);
                      setDragOverRowId(null);
                      setArmedDragRowId(null);
                    }}
                    ref={(el) => {
                      if (el) rowRefs.current.set(b.id, el);
                      else rowRefs.current.delete(b.id);
                    }}
                    onClick={(e) => onSelectBalloon(b.id, e.shiftKey)}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    } ${isDropTarget ? 'border-t-2 border-t-blue-600' : ''}`}
                  >
                    <td
                      onPointerEnter={() => setArmedDragRowId(b.id)}
                      onPointerLeave={() => {
                        if (draggedRowId !== b.id) setArmedDragRowId((cur) => (cur === b.id ? null : cur));
                      }}
                      className="p-1 text-center border-r border-slate-200/60 dark:border-slate-800/70 cursor-grab text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      title="Drag handle to reorder characteristic"
                    >
                      <GripVertical className="w-3.5 h-3.5 mx-auto" />
                    </td>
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
                      <div className="flex items-center gap-0.5 group/req">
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
                        {b.requirement.trim() && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onReparseRequirement(b.id);
                            }}
                            className="inline-flex items-center justify-center w-5 h-5 rounded text-slate-400 opacity-60 group-hover/req:opacity-100 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0 cursor-pointer transition-opacity"
                            title="Re-parse Requirement into Nominal, ±Tol, Min, Max, Feature Type & Units"
                            aria-label={`Re-parse requirement for ${b.charNo}`}
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td
                      className={`p-1 border-r border-slate-200/60 dark:border-slate-800/70 ${
                        isResultOot
                          ? 'bg-red-50/90 dark:bg-red-950/45'
                          : rapidGageMode
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                            : ''
                      }`}
                    >
                      <input
                        ref={(el) => {
                          const key = `${b.id}:0`;
                          if (el) measureInputRefs.current.set(key, el);
                          else measureInputRefs.current.delete(key);
                        }}
                        type="text"
                        value={b.results}
                        onFocus={(e) => {
                          activeInputRef.current = {
                            balloonId: b.id,
                            field: 'results',
                            el: e.currentTarget,
                          };
                        }}
                        onKeyDown={(e) => handleMeasurementKeyDown(e, pageStart + rowIdx, 0)}
                        onChange={(e) => onUpdateField(b.id, 'results', e.target.value)}
                        placeholder="Measured / OK"
                        aria-label="Results"
                        className={`${monoCellInputCls} ${
                          isResultOot
                            ? 'text-red-700 dark:text-red-300 font-semibold'
                            : rapidGageMode
                              ? 'focus:border-emerald-600'
                              : ''
                        }`}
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
                        aria-label="Tooling"
                        className={cellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <input
                        type="text"
                        value={b.ncrNumber}
                        onChange={(e) => onUpdateField(b.id, 'ncrNumber', e.target.value)}
                        aria-label="NCR Number"
                        className={monoCellInputCls}
                      />
                    </td>
                    <td className="p-1 border-r border-slate-200/60 dark:border-slate-800/70">
                      <select
                        value={b.deltaStatus ?? ''}
                        onChange={(e) =>
                          onUpdateField(
                            b.id,
                            'deltaStatus',
                            e.target.value as BalloonDeltaStatus
                          )
                        }
                        aria-label="Delta FAIR Status"
                        className={`${cellInputCls} cursor-pointer font-medium ${
                          b.deltaStatus === 'Added'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : b.deltaStatus === 'Modified'
                              ? 'text-amber-700 dark:text-amber-400'
                              : b.deltaStatus === 'Deleted'
                                ? 'text-slate-500 line-through'
                                : ''
                        }`}
                      >
                        {DELTA_OPTIONS.map((opt) => (
                          <option
                            key={opt || 'none'}
                            value={opt}
                            className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          >
                            {opt || '—'}
                          </option>
                        ))}
                      </select>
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
                    <td className="p-1">
                      <div className="flex items-center justify-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddSubBalloon(b.id);
                          }}
                          className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                          title={`Add sub-balloon under #${b.charNo}`}
                          aria-label={`Add sub-balloon under ${b.charNo}`}
                        >
                          <GitBranchPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInsertAfter(b.id);
                          }}
                          className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title={`Insert row after #${b.charNo}`}
                          aria-label={`Insert row after ${b.charNo}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left min-w-[1100px]">
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <tr className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-2 px-1 w-7 text-center border-r border-slate-200/80 dark:border-slate-800" aria-label="Reorder" />
                <th className="py-2 px-2 w-14 text-center border-r border-slate-200/80 dark:border-slate-800">
                  #
                </th>
                <th className="py-2 px-2 w-32 border-r border-slate-200/80 dark:border-slate-800">
                  Zone
                </th>
                <th className="py-2 px-2 w-12 text-center border-r border-slate-200/80 dark:border-slate-800">
                  Qty
                </th>
                <th className="py-2 px-2 w-24 border-r border-slate-200/80 dark:border-slate-800">
                  Type
                </th>
                <th className="py-2 px-2 min-w-[170px] border-r border-slate-200/80 dark:border-slate-800">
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
                <th className="py-2 px-2 w-20 text-center border-r border-slate-200/80 dark:border-slate-800">
                  Units
                </th>
                <th className="py-2 px-2 w-32 border-r border-slate-200/80 dark:border-slate-800">
                  Tooling
                </th>
                {Array.from({ length: shopSampleCount }, (_, sIdx) => (
                  <th
                    key={`m-head-${sIdx}`}
                    className="py-2 px-2 w-24 text-right border-r border-slate-200/80 dark:border-slate-800"
                  >
                    Meas {sIdx + 1}
                  </th>
                ))}
                <th className="py-2 px-2 w-20 text-center border-r border-slate-200/80 dark:border-slate-800">
                  Status
                </th>
                <th className="py-2 px-1.5 w-16 text-center" aria-label="Actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {visibleBalloons.map((b, rowIdx) => {
                const isSelected = selectedIdSet.has(b.id);
                const isDropTarget = dragOverRowId === b.id && draggedRowId !== b.id;
                const canConvertUnit = b.units === 'in' || b.units === 'mm';
                const sampleEval = evaluateSampleStatus(b, shopSampleCount);
                return (
                  <tr
                    key={b.id}
                    draggable={armedDragRowId === b.id || draggedRowId === b.id}
                    onDragStart={(e) => {
                      if (armedDragRowId !== b.id) {
                        e.preventDefault();
                        return;
                      }
                      setDraggedRowId(b.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', b.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (draggedRowId && draggedRowId !== b.id) {
                        setDragOverRowId(b.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverRowId === b.id) setDragOverRowId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = draggedRowId || e.dataTransfer.getData('text/plain');
                      if (from && from !== b.id) {
                        onReorderBalloon(from, b.id);
                      }
                      setDraggedRowId(null);
                      setDragOverRowId(null);
                      setArmedDragRowId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedRowId(null);
                      setDragOverRowId(null);
                      setArmedDragRowId(null);
                    }}
                    ref={(el) => {
                      if (el) rowRefs.current.set(b.id, el);
                      else rowRefs.current.delete(b.id);
                    }}
                    onClick={(e) => onSelectBalloon(b.id, e.shiftKey)}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    } ${isDropTarget ? 'border-t-2 border-t-blue-600' : ''}`}
                  >
                    <td
                      onPointerEnter={() => setArmedDragRowId(b.id)}
                      onPointerLeave={() => {
                        if (draggedRowId !== b.id) setArmedDragRowId((cur) => (cur === b.id ? null : cur));
                      }}
                      className="p-1 text-center border-r border-slate-200/60 dark:border-slate-800/70 cursor-grab text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      title="Drag handle to reorder characteristic"
                    >
                      <GripVertical className="w-3.5 h-3.5 mx-auto" />
                    </td>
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
                      <div className="flex items-center gap-0.5 group/req">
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
                        {b.requirement.trim() && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onReparseRequirement(b.id);
                            }}
                            className="inline-flex items-center justify-center w-5 h-5 rounded text-slate-400 opacity-60 group-hover/req:opacity-100 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0 cursor-pointer transition-opacity"
                            title="Re-parse Requirement into Nominal, ±Tol, Min, Max, Feature Type & Units"
                            aria-label={`Re-parse requirement for ${b.charNo}`}
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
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
                      <div className="flex items-center gap-0.5">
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
                        {canConvertUnit && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onConvertRowUnits(b.id);
                            }}
                            className="inline-flex items-center justify-center w-5 h-5 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 shrink-0 cursor-pointer"
                            title={`Convert row to ${b.units === 'in' ? 'mm' : 'in'} (×25.4)`}
                            aria-label="Convert row units"
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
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
                    {Array.from({ length: shopSampleCount }, (_, sIdx) => {
                      const m0 = b.measuredValues[0];
                      const val =
                        sIdx === 0
                          ? m0 !== undefined && m0 !== ''
                            ? m0
                            : (b.results ?? '')
                          : (b.measuredValues[sIdx] ?? '');
                      const isOot = sampleEval.outOfTol[sIdx];
                      return (
                        <td
                          key={`m-cell-${b.id}-${sIdx}`}
                          className={`p-1 border-r border-slate-200/60 dark:border-slate-800/70 ${
                            isOot
                              ? 'bg-red-50/90 dark:bg-red-950/45'
                              : rapidGageMode
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                                : ''
                          }`}
                        >
                          <input
                            ref={(el) => {
                              const key = `${b.id}:${sIdx}`;
                              if (el) measureInputRefs.current.set(key, el);
                              else measureInputRefs.current.delete(key);
                            }}
                            type="text"
                            value={val}
                            onKeyDown={(e) => handleMeasurementKeyDown(e, pageStart + rowIdx, sIdx)}
                            onChange={(e) =>
                              onUpdateMeasuredValue(b.id, sIdx, e.target.value)
                            }
                            placeholder="—"
                            aria-label={`Measured ${sIdx + 1} for ${b.charNo}`}
                            className={`${monoCellInputCls} text-right ${
                              isOot
                                ? 'text-red-700 dark:text-red-300 font-semibold'
                                : rapidGageMode
                                  ? 'focus:border-emerald-600'
                                  : ''
                            }`}
                          />
                        </td>
                      );
                    })}
                    <td className="p-1 text-center border-r border-slate-200/60 dark:border-slate-800/70">
                      {sampleEval.status === 'PASS' ? (
                        <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                          PASS
                        </span>
                      ) : sampleEval.status === 'FAIL' ? (
                        <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300">
                          FAIL
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </td>
                    <td className="p-1">
                      <div className="flex items-center justify-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddSubBalloon(b.id);
                          }}
                          className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                          title={`Add sub-balloon under #${b.charNo}`}
                        >
                          <GitBranchPlus className="w-3.5 h-3.5" />
                        </button>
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {filteredBalloons.length > PAGE_SIZE && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] text-[11px] text-slate-600 dark:text-slate-300">
          <span className="font-mono tabular-nums">
            {isPaginated
              ? `Showing ${pageStart + 1}–${Math.min(pageStart + PAGE_SIZE, filteredBalloons.length)} of ${filteredBalloons.length}`
              : `Showing all ${filteredBalloons.length}`}
          </span>
          <div className="flex items-center gap-1.5">
            {isPaginated && (
              <>
                <button
                  type="button"
                  disabled={safeTablePage === 0}
                  onClick={() => setTablePage((p) => Math.max(0, p - 1))}
                  className="h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Prev
                </button>
                <span className="font-mono tabular-nums px-1">
                  {safeTablePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safeTablePage >= totalPages - 1}
                  onClick={() => setTablePage((p) => Math.min(totalPages - 1, p + 1))}
                  className="h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Next
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowAllRows((v) => !v)}
              className="h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              {showAllRows ? 'Paginate (100/page)' : 'Show All'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
