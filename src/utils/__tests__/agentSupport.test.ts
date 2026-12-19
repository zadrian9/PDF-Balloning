import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import {
  auditFairProjectTool,
  createProjectTemplateTool,
  exportFairArtifactTool,
  importCmmIntoProjectTool,
  parseCalloutTool,
} from '../../cli/agentTools';
import { handleMcpRequest, MCP_TOOLS, resolveSafeMcpPath } from '../../cli/printballoon-mcp';
import { serializeProjectJson } from '../../state/persistence';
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
} from '../../types';
import { registerAgentBridge, WEBMCP_TOOL_NAMES } from '../agentBridge';

describe('AI Agent Support (#2): Machine-Readable llms.txt & JSON Schema', () => {
  it('ships a valid Draft 2020-12 JSON Schema for .balloon.json in public/', () => {
    const schemaPath = resolve(process.cwd(), 'public/balloon-project.schema.json');
    expect(existsSync(schemaPath)).toBe(true);
    const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as {
      $schema: string;
      required: string[];
      properties: Record<string, unknown>;
    };
    expect(schema.$schema).toContain('2020-12');
    expect(schema.required).toEqual(
      expect.arrayContaining(['version', 'fileName', 'fairHeader', 'balloons'])
    );
    expect(schema.properties).toHaveProperty('fairForm1');
    expect(schema.properties).toHaveProperty('fairForm2');
    expect(schema.properties).toHaveProperty('exportBranding');
    expect(schema.properties).toHaveProperty('revisionClouds');

    // Verify a live serialized project satisfies all top-level and nested required schema keys
    const livePayload = JSON.parse(
      serializeProjectJson({
        fileName: 'part.pdf',
        fairHeader: DEFAULT_FAIR_HEADER,
        fairForm1: DEFAULT_FAIR_FORM_1,
        fairForm2: DEFAULT_FAIR_FORM_2,
        shopTemplate: DEFAULT_SHOP_TEMPLATE,
        tolerances: DEFAULT_TOLERANCES,
        zoneGrid: DEFAULT_ZONE_GRID,
        balloonStyle: DEFAULT_BALLOON_STYLE,
        numbering: DEFAULT_NUMBERING_CONFIG,
        exportBranding: DEFAULT_EXPORT_BRANDING,
        balloons: [],
        revisionClouds: [],
      })
    ) as Record<string, Record<string, unknown>>;

    for (const key of schema.required) {
      expect(livePayload).toHaveProperty(key);
    }
    const nestedSchemas = schema.properties as Record<string, { required?: string[] }>;
    for (const nestedKey of ['fairHeader', 'tolerances', 'zoneGrid', 'balloonStyle']) {
      for (const reqKey of nestedSchemas[nestedKey]?.required ?? []) {
        expect(livePayload[nestedKey]).toHaveProperty(reqKey);
      }
    }
    expect(livePayload.shopTemplate).toHaveProperty('name');
    expect(livePayload.shopTemplate).toHaveProperty('includePassFailFormula');
    expect(livePayload.tolerances.decimal).toHaveProperty('x1');
    expect(livePayload.zoneGrid.margins).toHaveProperty('top');
    expect(livePayload.balloonStyle).toHaveProperty('radiusPx');
    expect(livePayload.balloonStyle).toHaveProperty('strokeColor');
    expect(livePayload.balloonStyle).toHaveProperty('showCaptureBoxes');
    expect(livePayload.exportBranding).toHaveProperty('watermarkEnabled');
  });

  it('ships public/llms.txt documenting window.printBalloon, WebMCP, CLI, and MCP', () => {
    const llmsPath = resolve(process.cwd(), 'public/llms.txt');
    expect(existsSync(llmsPath)).toBe(true);
    const content = readFileSync(llmsPath, 'utf8');
    expect(content).toContain('window.printBalloon');
    expect(content).toContain('./balloon-project.schema.json');
    expect(content).toContain('printballoon_audit_fair');
    expect(content).toContain('npm run cli');
    expect(content).toContain('mcpServers');
  });
});

