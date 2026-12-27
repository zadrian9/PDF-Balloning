import { sanitizeExportBranding, serializeProjectJson } from '../state/persistence';
import type {
  BalloonItem,
  BalloonStyle,
  BulkBalloonPatch,
  ExportBrandingConfig,
  FairForm1Data,
  FairForm2Data,
  FairHeader,
  NumberingConfig,
  RevisionCloud,
  ShopTemplateConfig,
  ToleranceDefaults,
  ZoneGridConfig,
} from '../types';
import { parseDimensionCallout, type ParsedDimension } from './dimensionParser';
import { evaluateFairReadiness, type FairReadinessReport } from './fairReadiness';

export interface AddAgentBalloonInput {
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
}

export interface AgentWorkspaceSnapshot {
  hasDocument: boolean;
  fileName: string;
  pageCount: number;
  currentPage: number;
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  shopTemplate: ShopTemplateConfig;
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  balloonStyle: BalloonStyle;
  numbering: NumberingConfig;
  exportBranding?: ExportBrandingConfig;
  balloons: BalloonItem[];
  revisionClouds: RevisionCloud[];
  selectedIds: string[];
  readiness: FairReadinessReport;
}

export interface PrintBalloonAgentAPI {
  readonly version: string;
  readonly schemaUrl: string;
  readonly llmsTxtUrl: string;
  getCapabilities: () => {
    version: string;
    apiVersion: string;
    schemaVersion: number;
    airGapped: true;
    standards: string[];
    webMcpTools: string[];
    schemaUrl: string;
    llmsTxtUrl: string;
  };
  getState: () => AgentWorkspaceSnapshot;
  undo: () => boolean;
  redo: () => boolean;
  loadSampleDrawing: () => Promise<void>;
  parseCallout: (callout: string, overrides?: Partial<ToleranceDefaults>) => ParsedDimension;
  addBalloon: (input: AddAgentBalloonInput) => BalloonItem;
  updateBalloon: (
    idOrCharNo: string,
    patch: Partial<
      Pick<
        BalloonItem,
        | 'charNo'
        | 'refLocation'
        | 'designator'
        | 'requirement'
        | 'results'
        | 'tooling'
        | 'ncrNumber'
        | 'comments'
        | 'qty'
        | 'featureType'
        | 'nominal'
        | 'tolPlus'
        | 'tolMinus'
        | 'min'
        | 'max'
        | 'units'
        | 'deltaStatus'
      >
    >
  ) => BalloonItem | null;
  deleteBalloon: (idOrCharNo: string) => boolean;
  recordMeasurement: (idOrCharNo: string, value: string, sampleIdx?: number) => boolean;
  importCmmCsv: (csvText: string) => {
    matchedCharacteristics: number;
    importedMeasurements: number;
    skippedRows: number;
    suggestedSampleCount: number;
  };
  runReadinessAudit: () => FairReadinessReport;
  renumberBalloons: () => void;
  bulkUpdateBalloons: (idsOrCharNos: string[], patch: BulkBalloonPatch) => number;
  setExportBranding: (patch: Partial<ExportBrandingConfig>) => void;
  setFairHeader: (patch: Partial<FairHeader>) => void;
  setFairForm1: (patch: Partial<FairForm1Data>) => void;
  importProjectJson: (jsonText: string) => { balloonCount: number; fileName: string };
  exportProjectJson: () => string;
  rotateCurrentSheet: (deltaDeg: 90 | -90) => Promise<void>;
  setPage: (page: number) => void;
  focusBalloon: (idOrCharNo: string) => boolean;
  exportAs9102: () => Promise<void>;
  exportShopSheet: () => Promise<void>;
  exportPdfReport: () => Promise<void>;
  exportBalloonedPdf: () => Promise<void>;
  exportFullPackageZip: () => Promise<void>;
}

