import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_EXPORT_BRANDING,
  DEFAULT_FAIR_FORM_1,
  DEFAULT_FAIR_FORM_2,
  DEFAULT_FAIR_HEADER,
  DEFAULT_NUMBERING_CONFIG,
  DEFAULT_SHOP_TEMPLATE,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type BalloonStyle,
  type ExportBrandingConfig,
  type FairForm1Data,
  type FairForm2Data,
  type FairHeader,
  type NumberingConfig,
  type ProjectFileV1,
  type RecentSessionSummary,
  type RevisionCloud,
  type ShopTemplateConfig,
  type StoredSessionRecord,
  type ToleranceDefaults,
  type ZoneGridConfig,
} from '../types';
import { triggerFileDownload } from '../utils/exportExcel';

const DB_NAME = 'printballoon_local_db';
const DB_VERSION = 2;
const STORE_SESSIONS = 'sessions';
const STORE_SETTINGS = 'settings';
const DIRECTORY_HANDLE_KEY = 'localFolderHandle';
const MAX_RECENT_SESSIONS = 12;
const BRANDING_STORAGE_KEY = 'printballoon.exportBranding.v1';
const STORAGE_MODE_KEY = 'printballoon.storageMode.v1';
const STORAGE_SETUP_DONE_KEY = 'printballoon.storageSetupDone.v1';
export const STORAGE_SYNC_CHANNEL = 'printballoon.sync.v1';
const MAX_LOGO_DATA_URL_CHARS = 700_000;

export type StorageMode = 'browser' | 'folder';

export interface FileSystemDirectoryHandleLike {
  name: string;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FileSystemDirectoryHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    getFile: () => Promise<File>;
    createWritable: () => Promise<{
      write: (data: string | Uint8Array | Blob) => Promise<void>;
      close: () => Promise<void>;
      abort: () => Promise<void>;
    }>;
  }>;
  removeEntry: (name: string, options?: { recursive?: boolean }) => Promise<void>;
  values: () => AsyncIterable<{
    kind: 'file' | 'directory';
    name: string;
    getFile?: () => Promise<File>;
  }>;
}

/**
 * Validates and sanitizes ExportBrandingConfig — strictly allows PNG/JPEG base64
 * data URLs only (blocking SVG/HTML/javascript: schemes) and clamps opacity/hex.
 */
export function sanitizeExportBranding(raw?: Partial<ExportBrandingConfig> | null): ExportBrandingConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawLogo = typeof src.companyLogoDataUrl === 'string' ? src.companyLogoDataUrl.trim() : '';
  const isSafeLogo =
    rawLogo.length <= MAX_LOGO_DATA_URL_CHARS &&
    /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(rawLogo);

  const rawColor = typeof src.watermarkColor === 'string' ? src.watermarkColor.trim() : '';
  const watermarkColor = /^#[0-9a-fA-F]{6}$/.test(rawColor)
    ? rawColor
    : DEFAULT_EXPORT_BRANDING.watermarkColor;

  const rawOpacity =
    typeof src.watermarkOpacity === 'number' && Number.isFinite(src.watermarkOpacity)
      ? src.watermarkOpacity
      : DEFAULT_EXPORT_BRANDING.watermarkOpacity;

  return {
    companyLogoDataUrl: isSafeLogo ? rawLogo : '',
    headerNote: typeof src.headerNote === 'string' ? src.headerNote.slice(0, 160) : '',
    watermarkEnabled: Boolean(src.watermarkEnabled),
    watermarkText:
      typeof src.watermarkText === 'string'
        ? src.watermarkText.slice(0, 80)
        : DEFAULT_EXPORT_BRANDING.watermarkText,
    watermarkOpacity: Math.max(0.05, Math.min(0.35, rawOpacity)),
    watermarkColor,
    watermarkApplyToBalloonedPdf:
      typeof src.watermarkApplyToBalloonedPdf === 'boolean'
        ? src.watermarkApplyToBalloonedPdf
        : DEFAULT_EXPORT_BRANDING.watermarkApplyToBalloonedPdf,
    watermarkApplyToFairReport:
      typeof src.watermarkApplyToFairReport === 'boolean'
        ? src.watermarkApplyToFairReport
        : DEFAULT_EXPORT_BRANDING.watermarkApplyToFairReport,
  };
}