describe('AI Agent Support (#1): In-Browser window.printBalloon & WebMCP Bridge', () => {
  it('registers window.printBalloon and WebMCP tools cleanly and unregisters on cleanup', async () => {
    const balloons: BalloonItem[] = [];
    const registered = new Map<string, { execute: (args: Record<string, unknown>) => unknown }>();
    const unregisterSpy = vi.fn((name: string) => {
      registered.delete(name);
    });

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevNav = (globalThis as { navigator?: unknown }).navigator;

    const fakeWindow: Record<string, unknown> = {};
    const fakeNav = {
      modelContext: {
        registerTool: (tool: { name: string; execute: (args: Record<string, unknown>) => unknown }) => {
          registered.set(tool.name, tool);
        },
        unregisterTool: unregisterSpy,
      },
    };

    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: fakeNav, configurable: true });

    try {
      const cleanup = registerAgentBridge(() => ({
        getSnapshot: () => ({
          hasDocument: false,
          fileName: 'demo.pdf',
          pageCount: 1,
          currentPage: 1,
          fairHeader: { ...DEFAULT_FAIR_HEADER, partNumber: 'PB-101' },
          fairForm1: DEFAULT_FAIR_FORM_1,
          fairForm2: DEFAULT_FAIR_FORM_2,
          shopTemplate: DEFAULT_SHOP_TEMPLATE,
          tolerances: DEFAULT_TOLERANCES,
          zoneGrid: DEFAULT_ZONE_GRID,
          balloonStyle: DEFAULT_BALLOON_STYLE,
          numbering: DEFAULT_NUMBERING_CONFIG,
          balloons,
          revisionClouds: [],
          selectedIds: [],
        }),
        loadSampleDrawing: async () => {},
        addProgrammaticBalloon: (input) => {
          const item: BalloonItem = {
            id: `b-${balloons.length + 1}`,
            charNo: String(balloons.length + 1),
            page: input.page ?? 1,
            x: input.x,
            y: input.y,
            source: 'manual',
            refLocation: 'Sht 1, Zone B4',
            designator: input.designator ?? '',
            requirement: input.requirement ?? '',
            results: input.results ?? '',
            tooling: input.tooling ?? '',
            ncrNumber: input.ncrNumber ?? '',
            comments: input.comments ?? '',
            qty: '1',
            featureType: 'Diameter',
            nominal: '25',
            tolPlus: '+0.021',
            tolMinus: '0.000',
            min: '25.000',
            max: '25.021',
            units: 'mm',
            inspectionMethod: '',
            measuredValues: [input.results ?? ''],
          };
          balloons.push(item);
          return item;
        },
        updateBalloonField: () => {},
        updateBalloonMeasuredValue: () => {},
        deleteBalloon: () => {},
        importCmmCsvText: () => ({
          matchedCharacteristics: 0,
          importedMeasurements: 0,
          skippedRows: 0,
          suggestedSampleCount: 1,
        }),
        renumberBalloons: () => {},
        patchFairHeader: () => {},
        setFairForm1: () => {},
        loadProjectJsonText: () => ({ balloons: [], fileName: 'demo.pdf' }),
        rotateCurrentSheet: async () => {},
        setCurrentPage: () => {},
        focusBalloonById: () => {},
        exportAs9102: async () => {},
        exportShopSheet: async () => {},
        exportPdfReport: async () => {},
        exportBalloonedPdf: async () => {},
        exportFullPackageZip: async () => {},
      }));

      expect(fakeWindow.printBalloon).toBeDefined();
      expect(registered.size).toBe(WEBMCP_TOOL_NAMES.length);

      const parseTool = registered.get('printballoon_parse_callout');
      expect(parseTool).toBeDefined();
      const parsed = (await parseTool!.execute({ callout: 'Ø25 H7' })) as {
        min: string;
        max: string;
      };
      expect(parsed.min).toBe('25.000');
      expect(parsed.max).toBe('25.021');

      const addTool = registered.get('printballoon_add_balloon');
      await addTool!.execute({ x: 0.4, y: 0.5, requirement: 'Ø25 H7', results: '25.010' });
      expect(balloons).toHaveLength(1);

      const auditTool = registered.get('printballoon_audit_fair');
      const report = (await auditTool!.execute({})) as { totalBalloons: number };
      expect(report.totalBalloons).toBe(1);

      // Verify updateBalloon blocks disallowed protected keys (e.g. id, x, source)
      const updateTool = registered.get('printballoon_update_balloon');
      const updated = (await updateTool!.execute({
        idOrCharNo: '1',
        patch: { id: 'evil-id', x: 999, tooling: 'CMM' },
      })) as BalloonItem;
      expect(updated.id).toBe('b-1');
      expect(updated.x).toBe(0.4);
      expect(updated.tooling).toBe('CMM');

      // Verify bulkUpdateBalloons validates enum values and updates matched items
      const api = fakeWindow.printBalloon as {
        bulkUpdateBalloons: (ids: string[], patch: Record<string, unknown>) => number;
      };
      expect(api.bulkUpdateBalloons(['1'], { designator: 'INVALID' })).toBe(0);
      expect(api.bulkUpdateBalloons(['1'], { designator: 'Critical', tooling: 'CMM' })).toBe(1);

      cleanup();
      expect(fakeWindow.printBalloon).toBeUndefined();
      expect(unregisterSpy).toHaveBeenCalledTimes(WEBMCP_TOOL_NAMES.length);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
      }
      if (prevNav === undefined) {
        delete (globalThis as { navigator?: unknown }).navigator;
      } else {
        Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true });
      }
    }
  });
});