export interface AgentBridgeController {
  getSnapshot: () => Omit<AgentWorkspaceSnapshot, 'readiness'>;
  canUndo?: boolean;
  canRedo?: boolean;
  undo?: () => void;
  redo?: () => void;
  loadSampleDrawing: () => Promise<void>;
  addProgrammaticBalloon: (input: AddAgentBalloonInput) => BalloonItem;
  updateBalloonField: <K extends keyof BalloonItem>(
    id: string,
    field: K,
    value: BalloonItem[K]
  ) => void;
  updateBalloonMeasuredValue: (id: string, sampleIdx: number, value: string) => void;
  deleteBalloon: (id: string) => void;
  importCmmCsvText: (csvText: string, sourceLabel?: string) => {
    matchedCharacteristics: number;
    importedMeasurements: number;
    skippedRows: number;
    suggestedSampleCount: number;
  };
  renumberBalloons: () => void;
  bulkUpdateBalloons?: (ids: string[], patch: BulkBalloonPatch) => void;
  setExportBranding?: (next: ExportBrandingConfig) => void;
  patchFairHeader: (patch: Partial<FairHeader>) => void;
  setFairForm1: (next: FairForm1Data) => void;
  loadProjectJsonText: (rawText: string, sourceLabel?: string) => {
    balloons: BalloonItem[];
    fileName: string;
  };
  rotateCurrentSheet: (deltaDeg: 90 | -90) => Promise<void>;
  setCurrentPage: (page: number) => void;
  focusBalloonById: (id: string) => void;
  exportAs9102: () => Promise<void>;
  exportShopSheet: () => Promise<void>;
  exportPdfReport: () => Promise<void>;
  exportBalloonedPdf: () => Promise<void>;
  exportFullPackageZip: () => Promise<void>;
}

/**
 * Minimal W3C WebMCP `navigator.modelContext` interface for browser-native AI agents.
 * Feature-detected safely at runtime so standard browsers are completely unaffected.
 */
interface WebMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

interface NavigatorModelContext {
  registerTool?: (tool: WebMcpToolDefinition) => void;
  unregisterTool?: (name: string) => void;
}

declare global {
  interface Window {
    printBalloon?: PrintBalloonAgentAPI;
  }
}

export const WEBMCP_TOOL_NAMES = [
  'printballoon_get_state',
  'printballoon_load_sample',
  'printballoon_parse_callout',
  'printballoon_add_balloon',
  'printballoon_update_balloon',
  'printballoon_record_measurement',
  'printballoon_import_cmm_csv',
  'printballoon_audit_fair',
  'printballoon_set_fair_header',
  'printballoon_export_json',
] as const;

const ALLOWED_BALLOON_PATCH_KEYS = new Set<string>([
  'charNo',
  'refLocation',
  'designator',
  'requirement',
  'results',
  'tooling',
  'ncrNumber',
  'comments',
  'qty',
  'featureType',
  'nominal',
  'tolPlus',
  'tolMinus',
  'min',
  'max',
  'units',
  'deltaStatus',
]);

function resolveBalloon(balloons: BalloonItem[], idOrCharNo: string): BalloonItem | undefined {
  const key = idOrCharNo.trim();
  if (!key) return undefined;
  return (
    balloons.find((b) => b.id === key) ??
    balloons.find((b) => b.charNo.trim().toUpperCase() === key.toUpperCase())
  );
}

/**
 * Registers `window.printBalloon` and (when available) W3C WebMCP tools on
 * `navigator.modelContext`. Returns a cleanup function for React `useEffect`.
 */