export function loadSavedExportBranding(): ExportBrandingConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_EXPORT_BRANDING };
  try {
    const raw = window.localStorage.getItem(BRANDING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EXPORT_BRANDING };
    return sanitizeExportBranding(JSON.parse(raw) as Partial<ExportBrandingConfig>);
  } catch {
    return { ...DEFAULT_EXPORT_BRANDING };
  }
}

export function saveExportBrandingToStorage(branding: ExportBrandingConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(sanitizeExportBranding(branding)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function serializeProjectJson(params: {
  fileName: string;
  fairHeader: FairHeader;
  fairForm1?: FairForm1Data;
  fairForm2?: FairForm2Data;
  shopTemplate?: ShopTemplateConfig;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  exportBranding?: ExportBrandingConfig;
  numbering?: NumberingConfig;
  balloons: BalloonItem[];
  revisionClouds?: RevisionCloud[];
}): string {
  const payload: ProjectFileV1 = {
    version: 1,
    savedAt: new Date().toISOString(),
    fileName: params.fileName,
    fairHeader: params.fairHeader,
    fairForm1: params.fairForm1 ?? DEFAULT_FAIR_FORM_1,
    fairForm2: params.fairForm2 ?? DEFAULT_FAIR_FORM_2,
    shopTemplate: params.shopTemplate ?? DEFAULT_SHOP_TEMPLATE,
    tolerances: params.tolerances,
    zoneGrid: params.zoneGrid,
    balloonStyle: params.balloonStyle,
    exportBranding: sanitizeExportBranding(params.exportBranding ?? DEFAULT_EXPORT_BRANDING),
    numbering: params.numbering ?? DEFAULT_NUMBERING_CONFIG,
    balloons: params.balloons,
    revisionClouds: params.revisionClouds ?? [],
  };
  return JSON.stringify(payload, null, 2);
}

export function parseProjectJson(rawText: string): ProjectFileV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid project file: could not parse JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid project file format.');
  }

  const obj = parsed as Partial<ProjectFileV1>;
  if (!Array.isArray(obj.balloons)) {
    throw new Error('Invalid project file: missing balloons array.');
  }

  const clampNorm = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
  const safeHex = (v: unknown, fallback: string): string =>
    typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fallback;

  const normalizedBalloons: BalloonItem[] = obj.balloons
    .filter((item): item is BalloonItem => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `b-${Date.now()}-${idx}`,
      charNo: typeof item.charNo === 'string' ? item.charNo : String(idx + 1),
      groupId: typeof item.groupId === 'string' ? item.groupId : undefined,
      page:
        typeof item.page === 'number' && Number.isFinite(item.page) && item.page >= 1
          ? Math.floor(item.page)
          : 1,
      x: clampNorm(item.x, 0.5),
      y: clampNorm(item.y, 0.5),
      box:
        item.box &&
        typeof item.box.x === 'number' &&
        Number.isFinite(item.box.x) &&
        typeof item.box.y === 'number' &&
        Number.isFinite(item.box.y) &&
        typeof item.box.w === 'number' &&
        Number.isFinite(item.box.w) &&
        typeof item.box.h === 'number' &&
        Number.isFinite(item.box.h)
          ? {
              x: clampNorm(item.box.x, 0),
              y: clampNorm(item.box.y, 0),
              w: clampNorm(item.box.w, 0.05),
              h: clampNorm(item.box.h, 0.03),
            }
          : undefined,
      leaderTarget:
        item.leaderTarget &&
        typeof item.leaderTarget.x === 'number' &&
        Number.isFinite(item.leaderTarget.x) &&
        typeof item.leaderTarget.y === 'number' &&
        Number.isFinite(item.leaderTarget.y)
          ? { x: clampNorm(item.leaderTarget.x, 0.5), y: clampNorm(item.leaderTarget.y, 0.5) }
          : undefined,
      source: item.source ?? 'manual',
      deltaStatus:
        item.deltaStatus === 'Added' ||
        item.deltaStatus === 'Modified' ||
        item.deltaStatus === 'Deleted'
          ? item.deltaStatus
          : '',
      refLocation: typeof item.refLocation === 'string' ? item.refLocation : '',
      designator: item.designator ?? '',
      requirement: typeof item.requirement === 'string' ? item.requirement : '',
      results: typeof item.results === 'string' ? item.results : '',
      tooling: typeof item.tooling === 'string' ? item.tooling : '',
      ncrNumber: typeof item.ncrNumber === 'string' ? item.ncrNumber : '',
      comments: typeof item.comments === 'string' ? item.comments : '',
      qty: typeof item.qty === 'string' ? item.qty : '1',
      featureType: item.featureType ?? 'Note',
      nominal: typeof item.nominal === 'string' ? item.nominal : '',
      tolPlus: typeof item.tolPlus === 'string' ? item.tolPlus : '',
      tolMinus: typeof item.tolMinus === 'string' ? item.tolMinus : '',
      min: typeof item.min === 'string' ? item.min : '',
      max: typeof item.max === 'string' ? item.max : '',
      units: item.units ?? '',
      inspectionMethod: typeof item.inspectionMethod === 'string' ? item.inspectionMethod : '',
      measuredValues: Array.isArray(item.measuredValues)
        ? item.measuredValues.map((v) => (v == null ? '' : String(v)))
        : [],
    }));

  const rawStyle: Partial<BalloonStyle> =
    obj.balloonStyle && typeof obj.balloonStyle === 'object' ? obj.balloonStyle : {};
  const sanitizedStyle: BalloonStyle = {
    ...DEFAULT_BALLOON_STYLE,
    shape:
      rawStyle.shape === 'circle' ||
      rawStyle.shape === 'hexagon' ||
      rawStyle.shape === 'square' ||
      rawStyle.shape === 'flag'
        ? rawStyle.shape
        : DEFAULT_BALLOON_STYLE.shape,
    strokeColor: safeHex(rawStyle.strokeColor, DEFAULT_BALLOON_STYLE.strokeColor),
    fillColor: safeHex(rawStyle.fillColor, DEFAULT_BALLOON_STYLE.fillColor),
    textColor: safeHex(rawStyle.textColor, DEFAULT_BALLOON_STYLE.textColor),
    fillOpacity:
      typeof rawStyle.fillOpacity === 'number' && Number.isFinite(rawStyle.fillOpacity)
        ? Math.max(0.1, Math.min(1, rawStyle.fillOpacity))
        : DEFAULT_BALLOON_STYLE.fillOpacity,
    radiusPx:
      typeof rawStyle.radiusPx === 'number' && Number.isFinite(rawStyle.radiusPx)
        ? Math.max(8, Math.min(24, rawStyle.radiusPx))
        : DEFAULT_BALLOON_STYLE.radiusPx,
    fontScale:
      typeof rawStyle.fontScale === 'number' && Number.isFinite(rawStyle.fontScale)
        ? Math.max(0.6, Math.min(1.5, rawStyle.fontScale))
        : DEFAULT_BALLOON_STYLE.fontScale,
    leaderStyle:
      rawStyle.leaderStyle === 'none' ||
      rawStyle.leaderStyle === 'line' ||
      rawStyle.leaderStyle === 'arrow'
        ? rawStyle.leaderStyle
        : DEFAULT_BALLOON_STYLE.leaderStyle,
    showCaptureBoxes:
      typeof rawStyle.showCaptureBoxes === 'boolean'
        ? rawStyle.showCaptureBoxes
        : DEFAULT_BALLOON_STYLE.showCaptureBoxes,
  };

  const rawForm1: Partial<FairForm1Data> =
    obj.fairForm1 && typeof obj.fairForm1 === 'object' ? obj.fairForm1 : {};
  const sanitizedSubAssemblies = Array.isArray(rawForm1.subAssemblies)
    ? (rawForm1.subAssemblies as unknown[])
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s, idx) => ({
          id: typeof s.id === 'string' && s.id ? s.id : `sub-${idx}`,
          partNumber: typeof s.partNumber === 'string' ? s.partNumber : '',
          partName: typeof s.partName === 'string' ? s.partName : '',
          partType:
            s.partType === 'Detail' || s.partType === 'Sub-Assembly'
              ? (s.partType as 'Detail' | 'Sub-Assembly')
              : ('Detail' as const),
          supplier: typeof s.supplier === 'string' ? s.supplier : '',
          fairIdentifier: typeof s.fairIdentifier === 'string' ? s.fairIdentifier : '',
        }))
    : [];

  const rawForm2: Partial<FairForm2Data> =
    obj.fairForm2 && typeof obj.fairForm2 === 'object' ? obj.fairForm2 : {};
  const sanitizedForm2Items = Array.isArray(rawForm2.items)
    ? (rawForm2.items as unknown[])
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it, idx) => ({
          id: typeof it.id === 'string' && it.id ? it.id : `f2-${idx}`,
          category:
            it.category === 'Material' ||
            it.category === 'Special Process' ||
            it.category === 'Functional Test'
              ? (it.category as 'Material' | 'Special Process' | 'Functional Test')
              : ('Material' as const),
          name: typeof it.name === 'string' ? it.name : '',
          specification: typeof it.specification === 'string' ? it.specification : '',
          code: typeof it.code === 'string' ? it.code : '',
          supplier: typeof it.supplier === 'string' ? it.supplier : '',
          customerApproval:
            it.customerApproval === 'Yes' ||
            it.customerApproval === 'No' ||
            it.customerApproval === 'N/A'
              ? (it.customerApproval as 'Yes' | 'No' | 'N/A')
              : ('N/A' as const),
          certNumber: typeof it.certNumber === 'string' ? it.certNumber : '',
          functionalTestNo: typeof it.functionalTestNo === 'string' ? it.functionalTestNo : '',
          acceptanceReportNo:
            typeof it.acceptanceReportNo === 'string' ? it.acceptanceReportNo : '',
          comments: typeof it.comments === 'string' ? it.comments : '',
        }))
    : [];

  const rawShop =
    obj.shopTemplate && typeof obj.shopTemplate === 'object' ? obj.shopTemplate : null;
  const sanitizedShopCols =
    rawShop && Array.isArray(rawShop.columns)
      ? rawShop.columns.filter(
          (col): col is (typeof DEFAULT_SHOP_TEMPLATE.columns)[number] =>
            Boolean(
              col &&
                typeof col === 'object' &&
                typeof col.key === 'string' &&
                typeof col.label === 'string' &&
                typeof col.visible === 'boolean'
            )
        )
      : [];

  const rawZone: Partial<ZoneGridConfig> =
    obj.zoneGrid && typeof obj.zoneGrid === 'object' ? obj.zoneGrid : {};
  const rawZoneCols = Array.isArray(rawZone.cols)
    ? rawZone.cols.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  const rawZoneRows = Array.isArray(rawZone.rows)
    ? rawZone.rows.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    : [];
  const rawMargins: Partial<ZoneGridConfig['margins']> =
    rawZone.margins && typeof rawZone.margins === 'object' ? rawZone.margins : {};
  const clampMargin = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(0.25, v)) : fallback;

  const rawTol: Partial<ToleranceDefaults> =
    obj.tolerances && typeof obj.tolerances === 'object' ? obj.tolerances : {};
  const rawDecimal: Partial<ToleranceDefaults['decimal']> =
    rawTol.decimal && typeof rawTol.decimal === 'object' ? rawTol.decimal : {};

  return {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    fileName: typeof obj.fileName === 'string' ? obj.fileName : '',
    fairHeader: {
      ...DEFAULT_FAIR_HEADER,
      ...(obj.fairHeader && typeof obj.fairHeader === 'object' ? obj.fairHeader : {}),
    },
    fairForm1: {
      ...DEFAULT_FAIR_FORM_1,
      ...rawForm1,
      subAssemblies: sanitizedSubAssemblies,
    },
    fairForm2: {
      ...DEFAULT_FAIR_FORM_2,
      ...rawForm2,
      items: sanitizedForm2Items,
    },
    shopTemplate: rawShop
      ? {
          ...DEFAULT_SHOP_TEMPLATE,
          ...rawShop,
          sampleCount:
            rawShop.sampleCount === 1 ||
            rawShop.sampleCount === 3 ||
            rawShop.sampleCount === 5 ||
            rawShop.sampleCount === 10
              ? rawShop.sampleCount
              : DEFAULT_SHOP_TEMPLATE.sampleCount,
          columns:
            sanitizedShopCols.length > 0 ? sanitizedShopCols : DEFAULT_SHOP_TEMPLATE.columns,
        }
      : DEFAULT_SHOP_TEMPLATE,
    tolerances: {
      ...DEFAULT_TOLERANCES,
      ...rawTol,
      decimal: {
        ...DEFAULT_TOLERANCES.decimal,
        ...rawDecimal,
      },
    },
    zoneGrid: {
      ...DEFAULT_ZONE_GRID,
      ...rawZone,
      cols: rawZoneCols.length > 0 ? rawZoneCols : DEFAULT_ZONE_GRID.cols,
      rows: rawZoneRows.length > 0 ? rawZoneRows : DEFAULT_ZONE_GRID.rows,
      margins: {
        top: clampMargin(rawMargins.top, DEFAULT_ZONE_GRID.margins.top),
        right: clampMargin(rawMargins.right, DEFAULT_ZONE_GRID.margins.right),
        bottom: clampMargin(rawMargins.bottom, DEFAULT_ZONE_GRID.margins.bottom),
        left: clampMargin(rawMargins.left, DEFAULT_ZONE_GRID.margins.left),
      },
    },
    balloonStyle: sanitizedStyle,
    exportBranding: obj.exportBranding ? sanitizeExportBranding(obj.exportBranding) : undefined,
    numbering: { ...DEFAULT_NUMBERING_CONFIG, ...(obj.numbering ?? {}) },
    balloons: normalizedBalloons,
    revisionClouds: Array.isArray(obj.revisionClouds)
      ? obj.revisionClouds
          .filter(
            (c) =>
              c &&
              typeof c === 'object' &&
              c.rect &&
              typeof c.rect.x === 'number' &&
              Number.isFinite(c.rect.x) &&
              typeof c.rect.y === 'number' &&
              Number.isFinite(c.rect.y) &&
              typeof c.rect.w === 'number' &&
              Number.isFinite(c.rect.w) &&
              typeof c.rect.h === 'number' &&
              Number.isFinite(c.rect.h)
          )
          .map((c, i) => ({
            id: typeof c.id === 'string' && c.id ? c.id : `cloud-${Date.now()}-${i}`,
            page:
              typeof c.page === 'number' && Number.isFinite(c.page) && c.page >= 1
                ? Math.floor(c.page)
                : 1,
            rect: {
              x: clampNorm(c.rect.x, 0),
              y: clampNorm(c.rect.y, 0),
              w: clampNorm(c.rect.w, 0.1),
              h: clampNorm(c.rect.h, 0.1),
            },
            label: typeof c.label === 'string' ? c.label : '',
            color: safeHex(c.color, '#DC2626'),
          }))
      : [],
  };
}