describe('AI Agent Support (#3): Headless CLI Tools & Local MCP Server', () => {
  it('creates a starter .balloon.json, merges CMM CSV, audits readiness, and exports a PDF report headlessly', async () => {
    const parsed = parseCalloutTool('Ø25 H7');
    expect(parsed.max).toBe('25.021');

    const created = createProjectTemplateTool({
      partNumber: 'PB-9000',
      partName: 'Housing',
      units: 'mm',
      callouts: ['Ø25 H7', '50.00 ±0.05'],
    });
    expect(created.balloonCount).toBe(2);

    const cmmCsv = 'Char No,Measured 1,Tooling\n1,25.012,Bore Gage\n2,50.02,CMM\n';
    const merged = importCmmIntoProjectTool(created.projectJson, cmmCsv);
    expect(merged.matchedCharacteristics).toBe(2);
    expect(merged.importedMeasurements).toBe(2);

    const audited = auditFairProjectTool(merged.projectJson);
    expect(audited.partNumber).toBe('PB-9000');
    expect(audited.report.passCount).toBe(2);
    expect(audited.report.failCount).toBe(0);

    const pdfArtifact = await exportFairArtifactTool(merged.projectJson, 'pdf-report');
    const loadedPdf = await PDFDocument.load(pdfArtifact.bytes);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('handles MCP JSON-RPC 2.0 initialize, tools/list, and tools/call cleanly', async () => {
    const initResp = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(initResp?.result).toMatchObject({
      protocolVersion: '2024-11-05',
      serverInfo: { name: 'printballoon-mcp' },
    });

    const listResp = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect((listResp?.result as { tools: unknown[] }).tools).toHaveLength(MCP_TOOLS.length);

    const callResp = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'lookup_iso286_fit',
        arguments: { nominalMm: 25, fitClass: 'H7' },
      },
    });
    const callResult = callResp?.result as { isError: boolean; content: Array<{ text: string }> };
    expect(callResult.isError).toBe(false);
    const body = JSON.parse(callResult.content[0].text) as { upperDevMm: number; lowerDevMm: number };
    expect(body.upperDevMm).toBeCloseTo(0.021, 5);
    expect(body.lowerDevMm).toBeCloseTo(0, 5);

    const notifResp = await handleMcpRequest({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notifResp).toBeNull();
  });

  it('enforces PRINTBALLOON_MCP_ROOT path confinement when configured', () => {
    const prevRoot = process.env.PRINTBALLOON_MCP_ROOT;
    const rootDir = resolve(process.cwd(), 'src/cli');
    process.env.PRINTBALLOON_MCP_ROOT = rootDir;
    try {
      expect(resolveSafeMcpPath('agentTools.ts')).toBe(resolve(rootDir, 'agentTools.ts'));
      expect(() => resolveSafeMcpPath('../../package.json')).toThrow(/outside configured PRINTBALLOON_MCP_ROOT/i);
    } finally {
      if (prevRoot === undefined) {
        delete process.env.PRINTBALLOON_MCP_ROOT;
      } else {
        process.env.PRINTBALLOON_MCP_ROOT = prevRoot;
      }
    }
  });
});