export function registerAgentBridge(
  getController: () => AgentBridgeController
): () => void {
  const buildState = (): AgentWorkspaceSnapshot => {
    const snap = getController().getSnapshot();
    const readiness = evaluateFairReadiness({
      fairHeader: snap.fairHeader,
      fairForm1: snap.fairForm1,
      fairForm2: snap.fairForm2,
      balloons: snap.balloons,
      shopSampleCount: snap.shopTemplate.sampleCount,
      numbering: snap.numbering,
    });
    return { ...snap, readiness };
  };

  const api: PrintBalloonAgentAPI = {
    version: '1.0.0',
    schemaUrl: './balloon-project.schema.json',
    llmsTxtUrl: './llms.txt',

    getCapabilities: () => ({
      version: '1.0.0',
      apiVersion: '1.0.0',
      schemaVersion: 1,
      airGapped: true,
      standards: ['AS9102 Rev C', 'ASME Y14.5', 'ISO 2768-1/2', 'ISO 286-1/2'],
      webMcpTools: [...WEBMCP_TOOL_NAMES],
      schemaUrl: './balloon-project.schema.json',
      llmsTxtUrl: './llms.txt',
    }),

    getState: buildState,

    undo: () => {
      const ctrl = getController();
      if (!ctrl.undo || ctrl.canUndo === false) return false;
      ctrl.undo();
      return true;
    },

    redo: () => {
      const ctrl = getController();
      if (!ctrl.redo || ctrl.canRedo === false) return false;
      ctrl.redo();
      return true;
    },

    loadSampleDrawing: () => getController().loadSampleDrawing(),

    parseCallout: (callout, overrides) => {
      const baseTol = getController().getSnapshot().tolerances;
      return parseDimensionCallout(callout, overrides ? { ...baseTol, ...overrides } : baseTol);
    },

    addBalloon: (input) => getController().addProgrammaticBalloon(input),

    updateBalloon: (idOrCharNo, patch) => {
      const ctrl = getController();
      const target = resolveBalloon(ctrl.getSnapshot().balloons, idOrCharNo);
      if (!target || !patch || typeof patch !== 'object') return null;
      const safePatch: Partial<BalloonItem> = {};
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined && ALLOWED_BALLOON_PATCH_KEYS.has(k) && typeof v === 'string') {
          ctrl.updateBalloonField(
            target.id,
            k as keyof BalloonItem,
            v as BalloonItem[keyof BalloonItem]
          );
          (safePatch as Record<string, unknown>)[k] = v;
        }
      }
      return { ...target, ...safePatch };
    },

    deleteBalloon: (idOrCharNo) => {
      const ctrl = getController();
      const target = resolveBalloon(ctrl.getSnapshot().balloons, idOrCharNo);
      if (!target) return false;
      ctrl.deleteBalloon(target.id);
      return true;
    },

    recordMeasurement: (idOrCharNo, value, sampleIdx = 0) => {
      const ctrl = getController();
      const target = resolveBalloon(ctrl.getSnapshot().balloons, idOrCharNo);
      if (!target) return false;
      const safeIdx = Math.max(0, Math.min(9, Math.floor(sampleIdx)));
      ctrl.updateBalloonMeasuredValue(target.id, safeIdx, String(value));
      return true;
    },

    importCmmCsv: (csvText) => getController().importCmmCsvText(csvText, 'Agent CMM CSV'),

    runReadinessAudit: () => buildState().readiness,

    renumberBalloons: () => getController().renumberBalloons(),

    bulkUpdateBalloons: (idsOrCharNos, patch) => {
      if (!Array.isArray(idsOrCharNos) || !patch || typeof patch !== 'object') return 0;
      const validDesignators = new Set(['', 'Critical', 'Major', 'Key', 'Safety', 'Minor']);
      const validDeltas = new Set(['', 'Added', 'Modified', 'Deleted']);
      const safePatch: BulkBalloonPatch = {};
      if (typeof patch.designator === 'string' && validDesignators.has(patch.designator)) {
        safePatch.designator = patch.designator as BalloonItem['designator'];
      }
      if (typeof patch.tooling === 'string') {
        safePatch.tooling = patch.tooling;
      }
      if (typeof patch.deltaStatus === 'string' && validDeltas.has(patch.deltaStatus)) {
        safePatch.deltaStatus = patch.deltaStatus as BalloonItem['deltaStatus'];
      }
      if (typeof patch.comments === 'string') {
        safePatch.comments = patch.comments;
      }
      if (Object.keys(safePatch).length === 0) return 0;

      const ctrl = getController();
      const balloons = ctrl.getSnapshot().balloons;
      const resolvedIds = Array.from(
        new Set(
          idsOrCharNos
            .map((key) => resolveBalloon(balloons, String(key))?.id)
            .filter((id): id is string => Boolean(id))
        )
      );
      if (resolvedIds.length === 0) return 0;
      if (ctrl.bulkUpdateBalloons) {
        ctrl.bulkUpdateBalloons(resolvedIds, safePatch);
      } else {
        for (const id of resolvedIds) {
          if (safePatch.designator !== undefined) {
            ctrl.updateBalloonField(id, 'designator', safePatch.designator);
          }
          if (safePatch.tooling !== undefined) {
            ctrl.updateBalloonField(id, 'tooling', safePatch.tooling);
          }
          if (safePatch.deltaStatus !== undefined) {
            ctrl.updateBalloonField(id, 'deltaStatus', safePatch.deltaStatus);
          }
          if (safePatch.comments !== undefined) {
            ctrl.updateBalloonField(id, 'comments', safePatch.comments);
          }
        }
      }
      return resolvedIds.length;
    },

    setExportBranding: (patch) => {
      if (!patch || typeof patch !== 'object') return;
      const ctrl = getController();
      const current = ctrl.getSnapshot().exportBranding;
      if (ctrl.setExportBranding && current) {
        ctrl.setExportBranding(sanitizeExportBranding({ ...current, ...patch }));
      }
    },

    setFairHeader: (patch) => getController().patchFairHeader(patch),

    setFairForm1: (patch) => {
      const ctrl = getController();
      ctrl.setFairForm1({ ...ctrl.getSnapshot().fairForm1, ...patch });
    },

    importProjectJson: (jsonText) => {
      const proj = getController().loadProjectJsonText(jsonText, 'Agent JSON');
      return { balloonCount: proj.balloons.length, fileName: proj.fileName };
    },

    exportProjectJson: () => {
      const snap = getController().getSnapshot();
      return serializeProjectJson({
        fileName: snap.fileName,
        fairHeader: snap.fairHeader,
        fairForm1: snap.fairForm1,
        fairForm2: snap.fairForm2,
        shopTemplate: snap.shopTemplate,
        tolerances: snap.tolerances,
        zoneGrid: snap.zoneGrid,
        balloonStyle: snap.balloonStyle,
        numbering: snap.numbering,
        exportBranding: snap.exportBranding,
        balloons: snap.balloons,
        revisionClouds: snap.revisionClouds,
      });
    },

    rotateCurrentSheet: (deltaDeg) => getController().rotateCurrentSheet(deltaDeg),

    setPage: (page) => {
      const ctrl = getController();
      const max = Math.max(1, ctrl.getSnapshot().pageCount || 1);
      ctrl.setCurrentPage(Math.max(1, Math.min(max, Math.round(page))));
    },

    focusBalloon: (idOrCharNo) => {
      const ctrl = getController();
      const target = resolveBalloon(ctrl.getSnapshot().balloons, idOrCharNo);
      if (!target) return false;
      ctrl.focusBalloonById(target.id);
      return true;
    },

    exportAs9102: () => getController().exportAs9102(),
    exportShopSheet: () => getController().exportShopSheet(),
    exportPdfReport: () => getController().exportPdfReport(),
    exportBalloonedPdf: () => getController().exportBalloonedPdf(),
    exportFullPackageZip: () => getController().exportFullPackageZip(),
  };

  if (typeof window !== 'undefined') {
    window.printBalloon = api;
  }

  // Register W3C WebMCP tools when supported by the browser/agent runtime
  const modelContext =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { modelContext?: NavigatorModelContext }).modelContext
      : undefined;

  const registeredNames: string[] = [];

  if (modelContext && typeof modelContext.registerTool === 'function') {
    const tools: WebMcpToolDefinition[] = [
      {
        name: 'printballoon_get_state',
        description:
          'Get the active PrintBalloon workspace state including AS9102 Forms 1-3, characteristics, and FAIR readiness summary.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => api.getState(),
      },
      {
        name: 'printballoon_load_sample',
        description: 'Load the built-in local 2-sheet CAD sample engineering drawing.',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => {
          await api.loadSampleDrawing();
          return { ok: true };
        },
      },
      {
        name: 'printballoon_parse_callout',
        description:
          'Parse an engineering dimension callout (ASME, ISO 2768, or ISO 286 hole/shaft fits like "Ø25 H7") into structured nominal, tolerances, and Min/Max limits.',
        inputSchema: {
          type: 'object',
          required: ['callout'],
          properties: {
            callout: { type: 'string', description: 'Raw drawing dimension or fit callout.' },
          },
        },
        execute: (args) => api.parseCallout(String(args.callout ?? '')),
      },
      {
        name: 'printballoon_add_balloon',
        description:
          'Place a new numbered characteristic balloon at normalized 0..1 coordinates and parse its engineering requirement.',
        inputSchema: {
          type: 'object',
          required: ['x', 'y'],
          properties: {
            x: { type: 'number', minimum: 0, maximum: 1 },
            y: { type: 'number', minimum: 0, maximum: 1 },
            page: { type: 'integer', minimum: 1 },
            requirement: { type: 'string' },
            designator: { type: 'string', enum: ['', 'Critical', 'Major', 'Key', 'Safety', 'Minor'] },
            tooling: { type: 'string' },
            results: { type: 'string' },
            comments: { type: 'string' },
          },
        },
        execute: (args) =>
          api.addBalloon({
            x: Number(args.x ?? 0.5),
            y: Number(args.y ?? 0.5),
            page: typeof args.page === 'number' ? args.page : undefined,
            requirement: typeof args.requirement === 'string' ? args.requirement : undefined,
            designator: typeof args.designator === 'string' ? (args.designator as BalloonItem['designator']) : undefined,
            tooling: typeof args.tooling === 'string' ? args.tooling : undefined,
            results: typeof args.results === 'string' ? args.results : undefined,
            comments: typeof args.comments === 'string' ? args.comments : undefined,
          }),
      },
      {
        name: 'printballoon_update_balloon',
        description: 'Update fields on an existing characteristic by ID or Characteristic No. (e.g. "1" or "5.1").',
        inputSchema: {
          type: 'object',
          required: ['idOrCharNo', 'patch'],
          properties: {
            idOrCharNo: { type: 'string' },
            patch: { type: 'object' },
          },
        },
        execute: (args) =>
          api.updateBalloon(
            String(args.idOrCharNo ?? ''),
            (args.patch as Record<string, unknown>) ?? {}
          ),
      },
      {
        name: 'printballoon_record_measurement',
        description: 'Record a measured inspection reading for a characteristic and sample index (0-based).',
        inputSchema: {
          type: 'object',
          required: ['idOrCharNo', 'value'],
          properties: {
            idOrCharNo: { type: 'string' },
            value: { type: 'string' },
            sampleIdx: { type: 'integer', minimum: 0, maximum: 9 },
          },
        },
        execute: (args) => ({
          ok: api.recordMeasurement(
            String(args.idOrCharNo ?? ''),
            String(args.value ?? ''),
            typeof args.sampleIdx === 'number' ? args.sampleIdx : 0
          ),
        }),
      },
      {
        name: 'printballoon_import_cmm_csv',
        description: 'Import CMM / Keyence / Mitutoyo CSV or TSV measurement text matched by Characteristic No.',
        inputSchema: {
          type: 'object',
          required: ['csvText'],
          properties: {
            csvText: { type: 'string' },
          },
        },
        execute: (args) => api.importCmmCsv(String(args.csvText ?? '')),
      },
      {
        name: 'printballoon_audit_fair',
        description: 'Run the AS9102 Rev C pre-export FAIR readiness audit and return readiness score, blockers, and warnings.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => api.runReadinessAudit(),
      },
      {
        name: 'printballoon_set_fair_header',
        description: 'Update AS9102 Header Fields 1-4 (partNumber, partName, serialNumber, fairIdentifier).',
        inputSchema: {
          type: 'object',
          properties: {
            partNumber: { type: 'string' },
            partName: { type: 'string' },
            serialNumber: { type: 'string' },
            fairIdentifier: { type: 'string' },
          },
        },
        execute: (args) => {
          const patch: Partial<FairHeader> = {};
          if (typeof args.partNumber === 'string') patch.partNumber = args.partNumber;
          if (typeof args.partName === 'string') patch.partName = args.partName;
          if (typeof args.serialNumber === 'string') patch.serialNumber = args.serialNumber;
          if (typeof args.fairIdentifier === 'string') patch.fairIdentifier = args.fairIdentifier;
          api.setFairHeader(patch);
          return { ok: true };
        },
      },
      {
        name: 'printballoon_export_json',
        description: 'Serialize the current workspace to a valid .balloon.json string.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => api.exportProjectJson(),
      },
    ];

    for (const tool of tools) {
      try {
        modelContext.registerTool(tool);
        registeredNames.push(tool.name);
      } catch {
        // Ignore if browser rejects duplicate or experimental registration
      }
    }
  }

  return () => {
    if (typeof window !== 'undefined' && window.printBalloon === api) {
      delete window.printBalloon;
    }
    if (modelContext && typeof modelContext.unregisterTool === 'function') {
      for (const name of registeredNames) {
        try {
          modelContext.unregisterTool(name);
        } catch {
          // Ignore teardown errors
        }
      }
    }
  };
}
