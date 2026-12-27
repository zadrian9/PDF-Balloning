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
  type BulkBalloonPatch,
  type DistributionKind,
  type ExportBrandingConfig,
  type FairForm1Data,
  type FairForm2Data,
  type FairHeader,
  type NormalizedPoint,
  type NormalizedRect,
  type NumberingConfig,
  type OcrRotation,
  type PrintUnitMode,
  type ProjectFileV1,
  type RecentSessionSummary,
  type RevisionCloud,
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
  rotateNormalizedPoint,
  rotateNormalizedRect,
  suggestBalloonPositionForBox,
} from '../utils/coordinateMath';
import { mergeCmmRowsIntoBalloons, parseCmmResultsCsv } from '../utils/cmmImport';
import {
  convertBalloonItemUnits,
  detectPrintUnitsFromText,
  getDefaultDecimalTableForUnits,
  parseDimensionCallout,
  recalculateMinMax,
} from '../utils/dimensionParser';
import {
  disposePdfDocument,
  extractFullPageVectorText,
  generateSampleEngineeringPdf,
  loadPdfDocument,
  rotatePdfPageBytes,
  wrapImageFileAsPdf,
  type PdfDocumentProxy,
} from '../utils/pdfEngine';
import {
  clearAllSessionsFromIndexedDb,
  clearDirectoryHandleFromIndexedDb,
  deleteSessionFromFolder,
  deleteSessionFromIndexedDb,
  hasCompletedStorageSetup,
  isDirectoryPickerSupported,
  listAllStoredSessionRecords,
  listRecentSessions,
  loadDirectoryHandleFromIndexedDb,
  loadSavedExportBranding,
  loadSessionFromIndexedDb,
  loadStorageMode,
  markStorageSetupDone,
  mergeImportedProject,
  parseProjectJson,
  readSessionsFromFolder,
  reconcileSessionsByTimestamp,
  sanitizeExportBranding,
  saveDirectoryHandleToIndexedDb,
  saveExportBrandingToStorage,
  saveSessionToIndexedDb,
  saveStorageMode,
  STORAGE_SYNC_CHANNEL,
  writeSessionToFolder,
  type FileSystemDirectoryHandleLike,
  type StorageMode,
} from './persistence';
import {
  BUILT_IN_BALLOON_PRESETS,
  loadCustomStylePresets,
  saveCustomStylePresets,
} from '../utils/stylePresets';
import {
  applyTitleBlockToFairData,
  extractTitleBlockMetadata,
} from '../utils/titleBlockExtractor';

export interface ToastNotice {
  id: number;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'cached-disconnected';
export type PersistenceStatus = 'persisted' | 'best-effort' | 'unavailable';

export interface StorageEstimateInfo {
  usage: number;
  quota: number;
  supported: boolean;
}

interface HistorySnapshot {
  balloons: BalloonItem[];
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  revisionClouds: RevisionCloud[];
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
  const [exportBranding, setExportBrandingState] = useState<ExportBrandingConfig>(() =>
    loadSavedExportBranding()
  );
  const [numbering, setNumbering] = useState<NumberingConfig>(DEFAULT_NUMBERING_CONFIG);
  const [balloons, setBalloons] = useState<BalloonItem[]>([]);
  const [revisionClouds, setRevisionClouds] = useState<RevisionCloud[]>([]);

  const setExportBranding = useCallback((next: ExportBrandingConfig) => {
    const clean = sanitizeExportBranding(next);
    setExportBrandingState(clean);
    saveExportBrandingToStorage(clean);
  }, []);

  // Undo / Redo History (80 steps)
  const pastRef = useRef<HistorySnapshot[]>([]);
  const futureRef = useRef<HistorySnapshot[]>([]);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  // Latest state refs for synchronous history capture
  const balloonsRef = useRef(balloons);
  balloonsRef.current = balloons;
  const fairHeaderRef = useRef(fairHeader);
  fairHeaderRef.current = fairHeader;
  const fairForm1Ref = useRef(fairForm1);
  fairForm1Ref.current = fairForm1;
  const fairForm2Ref = useRef(fairForm2);
  fairForm2Ref.current = fairForm2;
  const revisionCloudsRef = useRef(revisionClouds);
  revisionCloudsRef.current = revisionClouds;

  // IndexedDB crash recovery, Direct Local Folder & storage meter
  const [recentSessions, setRecentSessions] = useState<RecentSessionSummary[]>([]);
  const [resumeCandidate, setResumeCandidate] = useState<RecentSessionSummary | null>(null);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>(() => loadStorageMode());
  const [folderName, setFolderName] = useState<string | null>(null);
  const [folderNeedsReconnect, setFolderNeedsReconnect] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [storageEstimate, setStorageEstimate] = useState<StorageEstimateInfo>({
    usage: 0,
    quota: 0,
    supported: typeof navigator !== 'undefined' && Boolean(navigator.storage?.estimate),
  });
  const [currentProjectBytes, setCurrentProjectBytes] = useState<number>(0);
  const [persistenceStatus, setPersistenceStatus] = useState<PersistenceStatus>('unavailable');
  const [needsStorageSetup, setNeedsStorageSetup] = useState<boolean>(
    () => !hasCompletedStorageSetup()
  );
  const [pendingProjectImport, setPendingProjectImport] = useState<{
    sourceLabel: string;
    project: ProjectFileV1;
  } | null>(null);
  const dirHandleRef = useRef<FileSystemDirectoryHandleLike | null>(null);
  const lastFocusSyncRef = useRef<number>(0);
  const sessionIdRef = useRef<string>(sessionId);
  sessionIdRef.current = sessionId;
  const hasDocumentRef = useRef<boolean>(Boolean(originalPdfBytes));
  hasDocumentRef.current = Boolean(originalPdfBytes);
  const storageModeRef = useRef<StorageMode>(storageMode);
  storageModeRef.current = storageMode;
  const folderNeedsReconnectRef = useRef<boolean>(folderNeedsReconnect);
  folderNeedsReconnectRef.current = folderNeedsReconnect;
  const pendingSaveTimerRef = useRef<number | null>(null);
  const pendingSaveFnRef = useRef<(() => Promise<void>) | null>(null);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);

