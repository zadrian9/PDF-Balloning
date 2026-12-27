#!/usr/bin/env node
/**
 * PrintBalloon Local MCP Server (stdio JSON-RPC 2.0, zero external dependencies).
 * Connects Claude Code, Cursor, Gemini CLI, Codex, or any MCP-compatible client
 * directly to PrintBalloon's local metrology parser, FAIR readiness auditor,
 * CMM CSV importer, and Excel/PDF exporters without sending any data to the cloud.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import * as readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import type { Iso2768LinearClass } from '../types';
import {
  auditFairProjectTool,
  createProjectTemplateTool,
  exportFairArtifactTool,
  importCmmIntoProjectTool,
  lookupIso286Tool,
  parseCalloutTool,
  type HeadlessExportFormat,
} from './agentTools';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export const MCP_TOOLS = [
  {
    name: 'parse_callout',
    description:
      'Parse an engineering drawing dimension callout (ASME, ISO 2768, or ISO 286 fits like "Ø25 H7") into structured nominal, tolerances, min/max, feature type, and units.',
    inputSchema: {
      type: 'object',
      required: ['callout'],
      properties: {
        callout: { type: 'string', description: 'Raw callout text, e.g. "4X Ø.250 +.002/-.001" or "Ø25 H7".' },
        units: { type: 'string', enum: ['in', 'mm'] },
        mode: { type: 'string', enum: ['asme-decimal', 'iso-2768'] },
        isoLinearClass: { type: 'string', enum: ['f', 'm', 'c', 'v'] },
      },
    },
  },
  {
    name: 'lookup_iso286_fit',
    description: 'Look up exact ISO 286-1/2 hole or shaft upper/lower deviations up to 500 mm (e.g. 25, "H7").',
    inputSchema: {
      type: 'object',
      required: ['nominalMm', 'fitClass'],
      properties: {
        nominalMm: { type: 'number', description: 'Basic metric size in millimeters (>0 to 500).' },
        fitClass: { type: 'string', description: 'ISO 286 tolerance class, e.g. "H7", "g6", "JS7", "P7".' },
      },
    },
  },
  {
    name: 'create_balloon_project',
    description:
      'Generate a valid .balloon.json project file from part metadata and optional callouts (optionally saving to outPath).',
    inputSchema: {
      type: 'object',
      properties: {
        partNumber: { type: 'string' },
        partName: { type: 'string' },
        serialNumber: { type: 'string' },
        fairIdentifier: { type: 'string' },
        drawingNumber: { type: 'string' },
        drawingRevisionLevel: { type: 'string' },
        organizationName: { type: 'string' },
        units: { type: 'string', enum: ['in', 'mm'] },
        callouts: { type: 'array', items: { type: 'string' } },
        outPath: { type: 'string', description: 'Optional local filesystem path to save the .balloon.json file.' },
      },
    },
  },
  {
    name: 'audit_fair_project',
    description:
      'Run the AS9102 Rev C pre-export readiness audit on a .balloon.json payload or local file path.',
    inputSchema: {
      type: 'object',
      properties: {
        projectJson: { type: 'string', description: 'Inline .balloon.json text.' },
        projectPath: { type: 'string', description: 'Local path to a .balloon.json file.' },
      },
    },
  },
  {
    name: 'import_cmm_csv',
    description:
      'Merge CMM / Keyence / Mitutoyo CSV or TSV inspection measurements into a .balloon.json project matched by Characteristic No.',
    inputSchema: {
      type: 'object',
      properties: {
        projectJson: { type: 'string' },
        projectPath: { type: 'string' },
        csvText: { type: 'string' },
        csvPath: { type: 'string' },
        outPath: { type: 'string', description: 'Optional path to write the updated .balloon.json.' },
      },
    },
  },
  {
    name: 'export_fair_artifact',
    description:
      'Headlessly export a .balloon.json project to AS9102 Rev C Excel (.xlsx), Shop Sheet (.xlsx), Printable PDF Report (.pdf), or CSV (.csv).',
    inputSchema: {
      type: 'object',
      required: ['format', 'outPath'],
      properties: {
        projectJson: { type: 'string' },
        projectPath: { type: 'string' },
        format: { type: 'string', enum: ['as9102', 'shop', 'pdf-report', 'csv'] },
        outPath: { type: 'string', description: 'Local output file path for the generated artifact.' },
      },
    },
  },
] as const;

function resolveRealWithAncestors(targetPath: string): string {
  const abs = resolve(targetPath);
  if (existsSync(abs)) {
    return realpathSync(abs);
  }
  const parent = dirname(abs);
  if (parent === abs) return abs;
  const realParent = resolveRealWithAncestors(parent);
  return resolve(realParent, relative(parent, abs));
}

export function resolveSafeMcpPath(rawPath: string): string {
  const rootEnv = process.env.PRINTBALLOON_MCP_ROOT?.trim();
  const baseDir = rootEnv
    ? existsSync(resolve(rootEnv))
      ? realpathSync(resolve(rootEnv))
      : resolve(rootEnv)
    : process.cwd();
  const resolved = resolve(baseDir, rawPath);
  if (rootEnv) {
    const candidate = resolveRealWithAncestors(resolved);
    const isWin = process.platform === 'win32';
    const normRoot = isWin ? baseDir.toLowerCase() : baseDir;
    const normCandidate = isWin ? candidate.toLowerCase() : candidate;
    const rootWithSep = normRoot.endsWith(sep) ? normRoot : `${normRoot}${sep}`;
    if (normCandidate !== normRoot && !normCandidate.startsWith(rootWithSep)) {
      throw new Error(
        `Access denied: path "${rawPath}" resolves outside configured PRINTBALLOON_MCP_ROOT.`
      );
    }
  }
  return resolved;
}

function loadTextArg(inlineVal: unknown, pathVal: unknown, label: string): string {
  if (typeof inlineVal === 'string' && inlineVal.trim()) return inlineVal;
  if (typeof pathVal === 'string' && pathVal.trim()) {
    return readFileSync(resolveSafeMcpPath(pathVal), 'utf8');
  }
  throw new Error(`Provide either inline ${label} text or a valid local file path.`);
}

async function executeMcpTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  switch (name) {
    case 'parse_callout': {
      const callout = String(args.callout ?? '');
      return parseCalloutTool(callout, {
        units: args.units === 'in' || args.units === 'mm' ? args.units : undefined,
        mode:
          args.mode === 'asme-decimal' || args.mode === 'iso-2768' ? args.mode : undefined,
        isoLinearClass:
          typeof args.isoLinearClass === 'string'
            ? (args.isoLinearClass as Iso2768LinearClass)
            : undefined,
      });
    }

    case 'lookup_iso286_fit': {
      return lookupIso286Tool(Number(args.nominalMm), String(args.fitClass ?? ''));
    }

    case 'create_balloon_project': {
      const callouts = Array.isArray(args.callouts)
        ? args.callouts.map((c) => String(c))
        : undefined;
      const created = createProjectTemplateTool({
        partNumber: typeof args.partNumber === 'string' ? args.partNumber : undefined,
        partName: typeof args.partName === 'string' ? args.partName : undefined,
        serialNumber: typeof args.serialNumber === 'string' ? args.serialNumber : undefined,
        fairIdentifier: typeof args.fairIdentifier === 'string' ? args.fairIdentifier : undefined,
        drawingNumber: typeof args.drawingNumber === 'string' ? args.drawingNumber : undefined,
        drawingRevisionLevel:
          typeof args.drawingRevisionLevel === 'string' ? args.drawingRevisionLevel : undefined,
        organizationName:
          typeof args.organizationName === 'string' ? args.organizationName : undefined,
        units: args.units === 'in' || args.units === 'mm' ? args.units : undefined,
        callouts,
      });
      if (typeof args.outPath === 'string' && args.outPath.trim()) {
        const dest = resolveSafeMcpPath(args.outPath);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, created.projectJson, 'utf8');
        return { ok: true, outPath: dest, balloonCount: created.balloonCount };
      }
      return created;
    }

    case 'audit_fair_project': {
      const rawJson = loadTextArg(args.projectJson, args.projectPath, 'projectJson');
      return auditFairProjectTool(rawJson);
    }

    case 'import_cmm_csv': {
      const rawJson = loadTextArg(args.projectJson, args.projectPath, 'projectJson');
      const rawCsv = loadTextArg(args.csvText, args.csvPath, 'csvText');
      const merged = importCmmIntoProjectTool(rawJson, rawCsv);
      if (typeof args.outPath === 'string' && args.outPath.trim()) {
        const dest = resolveSafeMcpPath(args.outPath);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, merged.projectJson, 'utf8');
        return {
          ok: true,
          outPath: dest,
          matchedCharacteristics: merged.matchedCharacteristics,
          importedMeasurements: merged.importedMeasurements,
          skippedRows: merged.skippedRows,
          suggestedSampleCount: merged.suggestedSampleCount,
        };
      }
      return merged;
    }

    case 'export_fair_artifact': {
      const rawJson = loadTextArg(args.projectJson, args.projectPath, 'projectJson');
      const format = String(args.format ?? '') as HeadlessExportFormat;
      if (!['as9102', 'shop', 'pdf-report', 'csv'].includes(format)) {
        throw new Error(`Unsupported export format "${format}".`);
      }
      const outPath = typeof args.outPath === 'string' ? args.outPath.trim() : '';
      if (!outPath) throw new Error('outPath is required for export_fair_artifact.');
      const artifact = await exportFairArtifactTool(rawJson, format);
      const dest = resolveSafeMcpPath(outPath);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, artifact.bytes);
      return {
        ok: true,
        format,
        outPath: dest,
        byteLength: artifact.bytes.byteLength,
        mimeType: artifact.mimeType,
      };
    }

    default:
      throw new Error(`Unknown MCP tool: "${name}"`);
  }
}

export async function handleMcpRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const id = req.id ?? null;

  // Notifications have no id and require no response
  if (req.method === 'notifications/initialized' || req.method.startsWith('notifications/')) {
    return null;
  }

  try {
    if (req.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'printballoon-mcp',
            version: '1.0.0',
          },
        },
      };
    }

    if (req.method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (req.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };
    }

    if (req.method === 'tools/call') {
      const params = req.params ?? {};
      const toolName = String(params.name ?? '');
      const toolArgs = (params.arguments as Record<string, unknown>) ?? {};
      const output = await executeMcpTool(toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(output, null, 2),
            },
          ],
          isError: false,
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (req.method === 'tools/call') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: message }],
          isError: true,
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message },
    };
  }
}

function startStdioServer(): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  let requestQueue = Promise.resolve();

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    requestQueue = requestQueue.then(async () => {
      let parsed: JsonRpcRequest;
      try {
        parsed = JSON.parse(trimmed) as JsonRpcRequest;
      } catch {
        const errResp: JsonRpcResponse = {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON.' },
        };
        process.stdout.write(`${JSON.stringify(errResp)}\n`);
        return;
      }

      const resp = await handleMcpRequest(parsed);
      if (resp) {
        process.stdout.write(`${JSON.stringify(resp)}\n`);
      }
    });
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  startStdioServer();
}
