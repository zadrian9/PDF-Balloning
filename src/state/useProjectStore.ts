import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_HEADER,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type BalloonSource,
  type BalloonStyle,
  type FairHeader,
  type NormalizedRect,
  type OcrRotation,
  type PrintUnitMode,
  type SplitOrientation,
  type TableMode,
  type ThemeMode,
  type ToleranceDefaults,
  type ToolMode,
  type ZoneGridConfig,
} from '../types';
import {
  clamp01,
  computeDrawingZone,
  suggestBalloonPositionForBox,
} from '../utils/coordinateMath';
import {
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
import { parseProjectJson } from './persistence';

export interface ToastNotice {
  id: number;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

function nextSequentialCharNo(balloons: BalloonItem[]): string {
  let maxNum = 0;
  for (const b of balloons) {
    const match = b.charNo.match(/^(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return String(maxNum + 1);
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useProjectStore() {
  // Document state (originalPdfBytes is kept immutable for pdf-lib export)
  const [originalPdfBytes, setOriginalPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [pageCount, setPageCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1.0);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(false);

  // Project inspection data
  const [fairHeader, setFairHeader] = useState<FairHeader>(DEFAULT_FAIR_HEADER);
  const [tolerances, setTolerances] = useState<ToleranceDefaults>(DEFAULT_TOLERANCES);
  const [zoneGrid, setZoneGrid] = useState<ZoneGridConfig>(DEFAULT_ZONE_GRID);
  const [balloonStyle, setBalloonStyle] = useState<BalloonStyle>(DEFAULT_BALLOON_STYLE);
  const [balloons, setBalloons] = useState<BalloonItem[]>([]);

  // Workspace UX state
  const [tool, setTool] = useState<ToolMode>('box');
  const [ocrRotation, setOcrRotation] = useState<OcrRotation>(0);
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isOcrRunning, setIsOcrRunning] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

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
      // Ignore storage restrictions
    }
  }, [theme]);

  const notify = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, tone, message });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 4200);
  }, []);

  const loadBytesIntoViewer = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      options: { preserveBalloons: boolean; defaultHeader?: Partial<FairHeader> }
    ) => {
      setIsLoadingDoc(true);
      try {
        const doc = await loadPdfDocument(bytes);
        setOriginalPdfBytes(bytes);
        setPdfDoc((prev) => {
          if (prev) {
            prev.cleanup().catch(() => {});
          }
          return doc;
        });
        setFileName(name);
        setPageCount(doc.numPages);
        setCurrentPage((prev) => (options.preserveBalloons ? Math.min(prev, doc.numPages) : 1));

        // Auto-detect native units from print vector text (following units on print)
        const page1Text = await extractFullPageVectorText(doc, 1).catch(() => '');
        const detection = detectPrintUnitsFromText(page1Text);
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

        if (options.preserveBalloons) {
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
        } else {
          setBalloons([]);
          setSelectedId(null);
          if (options.defaultHeader) {
            setFairHeader({ ...DEFAULT_FAIR_HEADER, ...options.defaultHeader });
          } else {
            const stem = name.replace(/\.[^.]+$/, '');
            setFairHeader((prev) => ({
              ...prev,
              partNumber: prev.partNumber || stem,
            }));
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
    [notify]
  );

  const openDrawingFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json') || lower.endsWith('.balloon.json')) {
        try {
          const text = await file.text();
          const project = parseProjectJson(text);
          setFairHeader(project.fairHeader);
          setTolerances(project.tolerances);
          setZoneGrid(project.zoneGrid);
          setBalloonStyle(project.balloonStyle);
          setBalloons(project.balloons);
          setSelectedId(project.balloons[0]?.id ?? null);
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

      if (
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)
      ) {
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
    [loadBytesIntoViewer, notify]
  );

  const swapPdfRevision = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await loadBytesIntoViewer(bytes, file.name, { preserveBalloons: true });
      } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
        setIsLoadingDoc(true);
        try {
          const bytes = await wrapImageFileAsPdf(file);
          await loadBytesIntoViewer(bytes, file.name, { preserveBalloons: true });
        } catch (err) {
          notify(
            err instanceof Error ? err.message : 'Unable to wrap image revision.',
            'error'
          );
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

  const loadProjectJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const project = parseProjectJson(text);
        setFairHeader(project.fairHeader);
        setTolerances(project.tolerances);
        setZoneGrid(project.zoneGrid);
        setBalloonStyle(project.balloonStyle);
        setBalloons(project.balloons);
        setSelectedId(project.balloons[0]?.id ?? null);
        notify(
          `Imported "${file.name}" (${project.balloons.length} characteristics).`,
          'success'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not parse .balloon.json file.', 'error');
      }
    },
    [notify]
  );

  const addManualBalloon = useCallback(
    (nx: number, ny: number) => {
      const x = clamp01(nx);
      const y = clamp01(ny);
      const id = makeId();
      setBalloons((prev) => {
        const charNo = nextSequentialCharNo(prev);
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
      setSelectedId(id);
    },
    [currentPage, tolerances.units, zoneGrid]
  );

  const addCapturedBalloon = useCallback(
    (box: NormalizedRect, rawText: string, source: BalloonSource) => {
      const pos = suggestBalloonPositionForBox(box);
      const parsed = parseDimensionCallout(rawText, tolerances);
      const id = makeId();

      // Zone is computed from the capture box center (where the callout actually sits)
      const boxCenterX = box.x + box.w / 2;
      const boxCenterY = box.y + box.h / 2;

      setBalloons((prev) => {
        const charNo = nextSequentialCharNo(prev);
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
      setSelectedId(id);
    },
    [currentPage, tolerances, zoneGrid]
  );

  const moveBalloon = useCallback(
    (id: string, nx: number, ny: number) => {
      const x = clamp01(nx);
      const y = clamp01(ny);
      setBalloons((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          // If no capture box exists, moving the balloon updates its reference zone
          const refLocation = b.box
            ? b.refLocation
            : computeDrawingZone(x, y, b.page, zoneGrid);
          return { ...b, x, y, refLocation };
        })
      );
    },
    [zoneGrid]
  );

  const updateBalloonField = useCallback(
    <K extends keyof BalloonItem>(id: string, field: K, value: BalloonItem[K]) => {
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
    []
  );

  const deleteBalloon = useCallback((id: string) => {
    setBalloons((prev) => prev.filter((b) => b.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
  }, []);

  const renumberBalloons = useCallback(() => {
    setBalloons((prev) =>
      prev.map((b, idx) => ({
        ...b,
        charNo: String(idx + 1),
      }))
    );
    notify('Characteristics renumbered 1 through N.', 'info');
  }, [notify]);

  const selectBalloonAndFocusPage = useCallback(
    (id: string) => {
      setSelectedId(id);
      const target = balloons.find((b) => b.id === id);
      if (target && target.page !== currentPage && target.page <= pageCount) {
        setCurrentPage(target.page);
      }
    },
    [balloons, currentPage, pageCount]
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

    // Project Data
    fairHeader,
    setFairHeader,
    tolerances,
    setTolerances,
    setUnitPreference,
    zoneGrid,
    setZoneGrid,
    balloonStyle,
    setBalloonStyle,
    balloons,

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
    setSelectedId,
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
    updateBalloonField,
    deleteBalloon,
    renumberBalloons,
  };
}
