import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_FORM_1,
  DEFAULT_FAIR_FORM_2,
  DEFAULT_FAIR_HEADER,
  DEFAULT_NUMBERING_CONFIG,
  DEFAULT_SHOP_TEMPLATE,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type AlignmentKind,
  type AutoDetectCandidate,
  type AutoDetectMode,
  type BalloonItem,
  type BalloonSource,
  type BalloonStyle,
  type BalloonStylePreset,
  type DistributionKind,
  type FairForm1Data,
  type FairForm2Data,
  type FairHeader,
  type NormalizedRect,
  type NumberingConfig,
  type OcrRotation,
  type PrintUnitMode,
  type RecentSessionSummary,
  type ShopTemplateConfig,
  type SplitOrientation,
  type SubNumberStyle,
  type TableMode,
  type ThemeMode,
  type ToleranceDefaults,
  type ToolMode,
  type ZoneGridConfig,
} from '../types';
import {
  clamp01,
  computeAlignedPositions,
  computeDistributedPositions,
  computeDrawingZone,
  suggestBalloonPositionForBox,
} from '../utils/coordinateMath';
import {
  convertBalloonItemUnits,
  detectPrintUnitsFromText,
  getDefaultDecimalTableForUnits,
  parseDimensionCallout,
  recalculateMinMax,
} from '../utils/dimensionParser';
import {
  extractFullPageVectorText,
  generateSampleEngineeringPdf,
  loadPdfDocument,
  wrapImageFileAsPdf,
  type PdfDocumentProxy,
} from '../utils/pdfEngine';
import {
  clearAllSessionsFromIndexedDb,
  deleteSessionFromIndexedDb,
  listRecentSessions,
  loadSessionFromIndexedDb,
  parseProjectJson,
  saveSessionToIndexedDb,
} from './persistence';
import {
  BUILT_IN_BALLOON_PRESETS,
  loadCustomStylePresets,
  saveCustomStylePresets,
} from '../utils/stylePresets';