export function downloadProjectJson(params: {
  fileName: string;
  fairHeader: FairHeader;
  fairForm1?: FairForm1Data;
  fairForm2?: FairForm2Data;
  shopTemplate?: ShopTemplateConfig;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  exportBranding?: ExportBrandingConfig;
  numbering?: NumberingConfig;
  balloons: BalloonItem[];
  revisionClouds?: RevisionCloud[];
}): void {
  const json = serializeProjectJson(params);
  const baseName = (params.fairHeader.partNumber || params.fileName || 'inspection')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_');
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerFileDownload(blob, `${baseName}.balloon.json`);
}

// ---------------------------------------------------------------------------
// IndexedDB Auto-Save & Recent Drawings (Singleton Connection + Local Folder)
// ---------------------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        dbPromise = null;
        reject(new Error('IndexedDB is unavailable in this environment.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          const store = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
          store.createIndex('savedAt', 'savedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
        }
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error('Failed to open IndexedDB.'));
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
    });
  }
  return dbPromise;
}

export async function saveSessionToIndexedDb(record: StoredSessionRecord): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      const store = tx.objectStore(STORE_SESSIONS);
      // Store an isolated copy of pdfBytes so nothing can detach it
      store.put({
        ...record,
        pdfBytes: record.pdfBytes.slice(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted.'));
    });

    // Prune older records beyond MAX_RECENT_SESSIONS using the singleton DB connection
    const allRecords = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => resolve((req.result as StoredSessionRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const sorted = allRecords.sort((a, b) => (b.savedAt > a.savedAt ? 1 : -1));
    if (sorted.length > MAX_RECENT_SESSIONS) {
      const toRemove = sorted.slice(MAX_RECENT_SESSIONS);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SESSIONS, 'readwrite');
        const store = tx.objectStore(STORE_SESSIONS);
        for (const item of toRemove) {
          store.delete(item.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.code === 22)
    ) {
      throw err;
    }
    // Gracefully degrade if private browsing blocks IndexedDB
  }
}

export async function listRecentSessions(): Promise<RecentSessionSummary[]> {
  try {
    const db = await openDatabase();
    const records = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const store = tx.objectStore(STORE_SESSIONS);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredSessionRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    return records
      .map((r) => ({
        id: r.id,
        fileName: r.fileName,
        savedAt: r.savedAt,
        pageCount: r.pageCount,
        balloonCount: r.balloonCount,
        partNumber: r.partNumber,
      }))
      .sort((a, b) => (b.savedAt > a.savedAt ? 1 : -1));
  } catch {
    return [];
  }
}

export async function listAllStoredSessionRecords(): Promise<StoredSessionRecord[]> {
  try {
    const db = await openDatabase();
    const records = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => resolve((req.result as StoredSessionRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    return records.map((record) => ({
      ...record,
      pdfBytes:
        record.pdfBytes instanceof Uint8Array
          ? record.pdfBytes
          : new Uint8Array(record.pdfBytes as ArrayBufferLike),
    }));
  } catch {
    return [];
  }
}

export async function loadSessionFromIndexedDb(
  id: string
): Promise<StoredSessionRecord | null> {
  try {
    const db = await openDatabase();
    const record = await new Promise<StoredSessionRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const store = tx.objectStore(STORE_SESSIONS);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result as StoredSessionRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    // Ensure Uint8Array after structured clone
    const bytes =
      record.pdfBytes instanceof Uint8Array
        ? record.pdfBytes
        : new Uint8Array(record.pdfBytes as ArrayBufferLike);
    return { ...record, pdfBytes: bytes };
  } catch {
    return null;
  }
}

export async function deleteSessionFromIndexedDb(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function clearAllSessionsFromIndexedDb(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

// ---------------------------------------------------------------------------
// Dual Storage Mode: Browser Cache vs. Direct Local Folder
// ---------------------------------------------------------------------------

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export function loadStorageMode(): StorageMode {
  if (typeof window === 'undefined') return 'browser';
  try {
    const saved = window.localStorage.getItem(STORAGE_MODE_KEY);
    return saved === 'folder' ? 'folder' : 'browser';
  } catch {
    return 'browser';
  }
}

export function saveStorageMode(mode: StorageMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_MODE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

export function hasCompletedStorageSetup(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(STORAGE_SETUP_DONE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markStorageSetupDone(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_SETUP_DONE_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeImportedProject(
  currentBalloons: BalloonItem[],
  currentClouds: RevisionCloud[],
  importedProject: ProjectFileV1
): {
  balloons: BalloonItem[];
  revisionClouds: RevisionCloud[];
  addedBalloons: number;
  addedClouds: number;
} {
  const usedBalloonIds = new Set(currentBalloons.map((b) => b.id));
  const mergedBalloons = [...currentBalloons];
  for (const item of importedProject.balloons) {
    let nextId = item.id;
    let suffix = 1;
    while (usedBalloonIds.has(nextId)) {
      nextId = `${item.id}-imp-${suffix}`;
      suffix += 1;
    }
    usedBalloonIds.add(nextId);
    mergedBalloons.push(nextId === item.id ? item : { ...item, id: nextId });
  }

  const usedCloudIds = new Set(currentClouds.map((c) => c.id));
  const mergedClouds = [...currentClouds];
  const incomingClouds = importedProject.revisionClouds ?? [];
  for (const cloud of incomingClouds) {
    let nextId = cloud.id;
    let suffix = 1;
    while (usedCloudIds.has(nextId)) {
      nextId = `${cloud.id}-imp-${suffix}`;
      suffix += 1;
    }
    usedCloudIds.add(nextId);
    mergedClouds.push(nextId === cloud.id ? cloud : { ...cloud, id: nextId });
  }

  return {
    balloons: mergedBalloons,
    revisionClouds: mergedClouds,
    addedBalloons: importedProject.balloons.length,
    addedClouds: incomingClouds.length,
  };
}

export async function saveDirectoryHandleToIndexedDb(
  handle: FileSystemDirectoryHandleLike
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite');
      tx.objectStore(STORE_SETTINGS).put({ key: DIRECTORY_HANDLE_KEY, value: handle });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function loadDirectoryHandleFromIndexedDb(): Promise<FileSystemDirectoryHandleLike | null> {
  try {
    const db = await openDatabase();
    const row = await new Promise<{ key: string; value?: FileSystemDirectoryHandleLike } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_SETTINGS, 'readonly');
        const req = tx.objectStore(STORE_SETTINGS).get(DIRECTORY_HANDLE_KEY);
        req.onsuccess = () =>
          resolve(req.result as { key: string; value?: FileSystemDirectoryHandleLike } | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

export async function clearDirectoryHandleFromIndexedDb(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite');
      tx.objectStore(STORE_SETTINGS).delete(DIRECTORY_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export function sanitizeFolderFileId(id: string): string {
  const cleaned = String(id).replace(/[/\\:*?"<>|]/g, '_').trim();
  return cleaned || 'session';
}

interface FolderSessionEnvelope {
  schemaVersion: number;
  updatedAt: string;
  id: string;
  fileName: string;
  savedAt: string;
  currentPage: number;
  pageCount: number;
  balloonCount: number;
  partNumber: string;
  pdfAssetFile: string;
  project: ProjectFileV1;
}

const folderWriteQueues = new Map<string, Promise<void>>();

export function writeSessionToFolder(
  dirHandle: FileSystemDirectoryHandleLike,
  record: StoredSessionRecord
): Promise<void> {
  const safeId = sanitizeFolderFileId(record.id);
  const prev = folderWriteQueues.get(safeId) ?? Promise.resolve();
  const next = prev.then(async () => {
    const assetsDir = await dirHandle.getDirectoryHandle('assets', { create: true });
    const pdfFh = await assetsDir.getFileHandle(`${safeId}.pdf`, { create: true });
    const pdfWritable = await pdfFh.createWritable();
    try {
      await pdfWritable.write(record.pdfBytes.slice());
      await pdfWritable.close();
    } catch (err) {
      await pdfWritable.abort().catch(() => {});
      throw err;
    }

    const envelope: FolderSessionEnvelope = {
      schemaVersion: 1,
      updatedAt: record.savedAt,
      id: record.id,
      fileName: record.fileName,
      savedAt: record.savedAt,
      currentPage: record.currentPage,
      pageCount: record.pageCount,
      balloonCount: record.balloonCount,
      partNumber: record.partNumber,
      pdfAssetFile: `assets/${safeId}.pdf`,
      project: record.project,
    };

    const jsonFh = await dirHandle.getFileHandle(`${safeId}.printballoon.json`, { create: true });
    const jsonWritable = await jsonFh.createWritable();
    try {
      await jsonWritable.write(JSON.stringify(envelope, null, 2));
      await jsonWritable.close();
    } catch (err) {
      await jsonWritable.abort().catch(() => {});
      throw err;
    }
  });

  const tail = next.catch(() => {}).finally(() => {
    if (folderWriteQueues.get(safeId) === tail) {
      folderWriteQueues.delete(safeId);
    }
  });
  folderWriteQueues.set(safeId, tail);
  return next;
}

export async function deleteSessionFromFolder(
  dirHandle: FileSystemDirectoryHandleLike,
  id: string
): Promise<void> {
  const safeId = sanitizeFolderFileId(id);
  try {
    await dirHandle.removeEntry(`${safeId}.printballoon.json`);
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'NotFoundError')) {
      throw err;
    }
  }
  try {
    const assetsDir = await dirHandle.getDirectoryHandle('assets', { create: false });
    await assetsDir.removeEntry(`${safeId}.pdf`);
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'NotFoundError')) {
      throw err;
    }
  }
}

export async function readSessionsFromFolder(
  dirHandle: FileSystemDirectoryHandleLike
): Promise<StoredSessionRecord[]> {
  const results: StoredSessionRecord[] = [];
  let assetsDir: FileSystemDirectoryHandleLike | null = null;
  try {
    assetsDir = await dirHandle.getDirectoryHandle('assets', { create: false });
  } catch {
    assetsDir = null;
  }

  for await (const entry of dirHandle.values()) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.printballoon.json')) {
      continue;
    }
    try {
      const fh = entry.getFile ? entry : await dirHandle.getFileHandle(entry.name);
      const file = await fh.getFile!();
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as Partial<FolderSessionEnvelope>;
      if (!parsed || typeof parsed !== 'object' || !parsed.id || !parsed.project) {
        continue;
      }
      const validatedProject = parseProjectJson(JSON.stringify(parsed.project));
      const safeId = sanitizeFolderFileId(parsed.id);
      let pdfBytes = new Uint8Array(0);
      if (assetsDir) {
        try {
          const pdfFh = await assetsDir.getFileHandle(`${safeId}.pdf`, { create: false });
          const pdfFile = await pdfFh.getFile();
          pdfBytes = new Uint8Array(await pdfFile.arrayBuffer());
        } catch {
          // Missing asset PDF; keep record metadata or skip if empty
        }
      }
      if (pdfBytes.byteLength === 0) {
        continue;
      }
      const savedAt =
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : typeof parsed.savedAt === 'string'
            ? parsed.savedAt
            : validatedProject.savedAt;
      results.push({
        id: String(parsed.id),
        fileName: typeof parsed.fileName === 'string' ? parsed.fileName : validatedProject.fileName,
        savedAt,
        currentPage:
          typeof parsed.currentPage === 'number' && parsed.currentPage >= 1
            ? Math.floor(parsed.currentPage)
            : 1,
        pageCount:
          typeof parsed.pageCount === 'number' && parsed.pageCount >= 1
            ? Math.floor(parsed.pageCount)
            : 1,
        balloonCount: validatedProject.balloons.length,
        partNumber:
          typeof parsed.partNumber === 'string'
            ? parsed.partNumber
            : validatedProject.fairHeader.partNumber,
        pdfBytes,
        project: validatedProject,
      });
    } catch {
      // Survive malformed or unreadable JSON files without aborting directory scan
    }
  }

  return results.sort((a, b) => (b.savedAt > a.savedAt ? 1 : -1));
}

export function reconcileSessionsByTimestamp(
  localRecords: StoredSessionRecord[],
  folderRecords: StoredSessionRecord[]
): {
  merged: StoredSessionRecord[];
  toWriteToFolder: StoredSessionRecord[];
  toWriteToLocal: StoredSessionRecord[];
} {
  const byId = new Map<string, StoredSessionRecord>();
  const toWriteToFolder: StoredSessionRecord[] = [];
  const toWriteToLocal: StoredSessionRecord[] = [];

  const localMap = new Map(localRecords.map((r) => [r.id, r]));
  const folderMap = new Map(folderRecords.map((r) => [r.id, r]));

  for (const local of localRecords) {
    const remote = folderMap.get(local.id);
    if (!remote) {
      byId.set(local.id, local);
      toWriteToFolder.push(local);
    } else if (local.savedAt >= remote.savedAt) {
      byId.set(local.id, local);
      if (local.savedAt > remote.savedAt) {
        toWriteToFolder.push(local);
      }
    } else {
      byId.set(remote.id, remote);
      toWriteToLocal.push(remote);
    }
  }

  for (const remote of folderRecords) {
    if (!localMap.has(remote.id)) {
      byId.set(remote.id, remote);
      toWriteToLocal.push(remote);
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => (b.savedAt > a.savedAt ? 1 : -1));
  return { merged, toWriteToFolder, toWriteToLocal };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}
