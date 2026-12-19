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
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const MAX_RECENT_SESSIONS = 12;
const BRANDING_STORAGE_KEY = 'printballoon.exportBranding.v1';
const MAX_LOGO_DATA_URL_CHARS = 700_000;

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
      measuredValues: Array.isArray(item.measuredValues) ? item.measuredValues.map(String) : [],
    }));

  const rawStyle: Partial<BalloonStyle> = obj.balloonStyle ?? {};
  const sanitizedStyle: BalloonStyle = {
    ...DEFAULT_BALLOON_STYLE,
    ...rawStyle,
    strokeColor: safeHex(rawStyle.strokeColor, DEFAULT_BALLOON_STYLE.strokeColor),
    fillColor: safeHex(rawStyle.fillColor, DEFAULT_BALLOON_STYLE.fillColor),
    textColor: safeHex(rawStyle.textColor, DEFAULT_BALLOON_STYLE.textColor),
  };

  return {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    fileName: typeof obj.fileName === 'string' ? obj.fileName : '',
    fairHeader: { ...DEFAULT_FAIR_HEADER, ...(obj.fairHeader ?? {}) },
    fairForm1: {
      ...DEFAULT_FAIR_FORM_1,
      ...(obj.fairForm1 ?? {}),
      subAssemblies: Array.isArray(obj.fairForm1?.subAssemblies)
        ? obj.fairForm1.subAssemblies
        : [],
    },
    fairForm2: {
      ...DEFAULT_FAIR_FORM_2,
      ...(obj.fairForm2 ?? {}),
      items: Array.isArray(obj.fairForm2?.items) ? obj.fairForm2.items : [],
    },
    shopTemplate: obj.shopTemplate
      ? {
          ...DEFAULT_SHOP_TEMPLATE,
          ...obj.shopTemplate,
          columns: Array.isArray(obj.shopTemplate.columns)
            ? obj.shopTemplate.columns
            : DEFAULT_SHOP_TEMPLATE.columns,
        }
      : DEFAULT_SHOP_TEMPLATE,
    tolerances: {
      ...DEFAULT_TOLERANCES,
      ...(obj.tolerances ?? {}),
      decimal: {
        ...DEFAULT_TOLERANCES.decimal,
        ...(obj.tolerances?.decimal ?? {}),
      },
    },
    zoneGrid: {
      ...DEFAULT_ZONE_GRID,
      ...(obj.zoneGrid ?? {}),
      margins: {
        ...DEFAULT_ZONE_GRID.margins,
        ...(obj.zoneGrid?.margins ?? {}),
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
// IndexedDB Auto-Save & Recent Drawings (100% Local Browser Storage)
// ---------------------------------------------------------------------------

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export async function saveSessionToIndexedDb(record: StoredSessionRecord): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_SESSIONS, 'readwrite');
      const store = tx.objectStore(STORE_SESSIONS);
      // Store an isolated copy of pdfBytes so nothing can detach it
      store.put({
        ...record,
        pdfBytes: record.pdfBytes.slice(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Prune older records beyond MAX_RECENT_SESSIONS using the active DB connection
    const allRecords = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_SESSIONS, 'readonly');
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => resolve((req.result as StoredSessionRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const sorted = allRecords.sort((a, b) => (b.savedAt > a.savedAt ? 1 : -1));
    if (sorted.length > MAX_RECENT_SESSIONS) {
      const toRemove = sorted.slice(MAX_RECENT_SESSIONS);
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(STORE_SESSIONS, 'readwrite');
        const store = tx.objectStore(STORE_SESSIONS);
        for (const item of toRemove) {
          store.delete(item.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  } catch {
    // Gracefully degrade if private browsing blocks IndexedDB
  } finally {
    db?.close();
  }
}

export async function listRecentSessions(): Promise<RecentSessionSummary[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    const records = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_SESSIONS, 'readonly');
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
  } finally {
    db?.close();
  }
}

export async function loadSessionFromIndexedDb(
  id: string
): Promise<StoredSessionRecord | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    const record = await new Promise<StoredSessionRecord | undefined>((resolve, reject) => {
      const tx = db!.transaction(STORE_SESSIONS, 'readonly');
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
  } finally {
    db?.close();
  }
}

export async function deleteSessionFromIndexedDb(id: string): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  } finally {
    db?.close();
  }
}

export async function clearAllSessionsFromIndexedDb(): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_SESSIONS, 'readwrite');
      tx.objectStore(STORE_SESSIONS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  } finally {
    db?.close();
  }
}
