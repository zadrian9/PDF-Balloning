import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_FORM_1,
  DEFAULT_FAIR_FORM_2,
  DEFAULT_FAIR_HEADER,
  DEFAULT_NUMBERING_CONFIG,
  DEFAULT_SHOP_TEMPLATE,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type BalloonStyle,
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

export function serializeProjectJson(params: {
  fileName: string;
  fairHeader: FairHeader;
  fairForm1?: FairForm1Data;
  fairForm2?: FairForm2Data;
  shopTemplate?: ShopTemplateConfig;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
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

  const normalizedBalloons: BalloonItem[] = obj.balloons.map((item, idx) => ({
    id: typeof item.id === 'string' && item.id ? item.id : `b-${Date.now()}-${idx}`,
    charNo: typeof item.charNo === 'string' ? item.charNo : String(idx + 1),
    groupId: typeof item.groupId === 'string' ? item.groupId : undefined,
    page: typeof item.page === 'number' && item.page >= 1 ? Math.floor(item.page) : 1,
    x: typeof item.x === 'number' ? item.x : 0.5,
    y: typeof item.y === 'number' ? item.y : 0.5,
    box:
      item.box &&
      typeof item.box.x === 'number' &&
      typeof item.box.y === 'number' &&
      typeof item.box.w === 'number' &&
      typeof item.box.h === 'number'
        ? item.box
        : undefined,
    leaderTarget:
      item.leaderTarget &&
      typeof item.leaderTarget.x === 'number' &&
      typeof item.leaderTarget.y === 'number'
        ? { x: item.leaderTarget.x, y: item.leaderTarget.y }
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
    balloonStyle: { ...DEFAULT_BALLOON_STYLE, ...(obj.balloonStyle ?? {}) },
    numbering: { ...DEFAULT_NUMBERING_CONFIG, ...(obj.numbering ?? {}) },
    balloons: normalizedBalloons,
    revisionClouds: Array.isArray(obj.revisionClouds)
      ? obj.revisionClouds
          .filter(
            (c) =>
              c &&
              c.rect &&
              typeof c.rect.x === 'number' &&
              typeof c.rect.y === 'number' &&
              typeof c.rect.w === 'number' &&
              typeof c.rect.h === 'number'
          )
          .map((c, i) => ({
            id: typeof c.id === 'string' && c.id ? c.id : `cloud-${Date.now()}-${i}`,
            page: typeof c.page === 'number' && c.page >= 1 ? Math.floor(c.page) : 1,
            rect: c.rect,
            label: typeof c.label === 'string' ? c.label : '',
            color: typeof c.color === 'string' && c.color ? c.color : '#D97706',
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