  // Workspace UX state
  const [tool, setTool] = useState<ToolMode>('box');
  const [ocrRotation, setOcrRotation] = useState<OcrRotation>('auto');
  const [tableMode, setTableMode] = useState<TableMode>('as9102');
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>('vertical');
  const [splitRatio, setSplitRatio] = useState<number>(0.58);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('printballoon.theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedCloudId, setSelectedCloudId] = useState<string | null>(null);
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

  const notify = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, tone, message });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 4200);
  }, []);

  const broadcastSync = useCallback(
    (type: 'sessions-updated' | 'storage-mode-changed') => {
      try {
        syncChannelRef.current?.postMessage({ type });
      } catch {
        // Ignore closed or unsupported BroadcastChannel
      }
    },
    []
  );

  const refreshStorageMetrics = useCallback(
    async (explicitProjectBytes?: number) => {
      if (typeof explicitProjectBytes === 'number') {
        setCurrentProjectBytes(explicitProjectBytes);
      } else if (originalPdfBytes) {
        const jsonBytes = new Blob([
          JSON.stringify({
            version: 1,
            fileName,
            fairHeader,
            fairForm1,
            fairForm2,
            shopTemplate,
            tolerances,
            zoneGrid,
            balloonStyle,
            exportBranding,
            numbering,
            balloons,
            revisionClouds,
          }),
        ]).size;
        setCurrentProjectBytes(jsonBytes + originalPdfBytes.byteLength);
      } else {
        setCurrentProjectBytes(0);
      }

      if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
        try {
          const est = await navigator.storage.estimate();
          setStorageEstimate({
            usage: typeof est.usage === 'number' && Number.isFinite(est.usage) ? est.usage : 0,
            quota: typeof est.quota === 'number' && Number.isFinite(est.quota) ? est.quota : 0,
            supported: true,
          });
        } catch {
          setStorageEstimate({ usage: 0, quota: 0, supported: false });
        }
      } else {
        setStorageEstimate({ usage: 0, quota: 0, supported: false });
      }
    },
    [
      balloonStyle,
      balloons,
      exportBranding,
      fairForm1,
      fairForm2,
      fairHeader,
      fileName,
      numbering,
      originalPdfBytes,
      revisionClouds,
      shopTemplate,
      tolerances,
      zoneGrid,
    ]
  );

  const refreshPersistenceStatus = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      !navigator.storage.persisted ||
      !navigator.storage.persist
    ) {
      setPersistenceStatus('unavailable');
      return;
    }
    try {
      const persisted = await navigator.storage.persisted();
      setPersistenceStatus(persisted ? 'persisted' : 'best-effort');
    } catch {
      setPersistenceStatus('unavailable');
    }
  }, []);

  const fallbackToBrowserFromStaleFolder = useCallback(async () => {
    dirHandleRef.current = null;
    setFolderName(null);
    setFolderNeedsReconnect(false);
    setStorageMode('browser');
    saveStorageMode('browser');
    setSaveStatus('saved');
    await clearDirectoryHandleFromIndexedDb();
    broadcastSync('storage-mode-changed');
    notify(
      'Linked local folder could not be found (moved or deleted). Switched back to Browser Cache.',
      'warning'
    );
  }, [broadcastSync, notify]);

  // Load recent sessions, persistence status, storage metrics & folder handle on boot
  useEffect(() => {
    let active = true;
    void refreshPersistenceStatus();
    void refreshStorageMetrics();

    listRecentSessions().then((list) => {
      if (!active) return;
      setRecentSessions(list);
      if (list.length > 0) {
        setResumeCandidate(list[0]);
      }
    });

    if (loadStorageMode() === 'folder') {
      void loadDirectoryHandleFromIndexedDb().then(async (handle) => {
        if (!active) return;
        if (!handle) {
          setStorageMode('browser');
          saveStorageMode('browser');
          return;
        }
        dirHandleRef.current = handle;
        setFolderName(handle.name);
        try {
          const perm = handle.queryPermission
            ? await handle.queryPermission({ mode: 'readwrite' })
            : 'granted';
          if (!active) return;
          if (perm === 'granted') {
            setFolderNeedsReconnect(false);
            setSaveStatus('saved');
          } else {
            setFolderNeedsReconnect(true);
            setSaveStatus('cached-disconnected');
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotFoundError') {
            await fallbackToBrowserFromStaleFolder();
          } else {
            setFolderNeedsReconnect(true);
            setSaveStatus('cached-disconnected');
          }
        }
      });
    }

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Multi-tab sync via BroadcastChannel
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(STORAGE_SYNC_CHANNEL);
    syncChannelRef.current = ch;
    ch.onmessage = (ev: MessageEvent<{ type?: string }>) => {
      if (ev.data?.type === 'sessions-updated') {
        void listRecentSessions().then((list) => setRecentSessions(list));
      } else if (ev.data?.type === 'storage-mode-changed') {
        const nextMode = loadStorageMode();
        setStorageMode(nextMode);
        if (nextMode === 'browser') {
          dirHandleRef.current = null;
          setFolderName(null);
          setFolderNeedsReconnect(false);
        }
      }
    };
    return () => {
      ch.close();
      if (syncChannelRef.current === ch) {
        syncChannelRef.current = null;
      }
    };
  }, []);

  // Debounced (~300ms) IndexedDB + optional Direct Local Folder auto-save with lifecycle flush
  useEffect(() => {
    if (!originalPdfBytes || !fileName) return;

    const executeSave = async () => {
      setSaveStatus('saving');
      const savedAt = new Date().toISOString();
      const project = {
        version: 1 as const,
        savedAt,
        fileName,
        fairHeader,
        fairForm1,
        fairForm2,
        shopTemplate,
        tolerances,
        zoneGrid,
        balloonStyle,
        exportBranding,
        numbering,
        balloons,
        revisionClouds,
      };
      const record = {
        id: sessionId,
        fileName,
        savedAt,
        currentPage,
        pageCount,
        balloonCount: balloons.length,
        partNumber: fairHeader.partNumber,
        pdfBytes: originalPdfBytes,
        project,
      };

      try {
        await saveSessionToIndexedDb(record);
      } catch (err) {
        if (
          err instanceof DOMException &&
          (err.name === 'QuotaExceededError' || err.code === 22)
        ) {
          notify(
            'Browser storage quota exceeded! Export your project (.balloon.json) or clear old recent drawings in Settings.',
            'error'
          );
        }
      }

      let wroteFolder = false;
      if (
        storageModeRef.current === 'folder' &&
        dirHandleRef.current &&
        !folderNeedsReconnectRef.current
      ) {
        try {
          await writeSessionToFolder(dirHandleRef.current, record);
          wroteFolder = true;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotFoundError') {
            await fallbackToBrowserFromStaleFolder();
          } else {
            setFolderNeedsReconnect(true);
            setSaveStatus('cached-disconnected');
          }
        }
      }

      setLastAutoSavedAt(savedAt);
      if (storageModeRef.current === 'folder' && !wroteFolder) {
        setSaveStatus('cached-disconnected');
      } else {
        setSaveStatus('saved');
      }

      const projectSize =
        new Blob([JSON.stringify(project)]).size + originalPdfBytes.byteLength;
      await refreshStorageMetrics(projectSize);

      const list = await listRecentSessions();
      setRecentSessions(list);
      broadcastSync('sessions-updated');
    };

    pendingSaveFnRef.current = executeSave;
    const timer = window.setTimeout(() => {
      pendingSaveTimerRef.current = null;
      const fn = pendingSaveFnRef.current;
      pendingSaveFnRef.current = null;
      if (fn) void fn();
    }, 350);
    pendingSaveTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (pendingSaveTimerRef.current === timer) {
        pendingSaveTimerRef.current = null;
      }
    };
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
    exportBranding,
    numbering,
    balloons,
    revisionClouds,
    broadcastSync,
    fallbackToBrowserFromStaleFolder,
    notify,
    refreshStorageMetrics,
  ]);

  // Flush pending debounced save on tab hide or page unload
  useEffect(() => {
    const flushPendingSave = () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }
      const fn = pendingSaveFnRef.current;
      pendingSaveFnRef.current = null;
      if (fn) {
        void fn();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', flushPendingSave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', flushPendingSave);
    };
  }, []);

  // Re-scan linked Direct Local Folder on window.focus for externally synced edits
  useEffect(() => {
    const handleFocus = async () => {
      if (storageModeRef.current !== 'folder' || folderNeedsReconnectRef.current) return;
      if (pendingSaveTimerRef.current !== null) return;
      const handle = dirHandleRef.current;
      if (!handle) return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 5000) return;
      lastFocusSyncRef.current = now;
      try {
        const perm = handle.queryPermission
          ? await handle.queryPermission({ mode: 'readwrite' })
          : 'granted';
        if (perm !== 'granted') {
          setFolderNeedsReconnect(true);
          setSaveStatus('cached-disconnected');
          return;
        }
        const [localRecords, folderRecords] = await Promise.all([
          listAllStoredSessionRecords(),
          readSessionsFromFolder(handle),
        ]);
        const { toWriteToLocal } = reconcileSessionsByTimestamp(localRecords, folderRecords);
        if (toWriteToLocal.length > 0) {
          let activeSessionConflict = false;
          let syncedOthers = 0;
          for (const rec of toWriteToLocal) {
            if (hasDocumentRef.current && rec.id === sessionIdRef.current) {
              activeSessionConflict = true;
              continue;
            }
            await saveSessionToIndexedDb(rec);
            syncedOthers += 1;
          }
          if (syncedOthers > 0) {
            const list = await listRecentSessions();
            setRecentSessions(list);
            await refreshStorageMetrics();
            broadcastSync('sessions-updated');
          }
          if (activeSessionConflict) {
            notify(
              `External update detected for the open drawing in "${handle.name}". Use Reload from Folder in Settings to load it.`,
              'warning'
            );
          } else if (syncedOthers > 0) {
            notify(
              `Synced ${syncedOthers} updated drawing(s) from "${handle.name}".`,
              'info'
            );
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotFoundError') {
          await fallbackToBrowserFromStaleFolder();
        }
      }
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [broadcastSync, fallbackToBrowserFromStaleFolder, notify, refreshStorageMetrics]);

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
      fairForm1: fairForm1Ref.current,
      fairForm2: fairForm2Ref.current,
      revisionClouds: revisionCloudsRef.current,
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
      fairForm1: fairForm1Ref.current,
      fairForm2: fairForm2Ref.current,
      revisionClouds: revisionCloudsRef.current,
    });
    setBalloons(prev.balloons);
    setFairHeader(prev.fairHeader);
    setFairForm1(prev.fairForm1);
    setFairForm2(prev.fairForm2);
    setRevisionClouds(prev.revisionClouds);
    setSelectedIds((ids) => ids.filter((id) => prev.balloons.some((b) => b.id === id)));
    setSelectedCloudId((cid) =>
      cid && prev.revisionClouds.some((c) => c.id === cid) ? cid : null
    );
    syncHistoryMeta();
  }, [syncHistoryMeta]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push({
      balloons: balloonsRef.current,
      fairHeader: fairHeaderRef.current,
      fairForm1: fairForm1Ref.current,
      fairForm2: fairForm2Ref.current,
      revisionClouds: revisionCloudsRef.current,
    });
    setBalloons(next.balloons);
    setFairHeader(next.fairHeader);
    setFairForm1(next.fairForm1);
    setFairForm2(next.fairForm2);
    setRevisionClouds(next.revisionClouds);
    setSelectedIds((ids) => ids.filter((id) => next.balloons.some((b) => b.id === id)));
    setSelectedCloudId((cid) =>
      cid && next.revisionClouds.some((c) => c.id === cid) ? cid : null
    );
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
              void disposePdfDocument(oldPrev);
            }
            return pdfDoc;
          });
          setPreviousFileName(fileName);
          setDiffOverlayEnabled(true);
          setPdfDoc(doc);
        } else {
          setPreviousPdfDoc((oldPrev) => {
            if (oldPrev) void disposePdfDocument(oldPrev);
            return null;
          });
          setPreviousFileName('');
          setDiffOverlayEnabled(false);
          setPdfDoc((prev) => {
            if (prev) {
              void disposePdfDocument(prev);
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
            setRevisionClouds((prev) =>
              prev.map((c) => ({
                ...c,
                page: Math.min(c.page, doc.numPages),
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
          setRevisionClouds([]);
          setSelectedIds([]);
          setSelectedCloudId(null);

          const stem = name.replace(/\.[^.]+$/, '');
          const baseHeader: FairHeader = options.defaultHeader
            ? { ...DEFAULT_FAIR_HEADER, ...options.defaultHeader }
            : { ...DEFAULT_FAIR_HEADER };
          const extracted = extractTitleBlockMetadata(page1Text, name);
          const merged = applyTitleBlockToFairData(
            extracted,
            {
              fairHeader: baseHeader,
              fairForm1: DEFAULT_FAIR_FORM_1,
              fairForm2: DEFAULT_FAIR_FORM_2,
            },
            false
          );
          if (!merged.fairHeader.partNumber.trim()) {
            merged.fairHeader.partNumber = stem;
          }
          setFairHeader(merged.fairHeader);
          setFairForm1(merged.fairForm1);
          setFairForm2(merged.fairForm2);

          const tbSummary =
            merged.populatedFields.length > 0
              ? ` · Title block auto-filled (${merged.populatedFields.slice(0, 3).join(', ')})`
              : '';
          notify(
            `Loaded "${name}" (${doc.numPages} ${doc.numPages === 1 ? 'sheet' : 'sheets'}) · ${detection.reason}${tbSummary}`,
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
          setFairForm1({ ...DEFAULT_FAIR_FORM_1, ...(project.fairForm1 ?? {}) });
          setFairForm2({ ...DEFAULT_FAIR_FORM_2, ...(project.fairForm2 ?? {}) });
          setShopTemplate({ ...DEFAULT_SHOP_TEMPLATE, ...(project.shopTemplate ?? {}) });
          setTolerances(project.tolerances);
          setZoneGrid(project.zoneGrid);
          setBalloonStyle(project.balloonStyle);
          if (project.exportBranding) {
            setExportBranding(project.exportBranding);
          }
          setNumbering({ ...DEFAULT_NUMBERING_CONFIG, ...(project.numbering ?? {}) });
          setBalloons(project.balloons);
          setRevisionClouds(project.revisionClouds ?? []);
          setAutoCandidates([]);
          setSelectedIds(project.balloons[0] ? [project.balloons[0].id] : []);
          setSelectedCloudId(null);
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
    [loadBytesIntoViewer, notify, pushHistorySnapshot, setExportBranding]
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
        if (rec.project.exportBranding) {
          setExportBranding(rec.project.exportBranding);
        }
        setNumbering({ ...DEFAULT_NUMBERING_CONFIG, ...(rec.project.numbering ?? {}) });
        setBalloons(rec.project.balloons);
        setRevisionClouds(rec.project.revisionClouds ?? []);
        setSelectedIds(rec.project.balloons[0] ? [rec.project.balloons[0].id] : []);
        setSelectedCloudId(null);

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
    [clearHistory, loadBytesIntoViewer, notify, setExportBranding]
  );

  const removeRecentSession = useCallback(
    async (id: string) => {
      await deleteSessionFromIndexedDb(id);
      if (
        storageModeRef.current === 'folder' &&
        dirHandleRef.current &&
        !folderNeedsReconnectRef.current
      ) {
        try {
          await deleteSessionFromFolder(dirHandleRef.current, id);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotFoundError') {
            await fallbackToBrowserFromStaleFolder();
          }
        }
      }
      const list = await listRecentSessions();
      setRecentSessions(list);
      setResumeCandidate((prev) => (prev?.id === id ? list[0] ?? null : prev));
      await refreshStorageMetrics();
      broadcastSync('sessions-updated');
    },
    [broadcastSync, fallbackToBrowserFromStaleFolder, refreshStorageMetrics]
  );

  const clearRecentSessions = useCallback(async () => {
    await clearAllSessionsFromIndexedDb();
    setRecentSessions([]);
    setResumeCandidate(null);
    await refreshStorageMetrics();
    broadcastSync('sessions-updated');
    notify(
      'Cleared browser IndexedDB cache. Any files saved in a linked Direct Local Folder were untouched.',
      'info'
    );
  }, [broadcastSync, notify, refreshStorageMetrics]);

  const reconcileAndSyncWithFolder = useCallback(
    async (handle: FileSystemDirectoryHandleLike, modeLabel: string) => {
      try {
        const [localRecords, folderRecords] = await Promise.all([
          listAllStoredSessionRecords(),
          readSessionsFromFolder(handle),
        ]);
        const { toWriteToFolder, toWriteToLocal } = reconcileSessionsByTimestamp(
          localRecords,
          folderRecords
        );
        for (const rec of toWriteToLocal) {
          await saveSessionToIndexedDb(rec);
        }
        for (const rec of toWriteToFolder) {
          await writeSessionToFolder(handle, rec);
        }
        const list = await listRecentSessions();
        setRecentSessions(list);
        await refreshStorageMetrics();
        broadcastSync('sessions-updated');
        notify(
          `${modeLabel}: synced ${toWriteToLocal.length} from folder and ${toWriteToFolder.length} to folder.`,
          'success'
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotFoundError') {
          await fallbackToBrowserFromStaleFolder();
        } else {
          notify(
            err instanceof Error ? err.message : 'Unable to sync with local folder.',
            'error'
          );
        }
      }
    },
    [broadcastSync, fallbackToBrowserFromStaleFolder, notify, refreshStorageMetrics]
  );

  const chooseLocalFolder = useCallback(async () => {
    if (!isDirectoryPickerSupported()) {
      notify(
        'Direct Local Folder requires Chrome or Edge desktop. Continuing with Browser Cache (IndexedDB).',
        'warning'
      );
      return;
    }
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
        }
      ).showDirectoryPicker;
      const handle = await picker({ mode: 'readwrite' });
      dirHandleRef.current = handle;
      setFolderName(handle.name);
      setFolderNeedsReconnect(false);
      setStorageMode('folder');
      saveStorageMode('folder');
      markStorageSetupDone();
      setNeedsStorageSetup(false);
      setSaveStatus('saved');
      await saveDirectoryHandleToIndexedDb(handle);
      broadcastSync('storage-mode-changed');
      await reconcileAndSyncWithFolder(handle, `Connected "${handle.name}"`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      notify(
        err instanceof Error ? err.message : 'Could not open local folder.',
        'error'
      );
    }
  }, [broadcastSync, notify, reconcileAndSyncWithFolder]);

  const switchToBrowserCache = useCallback(async () => {
    dirHandleRef.current = null;
    setFolderName(null);
    setFolderNeedsReconnect(false);
    setStorageMode('browser');
    saveStorageMode('browser');
    markStorageSetupDone();
    setNeedsStorageSetup(false);
    setSaveStatus('saved');
    await clearDirectoryHandleFromIndexedDb();
    broadcastSync('storage-mode-changed');
    notify('Switched to Browser Cache (IndexedDB).', 'info');
  }, [broadcastSync, notify]);

  const completeStorageSetupWithBrowser = useCallback(() => {
    saveStorageMode('browser');
    markStorageSetupDone();
    setNeedsStorageSetup(false);
    setStorageMode('browser');
  }, []);

  const completeStorageSetupWithFolder = useCallback(async () => {
    markStorageSetupDone();
    setNeedsStorageSetup(false);
    await chooseLocalFolder();
  }, [chooseLocalFolder]);

  const reconnectLocalFolder = useCallback(async () => {
    const handle = dirHandleRef.current ?? (await loadDirectoryHandleFromIndexedDb());
    if (!handle) {
      await chooseLocalFolder();
      return;
    }
    try {
      const perm = handle.requestPermission
        ? await handle.requestPermission({ mode: 'readwrite' })
        : 'granted';
      if (perm === 'granted') {
        dirHandleRef.current = handle;
        setFolderName(handle.name);
        setFolderNeedsReconnect(false);
        setSaveStatus('saved');
        await reconcileAndSyncWithFolder(handle, `Reconnected "${handle.name}"`);
      } else {
        notify('Folder write permission was not granted. Edits remain cached in IndexedDB.', 'warning');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        await fallbackToBrowserFromStaleFolder();
      } else {
        notify(
          err instanceof Error ? err.message : 'Failed to reconnect local folder.',
          'error'
        );
      }
    }
  }, [chooseLocalFolder, fallbackToBrowserFromStaleFolder, notify, reconcileAndSyncWithFolder]);

  const reloadFromLocalFolder = useCallback(async () => {
    const handle = dirHandleRef.current;
    if (!handle || folderNeedsReconnectRef.current) {
      await reconnectLocalFolder();
      return;
    }
    await reconcileAndSyncWithFolder(handle, `Reloaded "${handle.name}"`);
  }, [reconnectLocalFolder, reconcileAndSyncWithFolder]);

  const requestPersistentStorage = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage?.persist
    ) {
      setPersistenceStatus('unavailable');
      notify('Persistent storage API is unavailable in this browser.', 'warning');
      return;
    }
    try {
      const granted = await navigator.storage.persist();
      await refreshPersistenceStatus();
      if (granted) {
        notify('Offline storage locked — browser will not auto-evict your data.', 'success');
      } else {
        notify(
          'Browser kept best-effort mode. Install as a PWA, bookmark this app, or use Direct Local Folder.',
          'warning'
        );
      }
    } catch {
      notify('Unable to lock offline storage in this browser context.', 'warning');
    }
  }, [notify, refreshPersistenceStatus]);

  const applyParsedProject = useCallback(
    (project: ProjectFileV1, sourceLabel: string, mode: 'replace' | 'merge') => {
      pushHistorySnapshot();
      if (mode === 'merge') {
        const merged = mergeImportedProject(
          balloonsRef.current,
          revisionCloudsRef.current,
          project
        );
        setBalloons(merged.balloons);
        setRevisionClouds(merged.revisionClouds);
        setFairHeader((prev) => ({
          partNumber: prev.partNumber || project.fairHeader.partNumber,
          partName: prev.partName || project.fairHeader.partName,
          serialNumber: prev.serialNumber || project.fairHeader.serialNumber,
          fairIdentifier: prev.fairIdentifier || project.fairHeader.fairIdentifier,
        }));
        setAutoCandidates([]);
        setSelectedCloudId(null);
        notify(
          `Merged "${sourceLabel}" (+${merged.addedBalloons} characteristics, +${merged.addedClouds} clouds).`,
          'success'
        );
        return;
      }

      setFairHeader(project.fairHeader);
      setFairForm1({ ...DEFAULT_FAIR_FORM_1, ...(project.fairForm1 ?? {}) });
      setFairForm2({ ...DEFAULT_FAIR_FORM_2, ...(project.fairForm2 ?? {}) });
      setShopTemplate({ ...DEFAULT_SHOP_TEMPLATE, ...(project.shopTemplate ?? {}) });
      setTolerances(project.tolerances);
      setZoneGrid(project.zoneGrid);
      setBalloonStyle(project.balloonStyle);
      if (project.exportBranding) {
        setExportBranding(project.exportBranding);
      }
      setNumbering({ ...DEFAULT_NUMBERING_CONFIG, ...(project.numbering ?? {}) });
      setBalloons(project.balloons);
      setRevisionClouds(project.revisionClouds ?? []);
      setAutoCandidates([]);
      setSelectedIds(project.balloons[0] ? [project.balloons[0].id] : []);
      setSelectedCloudId(null);
      notify(
        `Imported "${sourceLabel}" (${project.balloons.length} characteristics).`,
        'success'
      );
    },
    [notify, pushHistorySnapshot, setExportBranding]
  );

  const loadProjectJsonText = useCallback(
    (text: string, sourceLabel = 'project.balloon.json') => {
      const project = parseProjectJson(text);
      applyParsedProject(project, sourceLabel, 'replace');
      return project;
    },
    [applyParsedProject]
  );

  const loadProjectJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const project = parseProjectJson(text);
        if (balloonsRef.current.length > 0 || revisionCloudsRef.current.length > 0) {
          setPendingProjectImport({ sourceLabel: file.name, project });
        } else {
          applyParsedProject(project, file.name, 'replace');
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not parse .balloon.json file.', 'error');
      }
    },
    [applyParsedProject, notify]
  );

  const confirmProjectImport = useCallback(
    (mode: 'replace' | 'merge') => {
      if (!pendingProjectImport) return;
      applyParsedProject(pendingProjectImport.project, pendingProjectImport.sourceLabel, mode);
      setPendingProjectImport(null);
    },
    [applyParsedProject, pendingProjectImport]
  );

  const cancelProjectImport = useCallback(() => {
    setPendingProjectImport(null);
  }, []);

  // Selection helpers
  const setSelectedId = useCallback((id: string | null) => {
    setSelectedIds(id ? [id] : []);
    if (id) setSelectedCloudId(null);
  }, []);

  const toggleSelectId = useCallback((id: string) => {
    setSelectedCloudId(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const selectBalloonAndFocusPage = useCallback(
    (id: string, additive = false) => {
      setSelectedCloudId(null);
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
          measuredValues: Array.from({ length: shopTemplate.sampleCount }, () => ''),
        };
        return [...prev, item];
      });
      setSelectedCloudId(null);
      setSelectedIds([id]);
    },
    [currentPage, pushHistorySnapshot, shopTemplate.sampleCount, tolerances.units, zoneGrid]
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
          measuredValues: Array.from({ length: shopTemplate.sampleCount }, () => ''),
        };
        return [...prev, item];
      });
      setSelectedCloudId(null);
      setSelectedIds([id]);
    },
    [currentPage, pushHistorySnapshot, shopTemplate.sampleCount, tolerances, zoneGrid]
  );

  const addProgrammaticBalloon = useCallback(
    (input: {
      x: number;
      y: number;
      page?: number;
      requirement?: string;
      designator?: BalloonItem['designator'];
      tooling?: string;
      results?: string;
      ncrNumber?: string;
      comments?: string;
      deltaStatus?: BalloonItem['deltaStatus'];
      charNo?: string;
    }): BalloonItem => {
      pushHistorySnapshot();
      const x = clamp01(input.x);
      const y = clamp01(input.y);
      const maxPage = Math.max(1, pageCount || 1);
      const targetPage = Math.max(1, Math.min(maxPage, Math.round(input.page ?? currentPage)));
      const id = makeId();
      const reqText = (input.requirement ?? '').trim();
      const parsed = reqText ? parseDimensionCallout(reqText, tolerances) : null;
      const charNo =
        input.charNo?.trim() || String(nextSequentialBaseNumber(balloonsRef.current));
      const initialResult = input.results ?? '';
      const measuredValues = Array.from({ length: shopTemplate.sampleCount }, (_, idx) =>
        idx === 0 ? initialResult : ''
      );

      const item: BalloonItem = {
        id,
        charNo,
        page: targetPage,
        x,
        y,
        source: 'manual',
        deltaStatus: input.deltaStatus ?? '',
        refLocation: computeDrawingZone(x, y, targetPage, zoneGrid),
        designator: input.designator ?? '',
        requirement: parsed ? parsed.requirement : reqText,
        results: initialResult,
        tooling: input.tooling ?? '',
        ncrNumber: input.ncrNumber ?? '',
        comments: input.comments ?? '',
        qty: parsed ? parsed.qty : '1',
        featureType: parsed ? parsed.featureType : 'Linear',
        nominal: parsed ? parsed.nominal : '',
        tolPlus: parsed ? parsed.tolPlus : '',
        tolMinus: parsed ? parsed.tolMinus : '',
        min: parsed ? parsed.min : '',
        max: parsed ? parsed.max : '',
        units: parsed ? parsed.units : tolerances.units,
        inspectionMethod: '',
        measuredValues,
      };

      balloonsRef.current = [...balloonsRef.current, item];
      setBalloons((prev) => [...prev, item]);
      setSelectedCloudId(null);
      setSelectedIds([id]);
      return item;
    },
    [currentPage, pageCount, pushHistorySnapshot, shopTemplate.sampleCount, tolerances, zoneGrid]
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
          const refLocation =
            b.box || b.leaderTarget
              ? b.refLocation
              : computeDrawingZone(x, y, b.page, zoneGrid);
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
          const refLocation =
            b.box || b.leaderTarget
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
          const refLocation =
            b.box || b.leaderTarget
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
          if (field === 'results') {
            const arr = [...(next.measuredValues ?? [])];
            arr[0] = String(value ?? '');
            next.measuredValues = arr;
          }
          return next;
        })
      );
    },
    [pushHistorySnapshot]
  );

  const updateBalloonMeasuredValue = useCallback(
    (id: string, sampleIdx: number, value: string) => {
      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          const arr = [...(b.measuredValues ?? [])];
          while (arr.length <= sampleIdx) arr.push('');
          arr[sampleIdx] = value;
          return {
            ...b,
            measuredValues: arr,
            results: sampleIdx === 0 ? value : b.results,
          };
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
        measuredValues: Array.from({ length: shopTemplate.sampleCount }, () => ''),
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
      setSelectedCloudId(null);
      setSelectedIds([newId]);
      notify(`Added sub-balloon ${subItem.charNo}.`, 'info');
    },
    [notify, numbering.subNumberStyle, pushHistorySnapshot, shopTemplate.sampleCount]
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
        measuredValues: Array.from({ length: shopTemplate.sampleCount }, () => ''),
      };
      const next = [...list];
      next.splice(idx + 1, 0, newItem);
      setBalloons(renumberPreservingGroups(next, numbering.subNumberStyle));
      setSelectedCloudId(null);
      setSelectedIds([newId]);
    },
    [
      addSubBalloon,
      numbering.freezeNumbering,
      numbering.subNumberStyle,
      pushHistorySnapshot,
      shopTemplate.sampleCount,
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

  // Feature 2: On-demand Title-Block Auto-Extractor from loaded PDF
  const extractTitleBlockFromCurrentPdf = useCallback(
    async (overwrite = true) => {
      if (!pdfDoc) {
        notify('Open a PDF drawing first to extract title-block metadata.', 'warning');
        return;
      }
      try {
        const page1Text = await extractFullPageVectorText(pdfDoc, 1);
        if (!page1Text.trim()) {
          notify('No selectable vector text found on Sheet 1 for title-block extraction.', 'warning');
          return;
        }
        const extracted = extractTitleBlockMetadata(page1Text, fileName);
        const merged = applyTitleBlockToFairData(
          extracted,
          {
            fairHeader: fairHeaderRef.current,
            fairForm1: fairForm1Ref.current,
            fairForm2: fairForm2Ref.current,
          },
          overwrite
        );
        if (merged.populatedFields.length === 0) {
          notify('No additional title-block fields were detected on Sheet 1.', 'info');
          return;
        }
        pushHistorySnapshot();
        setFairHeader(merged.fairHeader);
        setFairForm1(merged.fairForm1);
        setFairForm2(merged.fairForm2);
        notify(
          `Auto-filled from title block: ${merged.populatedFields.join(', ')}.`,
          'success'
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to extract title-block metadata.',
          'error'
        );
      }
    },
    [fileName, notify, pdfDoc, pushHistorySnapshot]
  );

  // Feature 3: CMM / Gage CSV Results Import
  const importCmmCsvText = useCallback(
    (rawText: string, sourceLabel = 'CMM CSV') => {
      if (balloonsRef.current.length === 0) {
        notify('Create at least one balloon before importing CMM/gage measurements.', 'warning');
        return {
          matchedCharacteristics: 0,
          importedMeasurements: 0,
          skippedRows: 0,
          suggestedSampleCount: shopTemplate.sampleCount,
        };
      }
      const rows = parseCmmResultsCsv(rawText);
      const summary = mergeCmmRowsIntoBalloons(
        balloonsRef.current,
        rows,
        shopTemplate.sampleCount
      );
      if (summary.matchedCharacteristics === 0) {
        notify(
          `No rows in "${sourceLabel}" matched existing Characteristic Numbers (checked ${rows.length} rows).`,
          'warning'
        );
        return {
          matchedCharacteristics: 0,
          importedMeasurements: 0,
          skippedRows: summary.skippedRows,
          suggestedSampleCount: summary.suggestedSampleCount,
        };
      }
      pushHistorySnapshot();
      setBalloons(summary.updatedBalloons);
      if (summary.suggestedSampleCount > shopTemplate.sampleCount) {
        setShopTemplate((prev) => ({ ...prev, sampleCount: summary.suggestedSampleCount }));
      }
      const skippedNote = summary.skippedRows > 0 ? ` (${summary.skippedRows} unmatched)` : '';
      notify(
        `Imported ${summary.importedMeasurements} reading(s) across ${summary.matchedCharacteristics} characteristic(s)${skippedNote}.`,
        'success'
      );
      return {
        matchedCharacteristics: summary.matchedCharacteristics,
        importedMeasurements: summary.importedMeasurements,
        skippedRows: summary.skippedRows,
        suggestedSampleCount: summary.suggestedSampleCount,
      };
    },
    [notify, pushHistorySnapshot, shopTemplate.sampleCount]
  );

  const importCmmCsvFile = useCallback(
    async (file: File) => {
      try {
        const rawText = await file.text();
        importCmmCsvText(rawText, file.name);
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Failed to parse CMM / gage CSV file.',
          'error'
        );
      }
    },
    [importCmmCsvText, notify]
  );

  // Feature 5: Manual Leader Arrowhead & Revision Cloud Markups
  const setBalloonLeaderTarget = useCallback(
    (id: string, target: NormalizedPoint | undefined) => {
      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          const clampedTarget = target
            ? { x: clamp01(target.x), y: clamp01(target.y) }
            : undefined;
          const refLocation = b.box
            ? b.refLocation
            : clampedTarget
              ? computeDrawingZone(clampedTarget.x, clampedTarget.y, b.page, zoneGrid)
              : computeDrawingZone(b.x, b.y, b.page, zoneGrid);
          return {
            ...b,
            leaderTarget: clampedTarget,
            refLocation,
          };
        })
      );
    },
    [pushHistorySnapshot, zoneGrid]
  );

  const addRevisionCloud = useCallback(
    (rect: NormalizedRect, label?: string, color = '#DC2626') => {
      pushHistorySnapshot();
      const id = makeId('cloud');
      const revTag =
        label !== undefined
          ? label
          : fairForm1Ref.current.drawingRevisionLevel.trim()
            ? `REV ${fairForm1Ref.current.drawingRevisionLevel.trim()}`
            : 'REV';
      const cloud: RevisionCloud = {
        id,
        page: currentPage,
        rect,
        label: revTag,
        color,
      };
      setRevisionClouds((prev) => [...prev, cloud]);
      setSelectedCloudId(id);
      setSelectedIds([]);
      notify(`Added revision cloud (${revTag}).`, 'info');
    },
    [currentPage, notify, pushHistorySnapshot]
  );

  const updateRevisionCloud = useCallback(
    (id: string, patch: Partial<Pick<RevisionCloud, 'label' | 'color' | 'rect'>>) => {
      pushHistorySnapshot();
      setRevisionClouds((prev) =>
        prev.map((c) => (c.id === id ? { ...c, ...patch } : c))
      );
    },
    [pushHistorySnapshot]
  );

  const deleteRevisionCloud = useCallback(
    (id: string) => {
      pushHistorySnapshot();
      setRevisionClouds((prev) => prev.filter((c) => c.id !== id));
      setSelectedCloudId((prev) => (prev === id ? null : prev));
    },
    [pushHistorySnapshot]
  );

  // Feature 6: Inline Requirement Re-parse button
  const reparseBalloonRequirement = useCallback(
    (id: string) => {
      const target = balloonsRef.current.find((b) => b.id === id);
      if (!target) return;
      if (!target.requirement.trim()) {
        notify('Enter a requirement callout before re-parsing.', 'info');
        return;
      }
      pushHistorySnapshot();
      const parsed = parseDimensionCallout(target.requirement, tolerances);
      setBalloons((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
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
      notify(
        `Re-parsed #${target.charNo} → ${parsed.featureType}${parsed.nominal ? ` (${parsed.nominal})` : ''}.`,
        'success'
      );
    },
    [notify, pushHistorySnapshot, tolerances]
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
      if (oldPrev) void disposePdfDocument(oldPrev);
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
      setSelectedCloudId(null);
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

  const rotateCurrentSheet = useCallback(
    async (deltaDeg: 90 | -90) => {
      if (!originalPdfBytes || isLoadingDoc) return;
      const targetPage = currentPage;
      setIsLoadingDoc(true);
      try {
        const { bytes: rotatedBytes, nextRotation } = await rotatePdfPageBytes(
          originalPdfBytes,
          targetPage,
          deltaDeg
        );
        const nextDoc = await loadPdfDocument(rotatedBytes);
        const oldDoc = pdfDoc;
        setOriginalPdfBytes(rotatedBytes);
        setPdfDoc(nextDoc);
        if (oldDoc) void disposePdfDocument(oldDoc);

        setAutoCandidates([]);
        setBalloons((prev) =>
          prev.map((b) => {
            if (b.page !== targetPage) return b;
            const nextPt = rotateNormalizedPoint({ x: b.x, y: b.y }, deltaDeg);
            const nextBox = b.box ? rotateNormalizedRect(b.box, deltaDeg) : undefined;
            const nextLeader = b.leaderTarget
              ? rotateNormalizedPoint(b.leaderTarget, deltaDeg)
              : undefined;
            const zoneAnchor = nextBox
              ? { x: nextBox.x + nextBox.w / 2, y: nextBox.y + nextBox.h / 2 }
              : nextLeader ?? nextPt;
            return {
              ...b,
              x: nextPt.x,
              y: nextPt.y,
              box: nextBox,
              leaderTarget: nextLeader,
              refLocation: computeDrawingZone(zoneAnchor.x, zoneAnchor.y, b.page, zoneGrid),
            };
          })
        );
        setRevisionClouds((prev) =>
          prev.map((c) =>
            c.page === targetPage
              ? { ...c, rect: rotateNormalizedRect(c.rect, deltaDeg) }
              : c
          )
        );
        notify(
          `Rotated Sheet ${targetPage} ${deltaDeg > 0 ? '90° CW' : '90° CCW'} (now ${nextRotation}°).`,
          'info'
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Failed to rotate sheet.',
          'error'
        );
      } finally {
        setIsLoadingDoc(false);
      }
    },
    [currentPage, isLoadingDoc, notify, originalPdfBytes, pdfDoc, zoneGrid]
  );

  const bulkUpdateBalloons = useCallback(
    (ids: string[], patch: BulkBalloonPatch) => {
      if (ids.length === 0) return;

      const validDesignators = new Set(['', 'Critical', 'Major', 'Key', 'Safety', 'Minor']);
      const validDeltas = new Set(['', 'Added', 'Modified', 'Deleted']);

      const cleanPatch: BulkBalloonPatch = {};
      if (patch.designator !== undefined && validDesignators.has(patch.designator)) {
        cleanPatch.designator = patch.designator;
      }
      if (typeof patch.tooling === 'string') {
        cleanPatch.tooling = patch.tooling;
      }
      if (patch.deltaStatus !== undefined && validDeltas.has(patch.deltaStatus)) {
        cleanPatch.deltaStatus = patch.deltaStatus;
      }
      if (typeof patch.comments === 'string') {
        cleanPatch.comments = patch.comments;
      }

      if (Object.keys(cleanPatch).length === 0) return;

      const idSet = new Set(ids);
      const matchingCount = balloonsRef.current.filter((b) => idSet.has(b.id)).length;
      if (matchingCount === 0) return;

      pushHistorySnapshot();
      setBalloons((prev) =>
        prev.map((b) => {
          if (!idSet.has(b.id)) return b;
          return {
            ...b,
            ...cleanPatch,
          };
        })
      );
      notify(
        `Updated ${matchingCount} selected characteristic${matchingCount === 1 ? '' : 's'}.`,
        'success'
      );
    },
    [notify, pushHistorySnapshot]
  );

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
    exportBranding,
    setExportBranding,
    stylePresets: allStylePresets,
    customStylePresets,
    saveCurrentStyleAsPreset,
    deleteCustomStylePreset,
    importCustomStylePresets,
    numbering,
    setNumbering,
    balloons,
    revisionClouds,

    // Undo / Redo
    canUndo: historyMeta.canUndo,
    canRedo: historyMeta.canRedo,
    undo,
    redo,

    // IndexedDB Recovery, Dual Storage, Storage Meter & Persistence Lock
    recentSessions,
    resumeCandidate,
    dismissResumeCandidate: () => setResumeCandidate(null),
    resumeSession,
    removeRecentSession,
    clearRecentSessions,
    lastAutoSavedAt,
    storageMode,
    folderName,
    folderNeedsReconnect,
    saveStatus,
    storageEstimate,
    currentProjectBytes,
    persistenceStatus,
    needsStorageSetup,
    pendingProjectImport,
    directoryPickerSupported: isDirectoryPickerSupported(),
    chooseLocalFolder,
    switchToBrowserCache,
    completeStorageSetupWithBrowser,
    completeStorageSetupWithFolder,
    confirmProjectImport,
    cancelProjectImport,
    reconnectLocalFolder,
    reloadFromLocalFolder,
    requestPersistentStorage,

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
    selectedCloudId,
    setSelectedCloudId,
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
    rotateCurrentSheet,
    loadSampleDrawing,
    loadProjectJsonFile,
    loadProjectJsonText,
    extractTitleBlockFromCurrentPdf,
    importCmmCsvFile,
    importCmmCsvText,
    addManualBalloon,
    addCapturedBalloon,
    addProgrammaticBalloon,
    moveBalloon,
    moveBalloonsByDelta,
    alignSelectedBalloons,
    distributeSelectedBalloons,
    updateBalloonBox,
    setBalloonLeaderTarget,
    addRevisionCloud,
    updateRevisionCloud,
    deleteRevisionCloud,
    applyReReadText,
    reparseBalloonRequirement,
    updateBalloonField,
    updateBalloonMeasuredValue,
    bulkUpdateBalloons,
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
