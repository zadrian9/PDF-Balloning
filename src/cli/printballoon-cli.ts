#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function printUsage(): void {
  console.log(`PrintBalloon Headless CLI (100% local, zero cloud)

Commands:
  parse "<callout>" [--units in|mm] [--iso2768 f|m|c|v]
      Parse a dimensional callout or ISO 286 fit into structured JSON.

  iso286 <nominalMm> <fitClass>
      Look up exact ISO 286-1/2 deviations (e.g. "iso286 25 H7").

  audit <file.balloon.json> [--strict]
      Run AS9102 Rev C pre-export readiness audit. Exits 1 with --strict if blockers exist.

  import-cmm <file.balloon.json> <results.csv> [--out <out.balloon.json>]
      Merge CMM/gage CSV/TSV readings into a .balloon.json project.

  export <file.balloon.json> --format <as9102|shop|pdf-report|csv> --out <outputPath>
      Generate Excel FAIR, Shop Sheet, Printable PDF Report, or CSV headlessly.

  init --part <partNo> [--name <partName>] [--units in|mm] [--callouts "c1;c2"] [--out <file.balloon.json>]
      Generate a valid starter .balloon.json file conforming to balloon-project.schema.json.
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printUsage();
    return;
  }

  if (cmd === 'parse') {
    const callout = args[1];
    if (!callout) throw new Error('Usage: parse "<callout>"');
    const unitsFlag = getFlag(args, '--units');
    const isoFlag = getFlag(args, '--iso2768') as Iso2768LinearClass | undefined;
    const result = parseCalloutTool(callout, {
      units: unitsFlag === 'in' || unitsFlag === 'mm' ? unitsFlag : undefined,
      mode: isoFlag ? 'iso-2768' : undefined,
      isoLinearClass: isoFlag,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (cmd === 'iso286') {
    const nominal = Number(args[1]);
    const fitClass = args[2];
    if (!Number.isFinite(nominal) || !fitClass) {
      throw new Error('Usage: iso286 <nominalMm> <fitClass>');
    }
    const result = lookupIso286Tool(nominal, fitClass);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (cmd === 'audit') {
    const filePath = args[1];
    if (!filePath) throw new Error('Usage: audit <file.balloon.json> [--strict]');
    const raw = readFileSync(resolve(filePath), 'utf8');
    const result = auditFairProjectTool(raw);
    console.log(JSON.stringify(result, null, 2));
    if (hasFlag(args, '--strict') && !result.report.readyForCustomer) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'import-cmm') {
    const projectPath = args[1];
    const csvPath = args[2];
    if (!projectPath || !csvPath) {
      throw new Error('Usage: import-cmm <file.balloon.json> <results.csv> [--out <out.balloon.json>]');
    }
    const rawProject = readFileSync(resolve(projectPath), 'utf8');
    const rawCsv = readFileSync(resolve(csvPath), 'utf8');
    const merged = importCmmIntoProjectTool(rawProject, rawCsv);
    const outPath = getFlag(args, '--out');
    if (outPath) {
      writeFileSync(resolve(outPath), merged.projectJson, 'utf8');
    }
    console.log(
      JSON.stringify(
        {
          outPath: outPath ? resolve(outPath) : null,
          matchedCharacteristics: merged.matchedCharacteristics,
          importedMeasurements: merged.importedMeasurements,
          skippedRows: merged.skippedRows,
          suggestedSampleCount: merged.suggestedSampleCount,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'export') {
    const projectPath = args[1];
    const format = getFlag(args, '--format') as HeadlessExportFormat | undefined;
    const outPath = getFlag(args, '--out');
    if (
      !projectPath ||
      !outPath ||
      !format ||
      !['as9102', 'shop', 'pdf-report', 'csv'].includes(format)
    ) {
      throw new Error(
        'Usage: export <file.balloon.json> --format <as9102|shop|pdf-report|csv> --out <outputPath>'
      );
    }
    const rawProject = readFileSync(resolve(projectPath), 'utf8');
    const artifact = await exportFairArtifactTool(rawProject, format);
    const resolvedOut = resolve(outPath);
    writeFileSync(resolvedOut, artifact.bytes);
    console.log(
      JSON.stringify(
        {
          ok: true,
          format,
          outPath: resolvedOut,
          byteLength: artifact.bytes.byteLength,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'init') {
    const partNumber = getFlag(args, '--part') ?? '';
    const partName = getFlag(args, '--name') ?? '';
    const unitsFlag = getFlag(args, '--units');
    const calloutsRaw = getFlag(args, '--callouts') ?? '';
    const outPath = getFlag(args, '--out');
    const callouts = calloutsRaw ? calloutsRaw.split(';').map((s) => s.trim()).filter(Boolean) : [];
    const created = createProjectTemplateTool({
      partNumber,
      partName,
      units: unitsFlag === 'in' || unitsFlag === 'mm' ? unitsFlag : undefined,
      callouts,
    });
    if (outPath) {
      writeFileSync(resolve(outPath), created.projectJson, 'utf8');
      console.log(
        JSON.stringify({ ok: true, outPath: resolve(outPath), balloonCount: created.balloonCount }, null, 2)
      );
    } else {
      console.log(created.projectJson);
    }
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run with --help for usage.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