export interface ToastNotice {
  id: number;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

interface HistorySnapshot {
  balloons: BalloonItem[];
  fairHeader: FairHeader;
}

const MAX_UNDO_STEPS = 80;

function makeId(prefix = 'b'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function nextSequentialBaseNumber(balloons: BalloonItem[]): number {
  let maxNum = 0;
  for (const b of balloons) {
    const match = b.charNo.match(/^(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

function formatSubCharNo(baseNum: number, indexZeroBased: number, style: SubNumberStyle): string {
  if (style === 'alpha') {
    const letter = String.fromCharCode(65 + (indexZeroBased % 26));
    const suffix = indexZeroBased >= 26 ? String(Math.floor(indexZeroBased / 26)) : '';
    return `${baseNum}${letter}${suffix}`;
  }
  return `${baseNum}.${indexZeroBased + 1}`;
}

/**
 * Sequentially renumbers balloons 1..N while keeping grouped sub-balloons
 * cleanly labeled (e.g., 5.1, 5.2 or 5A, 5B).
 */
export function renumberPreservingGroups(
  balloons: BalloonItem[],
  subStyle: SubNumberStyle
): BalloonItem[] {
  let nextBase = 1;
  const groupBaseMap = new Map<string, number>();
  const groupCounter = new Map<string, number>();

  return balloons.map((b) => {
    if (b.groupId) {
      let base = groupBaseMap.get(b.groupId);
      if (base === undefined) {
        base = nextBase++;
        groupBaseMap.set(b.groupId, base);
        groupCounter.set(b.groupId, 0);
      }
      const idx = groupCounter.get(b.groupId) ?? 0;
      groupCounter.set(b.groupId, idx + 1);
      return { ...b, charNo: formatSubCharNo(base, idx, subStyle) };
    }
    return { ...b, charNo: String(nextBase++) };
  });
}

export function useProjectStore() {
  // Document state
  const [sessionId, setSessionId] = useState<string>(() => makeId('sess'));
  const [originalPdfBytes, setOriginalPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [pageCount, setPageCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1.0);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);

  // Phase 3: Revision Swap Visual Diff state
  const [previousPdfDoc, setPreviousPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [previousFileName, setPreviousFileName] = useState<string>('');
  const [diffOverlayEnabled, setDiffOverlayEnabled] = useState<boolean>(false);
  const [diffOpacity, setDiffOpacity] = useState<number>(0.85);

  // Phase 3 & Extras: Local Auto-Ballooning candidate review & detector mode
  const [autoCandidates, setAutoCandidates] = useState<AutoDetectCandidate[]>([]);
  const [isAutoDetecting, setIsAutoDetecting] = useState<boolean>(false);
  const [autoDetectMode, setAutoDetectMode] = useState<AutoDetectMode>('auto');

  // Custom balloon style presets (persisted in localStorage)
  const [customStylePresets, setCustomStylePresets] = useState<BalloonStylePreset[]>(() =>
    loadCustomStylePresets()
  );

  // Project inspection data
  const [fairHeader, setFairHeader] = useState<FairHeader>(DEFAULT_FAIR_HEADER);
  const [fairForm1, setFairForm1] = useState<FairForm1Data>(DEFAULT_FAIR_FORM_1);
  const [fairForm2, setFairForm2] = useState<FairForm2Data>(DEFAULT_FAIR_FORM_2);
  const [shopTemplate, setShopTemplate] = useState<ShopTemplateConfig>(DEFAULT_SHOP_TEMPLATE);
  const [tolerances, setTolerances] = useState<ToleranceDefaults>(DEFAULT_TOLERANCES);
  const [zoneGrid, setZoneGrid] = useState<ZoneGridConfig>(DEFAULT_ZONE_GRID);
  const [balloonStyle, setBalloonStyle] = useState<BalloonStyle>(DEFAULT_BALLOON_STYLE);
  const [numbering, setNumbering] = useState<NumberingConfig>(DEFAULT_NUMBERING_CONFIG);
  const [balloons, setBalloons] = useState<BalloonItem[]>([]);

  // Undo / Redo History (80 steps)
  const pastRef = useRef<HistorySnapshot[]>([]);
  const futureRef = useRef<HistorySnapshot[]>([]);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  // Latest state refs for synchronous history capture
  const balloonsRef = useRef(balloons);
  balloonsRef.current = balloons;
  const fairHeaderRef = useRef(fairHeader);
  fairHeaderRef.current = fairHeader;

  // IndexedDB crash recovery & recent drawings
  const [recentSessions, setRecentSessions] = useState<RecentSessionSummary[]>([]);
  const [resumeCandidate, setResumeCandidate] = useState<RecentSessionSummary | null>(null);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);

  // Workspace UX state
  const [tool, setTool] = useState<ToolMode>('box');
  const [ocrRotation, setOcrRotation] = useState<OcrRotation>('auto');
  const [tableMode, setTableMode] = useState<TableMode>('as9102');
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>('horizontal');
  const [splitRatio, setSplitRatio] = useState<number>(0.58);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('printballoon.theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isOcrRunning, setIsOcrRunning] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const selectedId = selectedIds[0] ?? null;

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('printballoon.theme', theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  // Load recent sessions from IndexedDB on boot
  useEffect(() => {
    let active = true;
    listRecentSessions().then((list) => {
      if (!active) return;
      setRecentSessions(list);
      if (list.length > 0) {
        setResumeCandidate(list[0]);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced (~1s) IndexedDB auto-save whenever document or project data changes
  useEffect(() => {
    if (!originalPdfBytes || !fileName) return;

    const timer = window.setTimeout(async () => {
      const savedAt = new Date().toISOString();
      await saveSessionToIndexedDb({
        id: sessionId,
        fileName,
        savedAt,
        currentPage,
        pageCount,
        balloonCount: balloons.length,
        partNumber: fairHeader.partNumber,
        pdfBytes: originalPdfBytes,
          project: {
            version: 1,
            savedAt,
            fileName,
            fairHeader,
            fairForm1,
            fairForm2,
            shopTemplate,
            tolerances,
            zoneGrid,
            balloonStyle,
            numbering,
            balloons,
          },
        });
        setLastAutoSavedAt(savedAt);
        const list = await listRecentSessions();
        setRecentSessions(list);
      }, 1000);

      return () => window.clearTimeout(timer);
    }, [
      sessionId,
      originalPdfBytes,
      fileName,
      currentPage,
      pageCount,
      fairHeader,
      fairForm1,
      fairForm2,
      shopTemplate,
      tolerances,
      zoneGrid,
      balloonStyle,
      numbering,
      balloons,
    ]);

  const notify = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, tone, message });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 4200);
  }, []);

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }, []);

  const pushHistorySnapshot = useCallback(() => {
    const snapshot: HistorySnapshot = {
      balloons: balloonsRef.current,
      fairHeader: fairHeaderRef.current,
    };
    pastRef.current = [...pastRef.current.slice(-(MAX_UNDO_STEPS - 1)), snapshot];
    futureRef.current = [];
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const clearHistory = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const undo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push({
      balloons: balloonsRef.current,
      fairHeader: fairHeaderRef.current,
    });
    setBalloons(prev.balloons);
    setFairHeader(prev.fairHeader);
    setSelectedIds((ids) => ids.filter((id) => prev.balloons.some((b) => b.id === id)));
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push({
      balloons: balloonsRef.current,
      fairHeader: fairHeaderRef.current,
    });
    setBalloons(next.balloons);
    setFairHeader(next.fairHeader);
    setSelectedIds((ids) => ids.filter((id) => next.balloons.some((b) => b.id === id)));
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const loadBytesIntoViewer = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      options: {
        preserveBalloons: boolean;
        defaultHeader?: Partial<FairHeader>;
        sessionIdOverride?: string;
        restoredPage?: number;
      }
    ) => {
      setIsLoadingDoc(true);
      try {
        const doc = await loadPdfDocument(bytes);
        setOriginalPdfBytes(bytes);

        if (options.preserveBalloons && !options.sessionIdOverride && pdfDoc) {
          // Retain the prior revision in memory for visual red-vs-cyan diff overlay
          setPreviousPdfDoc((oldPrev) => {
            if (oldPrev && oldPrev !== pdfDoc) {
              oldPrev.cleanup().catch(() => {});
            }
            return pdfDoc;
          });
          setPreviousFileName(fileName);
          setDiffOverlayEnabled(true);
          setPdfDoc(doc);
        } else {
          setPreviousPdfDoc((oldPrev) => {
            if (oldPrev) oldPrev.cleanup().catch(() => {});
            return null;
          });
          setPreviousFileName('');
          setDiffOverlayEnabled(false);
          setPdfDoc((prev) => {
            if (prev) {
              prev.cleanup().catch(() => {});
            }
            return doc;
          });
        }
        setAutoCandidates([]);
        setFileName(name);
        setPageCount(doc.numPages);
        setResumeCandidate(null);

        if (options.sessionIdOverride) {
          setSessionId(options.sessionIdOverride);
        } else if (!options.preserveBalloons) {
          setSessionId(makeId('sess'));
        }

        const nextPage = options.restoredPage
          ? Math.min(doc.numPages, Math.max(1, options.restoredPage))
          : options.preserveBalloons
            ? Math.min(currentPage, doc.numPages)
            : 1;
        setCurrentPage(nextPage);

        const page1Text = await extractFullPageVectorText(doc, 1).catch(() => '');
        const detection = detectPrintUnitsFromText(page1Text);
        if (!options.sessionIdOverride) {
          setTolerances((prev) => {
            const effectiveUnits =
              prev.unitPreference === 'auto' ? detection.units : prev.unitPreference;
            const unitChanged = effectiveUnits !== prev.units;
            return {
              ...prev,
              units: effectiveUnits,
              detectedUnits: detection.units,
              detectionNote: detection.reason,
              decimal: unitChanged ? getDefaultDecimalTableForUnits(effectiveUnits) : prev.decimal,
            };
          });
        }

        if (options.preserveBalloons) {
          if (!options.sessionIdOverride) {
            pushHistorySnapshot();
            setBalloons((prev) =>
              prev.map((b) => ({
                ...b,
                page: Math.min(b.page, doc.numPages),
              }))
            );
            notify(
              `Swapped revision to "${name}" (${doc.numPages} ${doc.numPages === 1 ? 'sheet' : 'sheets'}). All characteristics preserved.`,
              'success'
            );
          }
        } else {
          clearHistory();
          setBalloons([]);
          setSelectedIds([]);
          if (options.defaultHeader) {
            setFairHeader({ ...DEFAULT_FAIR_HEADER, ...options.defaultHeader });
          } else {
            const stem = name.replace(/\.[^.]+$/, '');
            setFairHeader({
              ...DEFAULT_FAIR_HEADER,
              partNumber: stem,
            });
          }
          notify(
            `Loaded "${name}" (${doc.numPages} ${doc.numPages === 1 ? 'sheet' : 'sheets'}) · ${detection.reason}`,
            'success'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to open drawing file.';
        notify(msg, 'error');
      } finally {
        setIsLoadingDoc(false);
      }
    },
    [clearHistory, currentPage, fileName, notify, pdfDoc, pushHistorySnapshot]
  );

  const openDrawingFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json') || lower.endsWith('.balloon.json')) {
        try {
          const text = await file.text();
          const project = parseProjectJson(text);
          pushHistorySnapshot();
          setFairHeader(project.fairHeader);
          if (project.fairForm1) setFairForm1(project.fairForm1);
          if (project.fairForm2) setFairForm2(project.fairForm2);
          if (project.shopTemplate) setShopTemplate(project.shopTemplate);
          setTolerances(project.tolerances);
          setZoneGrid(project.zoneGrid);
          setBalloonStyle(project.balloonStyle);
          if (project.numbering) setNumbering(project.numbering);
          setBalloons(project.balloons);
          setSelectedIds(project.balloons[0] ? [project.balloons[0].id] : []);
          notify(
            `Loaded project "${file.name}" (${project.balloons.length} characteristics).`,
            'success'
          );
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Failed to load project JSON.', 'error');
        }
        return;
      }

      if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await loadBytesIntoViewer(bytes, file.name, { preserveBalloons: false });
        return;
      }

      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)) {
        setIsLoadingDoc(true);
        try {
          const pdfBytes = await wrapImageFileAsPdf(file);
          await loadBytesIntoViewer(pdfBytes, file.name, { preserveBalloons: false });
        } catch (err) {
          notify(
            err instanceof Error ? err.message : 'Unable to convert image to PDF.',
            'error'
          );
          setIsLoadingDoc(false);
        }
        return;
      }

      notify('Unsupported file type. Open a PDF, PNG/JPG scan, or .balloon.json file.', 'warning');
    },
    [loadBytesIntoViewer, notify, pushHistorySnapshot]
  );

  const swapPdfRevision = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await loadBytesIntoViewer(bytes, file.name, { preserveBalloons: true });
      } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)) {
        setIsLoadingDoc(true);
        try {
          const bytes = await wrapImageFileAsPdf(file);
          await loadBytesIntoViewer(bytes, file.name, { preserveBalloons: true });
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Unable to wrap image revision.', 'error');
          setIsLoadingDoc(false);
        }
      } else {
        notify('Select a PDF or image file to swap the drawing revision.', 'warning');
      }
    },
    [loadBytesIntoViewer, notify]
  );

  const loadSampleDrawing = useCallback(async () => {
    setIsLoadingDoc(true);
    try {
      const bytes = await generateSampleEngineeringPdf();
      await loadBytesIntoViewer(bytes, 'PB-4420-REV-C_Sample_Print.pdf', {
        preserveBalloons: false,
        defaultHeader: {
          partNumber: 'PB-4420-REV-C',
          partName: 'Actuator Mounting Bracket',
          serialNumber: 'SN-001',
          fairIdentifier: 'FAIR-2026-001',
        },
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to build sample print.', 'error');
      setIsLoadingDoc(false);
    }
  }, [loadBytesIntoViewer, notify]);

  const resumeSession = useCallback(
    async (id: string) => {
      setIsLoadingDoc(true);
      try {
        const rec = await loadSessionFromIndexedDb(id);
        if (!rec) {
          notify('Saved session could not be found in browser storage.', 'warning');
          setIsLoadingDoc(false);
          return;
        }
        clearHistory();
        setFairHeader(rec.project.fairHeader);
        setFairForm1({ ...DEFAULT_FAIR_FORM_1, ...(rec.project.fairForm1 ?? {}) });
        setFairForm2({ ...DEFAULT_FAIR_FORM_2, ...(rec.project.fairForm2 ?? {}) });
        setShopTemplate({ ...DEFAULT_SHOP_TEMPLATE, ...(rec.project.shopTemplate ?? {}) });
        setTolerances(rec.project.tolerances);
        setZoneGrid(rec.project.zoneGrid);
        setBalloonStyle({ ...DEFAULT_BALLOON_STYLE, ...rec.project.balloonStyle });
        setNumbering({ ...DEFAULT_NUMBERING_CONFIG, ...(rec.project.numbering ?? {}) });
        setBalloons(rec.project.balloons);
        setSelectedIds(rec.project.balloons[0] ? [rec.project.balloons[0].id] : []);

        await loadBytesIntoViewer(rec.pdfBytes, rec.fileName, {
          preserveBalloons: true,
          sessionIdOverride: rec.id,
          restoredPage: rec.currentPage,
        });
        notify(
          `Resumed "${rec.fileName}" (${rec.project.balloons.length} characteristics restored).`,
          'success'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to resume saved session.', 'error');
        setIsLoadingDoc(false);
      }
    },
    [clearHistory, loadBytesIntoViewer, notify]
  );

  const removeRecentSession = useCallback(async (id: string) => {
    await deleteSessionFromIndexedDb(id);
    const list = await listRecentSessions();
    setRecentSessions(list);
    setResumeCandidate((prev) => (prev?.id === id ? list[0] ?? null : prev));
  }, []);

  const clearRecentSessions = useCallback(async () => {
    await clearAllSessionsFromIndexedDb();
    setRecentSessions([]);
    setResumeCandidate(null);
    notify('Cleared local recent drawings from IndexedDB.', 'info');
  }, [notify]);

  const loadProjectJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const project = parseProjectJson(text);
        pushHistorySnapshot();
        setFairHeader(project.fairHeader);
        if (project.fairForm1) setFairForm1(project.fairForm1);
        if (project.fairForm2) setFairForm2(project.fairForm2);
        if (project.shopTemplate) setShopTemplate(project.shopTemplate);
        setTolerances(project.tolerances);
        setZoneGrid(project.zoneGrid);
        setBalloonStyle(project.balloonStyle);
        if (project.numbering) setNumbering(project.numbering);
        setBalloons(project.balloons);
        setSelectedIds(project.balloons[0] ? [project.balloons[0].id] : []);
        notify(
          `Imported "${file.name}" (${project.balloons.length} characteristics).`,
          'success'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not parse .balloon.json file.', 'error');
      }
    },
    [notify, pushHistorySnapshot]
  );

  // Selection helpers
  const setSelectedId = useCallback((id: string | null) => {
    setSelectedIds(id ? [id] : []);
  }, []);

  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const selectBalloonAndFocusPage = useCallback(
    (id: string, additive = false) => {
      if (additive) {
        toggleSelectId(id);
      } else {
        setSelectedIds([id]);
      }
      const target = balloonsRef.current.find((b) => b.id === id);
      if (target && target.page !== currentPage && target.page <= pageCount) {
        setCurrentPage(target.page);
      }
    },
    [currentPage, pageCount, toggleSelectId]
  );

  // Balloon mutations (all recorded in Undo/Redo stack)
  const addManualBalloon = useCallback(
    (nx: number, ny: number) => {
      pushHistorySnapshot();
      const x = clamp01(nx);
      const y = clamp01(ny);
      const id = makeId();
      setBalloons((prev) => {
        const charNo = String(nextSequentialBaseNumber(prev));
        const item: BalloonItem = {
          id,
          charNo,
          page: currentPage,
          x,
          y,
          source: 'manual',
          refLocation: computeDrawingZone(x, y, currentPage, zoneGrid),
          designator: '',
          requirement: '',
          results: '',
          tooling: '',
          ncrNumber: '',
          comments: '',
          qty: '1',
          featureType: 'Linear',
          nominal: '',
          tolPlus: '',
          tolMinus: '',
          min: '',
          max: '',
          units: tolerances.units,
          inspectionMethod: '',
          measuredValues: ['', '', ''],
        };
        return [...prev, item];
      });
      setSelectedIds([id]);
    },
    [currentPage, pushHistorySnapshot, tolerances.units, zoneGrid]
  );

  const addCapturedBalloon = useCallback(
    (box: NormalizedRect, rawText: string, source: BalloonSource) => {
      pushHistorySnapshot();
      const pos = suggestBalloonPositionForBox(box);
      const parsed = parseDimensionCallout(rawText, tolerances);
      const id = makeId();
      const boxCenterX = box.x + box.w / 2;
      const boxCenterY = box.y + box.h / 2;

      setBalloons((prev) => {
        const charNo = String(nextSequentialBaseNumber(prev));
        const item: BalloonItem = {
          id,
          charNo,
          page: currentPage,
          x: pos.x,
          y: pos.y,
          box,
          source,
          refLocation: computeDrawingZone(boxCenterX, boxCenterY, currentPage, zoneGrid),
          designator: '',
          requirement: parsed.requirement,
          results: '',
          tooling: '',
          ncrNumber: '',
          comments: '',
          qty: parsed.qty,
          featureType: parsed.featureType,
          nominal: parsed.nominal,
          tolPlus: parsed.tolPlus,
          tolMinus: parsed.tolMinus,
          min: parsed.min,
          max: parsed.max,
          units: parsed.units,
          inspectionMethod: '',
          measuredValues: ['', '', ''],
        };
        return [...prev, item];
      });
      setSelectedIds([id]);
    },
    [currentPage, pushHistorySnapshot, tolerances, zoneGrid]
  );

  const moveBalloonsByDelta = useCallback(
    (ids: string[], dx: number, dy: number) => {
      if (ids.length === 0 || (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6)) return;
      pushHistorySnapshot();
      const idSet = new Set(ids);
      setBalloons((prev) =>
        prev.map((b) => {
          if (!idSet.has(b.id)) return b;
          const x = clamp01(b.x + dx);
          const y = clamp01(b.y + dy);
          const refLocation = b.box ? b.refLocation : computeDrawingZone(x, y, b.page, zoneGrid);
          return { ...b, x, y, refLocation };
        })
      );
    },
    [pushHistorySnapshot, zoneGrid]
  );

  const moveBalloon = useCallback(
    (id: string, nx: number, ny: number) => {
      const target = balloonsRef.current.find((b) => b.id === id);
      if (!target) return;
      moveBalloonsByDelta([id], clamp01(nx) - target.x, clamp01(ny) - target.y);
    },
    [moveBalloonsByDelta]
  );

  const alignSelectedBalloons = useCallback(
    (alignment: AlignmentKind) => {
      const pageSelected = new Set(
        balloonsRef.current
          .filter((b) => b.page === currentPage && selectedIds.includes(b.id))
          .map((b) => b.id)
      );
      if (pageSelected.size < 2) return;
      const updates = computeAlignedPositions(balloonsRef.current, pageSelected, alignment);
      if (updates.size === 0) return;

      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          const pos = updates.get(b.id);
          if (!pos) return b;
          const refLocation = b.box
            ? b.refLocation
            : computeDrawingZone(pos.x, pos.y, b.page, zoneGrid);
          return { ...b, x: pos.x, y: pos.y, refLocation };
        })
      );
    },
    [currentPage, pushHistorySnapshot, selectedIds, zoneGrid]
  );

  const distributeSelectedBalloons = useCallback(
    (axis: DistributionKind) => {
      const pageSelected = new Set(
        balloonsRef.current
          .filter((b) => b.page === currentPage && selectedIds.includes(b.id))
          .map((b) => b.id)
      );
      if (pageSelected.size < 3) return;
      const updates = computeDistributedPositions(balloonsRef.current, pageSelected, axis);
      if (updates.size === 0) return;

      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          const pos = updates.get(b.id);
          if (!pos) return b;
          const refLocation = b.box
            ? b.refLocation
            : computeDrawingZone(pos.x, pos.y, b.page, zoneGrid);
          return { ...b, x: pos.x, y: pos.y, refLocation };
        })
      );
    },
    [currentPage, pushHistorySnapshot, selectedIds, zoneGrid]
  );

  const updateBalloonBox = useCallback(
    (id: string, box: NormalizedRect) => {
      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          const cx = box.x + box.w / 2;
          const cy = box.y + box.h / 2;
          return {
            ...b,
            box,
            refLocation: computeDrawingZone(cx, cy, b.page, zoneGrid),
          };
        })
      );
    },
    [pushHistorySnapshot, zoneGrid]
  );

  const applyReReadText = useCallback(
    (id: string, rawText: string, source: BalloonSource) => {
      pushHistorySnapshot();
      const parsed = parseDimensionCallout(rawText, tolerances);
      setBalloons((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                source,
                requirement: parsed.requirement,
                qty: parsed.qty,
                featureType: parsed.featureType,
                nominal: parsed.nominal,
                tolPlus: parsed.tolPlus,
                tolMinus: parsed.tolMinus,
                min: parsed.min,
                max: parsed.max,
                units: parsed.units,
              }
            : b
        )
      );
    },
    [pushHistorySnapshot, tolerances]
  );

  const updateBalloonField = useCallback(
    <K extends keyof BalloonItem>(id: string, field: K, value: BalloonItem[K]) => {
      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          const next: BalloonItem = { ...b, [field]: value };
          if (field === 'nominal' || field === 'tolPlus' || field === 'tolMinus') {
            const { min, max } = recalculateMinMax(
              next.nominal,
              next.tolPlus,
              next.tolMinus
            );
            next.min = min;
            next.max = max;
          }
          return next;
        })
      );
    },
    [pushHistorySnapshot]
  );

  const deleteBalloons = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      pushHistorySnapshot();
      const idSet = new Set(ids);
      setBalloons((prev) => {
        const remaining = prev.filter((b) => !idSet.has(b.id));
        return numbering.freezeNumbering
          ? remaining
          : renumberPreservingGroups(remaining, numbering.subNumberStyle);
      });
      setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    },
    [numbering.freezeNumbering, numbering.subNumberStyle, pushHistorySnapshot]
  );

  const deleteBalloon = useCallback(
    (id: string) => {
      deleteBalloons([id]);
    },
    [deleteBalloons]
  );

  const renumberBalloons = useCallback(() => {
    pushHistorySnapshot();
    setBalloons((prev) => renumberPreservingGroups(prev, numbering.subNumberStyle));
    notify('Characteristics renumbered cleanly.', 'info');
  }, [notify, numbering.subNumberStyle, pushHistorySnapshot]);

  /**
   * Adds a grouped sub-balloon right after parentId (e.g., 5 -> 5.1 & 5.2, or 5A & 5B).
   */
  const addSubBalloon = useCallback(
    (parentId: string) => {
      const list = balloonsRef.current;
      const parentIdx = list.findIndex((b) => b.id === parentId);
      if (parentIdx === -1) return;

      pushHistorySnapshot();
      const parent = list[parentIdx];
      const baseMatch = parent.charNo.match(/^(\d+)/);
      const baseNum = baseMatch ? parseInt(baseMatch[1], 10) : parentIdx + 1;
      const groupId = parent.groupId ?? makeId('grp');

      // Find all existing members of this group
      const existingMembers = list.filter((b) => b.groupId === groupId || b.id === parentId);
      const lastMemberId = existingMembers[existingMembers.length - 1].id;
      const insertAt = list.findIndex((b) => b.id === lastMemberId) + 1;

      const newId = makeId();
      const subItem: BalloonItem = {
        ...parent,
        id: newId,
        groupId,
        charNo: formatSubCharNo(baseNum, existingMembers.length, numbering.subNumberStyle),
        x: clamp01(parent.x + 0.025),
        y: clamp01(parent.y + 0.025),
        box: parent.box,
        source: 'manual',
        requirement: '',
        results: '',
        nominal: '',
        tolPlus: '',
        tolMinus: '',
        min: '',
        max: '',
        ncrNumber: '',
        comments: '',
        measuredValues: ['', '', ''],
      };

      const nextList = list.map((b) => {
        if (b.id === parentId && !b.groupId) {
          return {
            ...b,
            groupId,
            charNo: formatSubCharNo(baseNum, 0, numbering.subNumberStyle),
          };
        }
        return b;
      });
      nextList.splice(insertAt, 0, subItem);

      setBalloons(nextList);
      setSelectedIds([newId]);
      notify(`Added sub-balloon ${subItem.charNo}.`, 'info');
    },
    [notify, numbering.subNumberStyle, pushHistorySnapshot]
  );

  /**
   * Groups 2+ currently selected balloons under a shared groupId (5.1, 5.2 or 5A, 5B).
   */
  const groupSelectedBalloons = useCallback(() => {
    if (selectedIds.length < 2) return;
    pushHistorySnapshot();
    const idSet = new Set(selectedIds);
    const list = balloonsRef.current;
    const members = list.filter((b) => idSet.has(b.id));
    if (members.length < 2) return;

    const first = members[0];
    const baseMatch = first.charNo.match(/^(\d+)/);
    const baseNum = baseMatch ? parseInt(baseMatch[1], 10) : 1;
    const groupId = first.groupId ?? makeId('grp');

    let subIdx = 0;
    const nextList = list.map((b) => {
      if (!idSet.has(b.id)) return b;
      return {
        ...b,
        groupId,
        charNo: formatSubCharNo(baseNum, subIdx++, numbering.subNumberStyle),
      };
    });

    setBalloons(nextList);
    notify(
      `Grouped ${members.length} balloons under #${baseNum} (${numbering.subNumberStyle}).`,
      'success'
    );
  }, [notify, numbering.subNumberStyle, pushHistorySnapshot, selectedIds]);

  /**
   * Inserts a new characteristic immediately after afterId.
   * When Freeze Numbering is ON, creates a sub-number (e.g. 3.1 / 3A) so downstream
   * FAIR numbers are never scrambled.
   */
  const insertBalloonAfter = useCallback(
    (afterId: string) => {
      if (numbering.freezeNumbering) {
        addSubBalloon(afterId);
        return;
      }

      const list = balloonsRef.current;
      const idx = list.findIndex((b) => b.id === afterId);
      if (idx === -1) return;

      pushHistorySnapshot();
      const anchor = list[idx];
      const newId = makeId();
      const newItem: BalloonItem = {
        id: newId,
        charNo: '',
        page: anchor.page,
        x: clamp01(anchor.x + 0.025),
        y: clamp01(anchor.y + 0.025),
        source: 'manual',
        refLocation: computeDrawingZone(
          clamp01(anchor.x + 0.025),
          clamp01(anchor.y + 0.025),
          anchor.page,
          zoneGrid
        ),
        designator: '',
        requirement: '',
        results: '',
        tooling: '',
        ncrNumber: '',
        comments: '',
        qty: '1',
        featureType: 'Linear',
        nominal: '',
        tolPlus: '',
        tolMinus: '',
        min: '',
        max: '',
        units: tolerances.units,
        inspectionMethod: '',
        measuredValues: ['', '', ''],
      };
      const next = [...list];
      next.splice(idx + 1, 0, newItem);
      setBalloons(renumberPreservingGroups(next, numbering.subNumberStyle));
      setSelectedIds([newId]);
    },
    [
      addSubBalloon,
      numbering.freezeNumbering,
      numbering.subNumberStyle,
      pushHistorySnapshot,
      tolerances.units,
      zoneGrid,
    ]
  );

  const reorderBalloon = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const list = balloonsRef.current;
      const fromIdx = list.findIndex((b) => b.id === fromId);
      const toIdx = list.findIndex((b) => b.id === toId);
      if (fromIdx === -1 || toIdx === -1) return;

      pushHistorySnapshot();
      const next = [...list];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      setBalloons(
        numbering.freezeNumbering
          ? next
          : renumberPreservingGroups(next, numbering.subNumberStyle)
      );
    },
    [numbering.freezeNumbering, numbering.subNumberStyle, pushHistorySnapshot]
  );

  const convertBalloonUnitsById = useCallback(
    (id: string) => {
      const target = balloonsRef.current.find((b) => b.id === id);
      if (!target || (target.units !== 'in' && target.units !== 'mm')) return;
      const nextUnit: 'in' | 'mm' = target.units === 'in' ? 'mm' : 'in';
      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => (b.id === id ? convertBalloonItemUnits(b, nextUnit) : b))
      );
      notify(`Converted #${target.charNo} to ${nextUnit}.`, 'info');
    },
    [notify, pushHistorySnapshot]
  );

  const convertAllBalloonsUnits = useCallback(
    (targetUnit: 'in' | 'mm') => {
      pushHistorySnapshot();
      setBalloons((prev) => prev.map((b) => convertBalloonItemUnits(b, targetUnit)));
      setTolerances((prev) => ({
        ...prev,
        unitPreference: targetUnit,
        units: targetUnit,
        decimal: getDefaultDecimalTableForUnits(targetUnit),
      }));
      notify(`Converted all linear characteristics to ${targetUnit.toUpperCase()}.`, 'success');
    },
    [notify, pushHistorySnapshot]
  );

  const setUnitPreference = useCallback((pref: PrintUnitMode) => {
    setTolerances((prev) => {
      const nextUnits: 'in' | 'mm' =
        pref === 'auto' ? prev.detectedUnits ?? prev.units : pref;
      const changed = nextUnits !== prev.units;
      return {
        ...prev,
        unitPreference: pref,
        units: nextUnits,
        decimal: changed ? getDefaultDecimalTableForUnits(nextUnits) : prev.decimal,
      };
    });
  }, []);

  const patchFairHeader = useCallback((patch: Partial<FairHeader>) => {
    setFairHeader((prev) => ({ ...prev, ...patch }));
  }, []);

  const clearDiffOverlay = useCallback(() => {
    setDiffOverlayEnabled(false);
    setPreviousPdfDoc((oldPrev) => {
      if (oldPrev) oldPrev.cleanup().catch(() => {});
      return null;
    });
    setPreviousFileName('');
  }, []);

  const toggleAutoCandidate = useCallback((id: string) => {
    setAutoCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, selected: !c.selected } : c))
    );
  }, []);

  const commitAutoCandidates = useCallback(
    (onlySelected = true) => {
      const toCommit = autoCandidates.filter((c) => (onlySelected ? c.selected : true));
      if (toCommit.length === 0) {
        setAutoCandidates([]);
        return;
      }

      pushHistorySnapshot();
      let nextNum = nextSequentialBaseNumber(balloonsRef.current);
      const createdIds: string[] = [];
      const newItems: BalloonItem[] = toCommit.map((cand) => {
        const parsed = parseDimensionCallout(cand.rawText, tolerances);
        const id = makeId();
        createdIds.push(id);
        return {
          id,
          charNo: String(nextNum++),
          page: cand.page,
          x: cand.suggestedPoint.x,
          y: cand.suggestedPoint.y,
          box: cand.box,
          source: 'auto',
          deltaStatus: diffOverlayEnabled ? 'Added' : '',
          refLocation: computeDrawingZone(
            cand.box.x + cand.box.w / 2,
            cand.box.y + cand.box.h / 2,
            cand.page,
            zoneGrid
          ),
          designator: '',
          requirement: parsed.requirement || cand.rawText,
          results: '',
          tooling: '',
          ncrNumber: '',
          comments: '',
          qty: parsed.qty,
          featureType: parsed.featureType,
          nominal: parsed.nominal,
          tolPlus: parsed.tolPlus,
          tolMinus: parsed.tolMinus,
          min: parsed.min,
          max: parsed.max,
          units: parsed.units,
          inspectionMethod: '',
          measuredValues: Array.from({ length: shopTemplate.sampleCount }, () => ''),
        };
      });

      setBalloons((prev) => [...prev, ...newItems]);
      setSelectedIds(createdIds);
      setAutoCandidates([]);
      notify(
        `Added ${newItems.length} auto-detected ${newItems.length === 1 ? 'characteristic' : 'characteristics'}.`,
        'success'
      );
    },
    [
      autoCandidates,
      diffOverlayEnabled,
      notify,
      pushHistorySnapshot,
      shopTemplate.sampleCount,
      tolerances,
      zoneGrid,
    ]
  );

  const dismissAutoCandidates = useCallback(() => {
    setAutoCandidates([]);
  }, []);

  const saveCurrentStyleAsPreset = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const preset: BalloonStylePreset = {
        id: makeId('preset'),
        name: trimmed,
        builtIn: false,
        style: { ...balloonStyle },
      };
      setCustomStylePresets((prev) => {
        const next = [...prev, preset];
        saveCustomStylePresets(next);
        return next;
      });
      notify(`Saved balloon style preset "${trimmed}".`, 'success');
    },
    [balloonStyle, notify]
  );

  const deleteCustomStylePreset = useCallback(
    (id: string) => {
      setCustomStylePresets((prev) => {
        const next = prev.filter((p) => p.id !== id);
        saveCustomStylePresets(next);
        return next;
      });
      notify('Deleted custom balloon style preset.', 'info');
    },
    [notify]
  );

  const importCustomStylePresets = useCallback(
    (incoming: BalloonStylePreset[]) => {
      if (incoming.length === 0) return;
      setCustomStylePresets((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [
          ...prev,
          ...incoming.map((p) => ({
            ...p,
            builtIn: false,
            id: existingIds.has(p.id) ? makeId('preset') : p.id,
          })),
        ];
        saveCustomStylePresets(merged);
        return merged;
      });
      notify(`Imported ${incoming.length} custom balloon style preset(s).`, 'success');
    },
    [notify]
  );

  const allStylePresets = [...BUILT_IN_BALLOON_PRESETS, ...customStylePresets];

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const toggleSplitOrientation = useCallback(() => {
    setSplitOrientation((prev) => (prev === 'horizontal' ? 'vertical' : 'horizontal'));
  }, []);

  return {
    // Document
    originalPdfBytes,
    pdfDoc,
    fileName,
    pageCount,
    currentPage,
    setCurrentPage,
    zoom,
    setZoom,
    isLoadingDoc,

    // Phase 3: Revision Diff Overlay
    previousPdfDoc,
    previousFileName,
    diffOverlayEnabled,
    setDiffOverlayEnabled,
    diffOpacity,
    setDiffOpacity,
    clearDiffOverlay,

    // Phase 3 & Extras: Local Auto-Ballooning
    autoCandidates,
    setAutoCandidates,
    isAutoDetecting,
    setIsAutoDetecting,
    autoDetectMode,
    setAutoDetectMode,
    toggleAutoCandidate,
    commitAutoCandidates,
    dismissAutoCandidates,

    // Project Data
    fairHeader,
    setFairHeader,
    patchFairHeader,
    fairForm1,
    setFairForm1,
    fairForm2,
    setFairForm2,
    shopTemplate,
    setShopTemplate,
    tolerances,
    setTolerances,
    setUnitPreference,
    zoneGrid,
    setZoneGrid,
    balloonStyle,
    setBalloonStyle,
    stylePresets: allStylePresets,
    customStylePresets,
    saveCurrentStyleAsPreset,
    deleteCustomStylePreset,
    importCustomStylePresets,
    numbering,
    setNumbering,
    balloons,

    // Undo / Redo
    canUndo: historyMeta.canUndo,
    canRedo: historyMeta.canRedo,
    undo,
    redo,

    // IndexedDB Recovery & Recents
    recentSessions,
    resumeCandidate,
    dismissResumeCandidate: () => setResumeCandidate(null),
    resumeSession,
    removeRecentSession,
    clearRecentSessions,
    lastAutoSavedAt,

    // Workspace UI
    tool,
    setTool,
    ocrRotation,
    setOcrRotation,
    tableMode,
    setTableMode,
    splitOrientation,
    toggleSplitOrientation,
    splitRatio,
    setSplitRatio,
    theme,
    toggleTheme,
    selectedId,
    selectedIds,
    setSelectedId,
    setSelectedIds,
    toggleSelectId,
    selectBalloonAndFocusPage,
    isOcrRunning,
    setIsOcrRunning,
    isExporting,
    setIsExporting,
    toast,
    notify,

    // Actions
    openDrawingFile,
    swapPdfRevision,
    loadSampleDrawing,
    loadProjectJsonFile,
    addManualBalloon,
    addCapturedBalloon,
    moveBalloon,
    moveBalloonsByDelta,
    alignSelectedBalloons,
    distributeSelectedBalloons,
    updateBalloonBox,
    applyReReadText,
    updateBalloonField,
    deleteBalloon,
    deleteBalloons,
    renumberBalloons,
    addSubBalloon,
    groupSelectedBalloons,
    insertBalloonAfter,
    reorderBalloon,
    convertBalloonUnitsById,
    convertAllBalloonsUnits,
  };
}
