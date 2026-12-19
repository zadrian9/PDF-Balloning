import { parseProjectJson, serializeProjectJson } from '../state/persistence';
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
  type FairHeader,
  type Iso2768LinearClass,
  type ToleranceDefaults,
} from '../types';
import { mergeCmmRowsIntoBalloons, parseCmmResultsCsv } from '../utils/cmmImport';
import { computeDrawingZone } from '../utils/coordinateMath';
import {
  getDefaultDecimalTableForUnits,
  parseDimensionCallout,
  type ParsedDimension,
} from '../utils/dimensionParser';
import {
  generateAs9102FullFairWorkbook,
  generateInspectionCsv,
  generateShopSheetWorkbook,
} from '../utils/exportExcel';
import { generatePrintableFairPdfReport } from '../utils/exportPdfReport';
import { evaluateFairReadiness, type FairReadinessReport } from '../utils/fairReadiness';
import { lookupIso286Fit, type Iso286FitResult } from '../utils/iso286';

export type HeadlessExportFormat = 'as9102' | 'shop' | 'pdf-report' | 'csv';

export interface ParseCalloutOptions {
  units?: 'in' | 'mm';
  mode?: 'asme-decimal' | 'iso-2768';
  isoLinearClass?: Iso2768LinearClass;
}

export function buildToleranceDefaults(options?: ParseCalloutOptions): ToleranceDefaults {
  const units = options?.units ?? DEFAULT_TOLERANCES.units;
  return {
    ...DEFAULT_TOLERANCES,
    units,
    unitPreference: options?.units ?? 'auto',
    mode: options?.mode ?? DEFAULT_TOLERANCES.mode,
    isoLinearClass: options?.isoLinearClass ?? DEFAULT_TOLERANCES.isoLinearClass,
    decimal: getDefaultDecimalTableForUnits(units),
  };
}

export function parseCalloutTool(
  callout: string,
  options?: ParseCalloutOptions
): ParsedDimension {
  return parseDimensionCallout(callout, buildToleranceDefaults(options));
}

export function lookupIso286Tool(nominalMm: number, fitClass: string): Iso286FitResult | null {
  return lookupIso286Fit(nominalMm, fitClass);
}

export interface CreateProjectTemplateInput {
  fileName?: string;
  partNumber?: string;
  partName?: string;
  serialNumber?: string;
  fairIdentifier?: string;
  drawingNumber?: string;
  drawingRevisionLevel?: string;
  organizationName?: string;
  units?: 'in' | 'mm';
  callouts?: string[];
}

export function createProjectTemplateTool(input: CreateProjectTemplateInput): {
  projectJson: string;
  balloonCount: number;
} {
  const tolerances = buildToleranceDefaults({ units: input.units });
  const fairHeader: FairHeader = {
    ...DEFAULT_FAIR_HEADER,
    partNumber: input.partNumber ?? '',
    partName: input.partName ?? '',
    serialNumber: input.serialNumber ?? '',
    fairIdentifier: input.fairIdentifier ?? '',
  };
  const fairForm1 = {
    ...DEFAULT_FAIR_FORM_1,
    drawingNumber: input.drawingNumber ?? '',
    drawingRevisionLevel: input.drawingRevisionLevel ?? '',
    organizationName: input.organizationName ?? '',
  };

  const callouts = (input.callouts ?? []).map((c) => c.trim()).filter(Boolean);
  const balloons: BalloonItem[] = callouts.map((raw, idx) => {
    const parsed = parseDimensionCallout(raw, tolerances);
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = Math.min(0.9, 0.15 + col * 0.22);
    const y = Math.min(0.88, 0.18 + row * 0.14);
    return {
      id: `b-cli-${idx + 1}`,
      charNo: String(idx + 1),
      page: 1,
      x,
      y,
      source: 'manual',
      deltaStatus: '',
      refLocation: computeDrawingZone(x, y, 1, DEFAULT_ZONE_GRID),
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
      measuredValues: Array.from({ length: DEFAULT_SHOP_TEMPLATE.sampleCount }, () => ''),
    };
  });

  const projectJson = serializeProjectJson({
    fileName: input.fileName || `${input.partNumber || 'drawing'}.pdf`,
    fairHeader,
    fairForm1,
    fairForm2: DEFAULT_FAIR_FORM_2,
    shopTemplate: DEFAULT_SHOP_TEMPLATE,
    tolerances,
    zoneGrid: DEFAULT_ZONE_GRID,
    balloonStyle: DEFAULT_BALLOON_STYLE,
    numbering: DEFAULT_NUMBERING_CONFIG,
    exportBranding: DEFAULT_EXPORT_BRANDING,
    balloons,
    revisionClouds: [],
  });

  return { projectJson, balloonCount: balloons.length };
}

export function auditFairProjectTool(projectJsonText: string): {
  fileName: string;
  partNumber: string;
  report: FairReadinessReport;
} {
  const project = parseProjectJson(projectJsonText);
  const sampleCount = project.shopTemplate?.sampleCount ?? DEFAULT_SHOP_TEMPLATE.sampleCount;
  const report = evaluateFairReadiness({
    fairHeader: project.fairHeader,
    fairForm1: { ...DEFAULT_FAIR_FORM_1, ...(project.fairForm1 ?? {}) },
    fairForm2: { ...DEFAULT_FAIR_FORM_2, ...(project.fairForm2 ?? {}) },
    balloons: project.balloons,
    shopSampleCount: sampleCount,
    numbering: { ...DEFAULT_NUMBERING_CONFIG, ...(project.numbering ?? {}) },
  });
  return {
    fileName: project.fileName,
    partNumber: project.fairHeader.partNumber,
    report,
  };
}

export function importCmmIntoProjectTool(
  projectJsonText: string,
  csvText: string
): {
  projectJson: string;
  matchedCharacteristics: number;
  importedMeasurements: number;
  skippedRows: number;
  suggestedSampleCount: number;
} {
  const project = parseProjectJson(projectJsonText);
  const currentTemplate = { ...DEFAULT_SHOP_TEMPLATE, ...(project.shopTemplate ?? {}) };
  const rows = parseCmmResultsCsv(csvText);
  const summary = mergeCmmRowsIntoBalloons(
    project.balloons,
    rows,
    currentTemplate.sampleCount
  );

  const nextTemplate =
    summary.suggestedSampleCount > currentTemplate.sampleCount
      ? { ...currentTemplate, sampleCount: summary.suggestedSampleCount }
      : currentTemplate;

  const projectJson = serializeProjectJson({
    fileName: project.fileName,
    fairHeader: project.fairHeader,
    fairForm1: { ...DEFAULT_FAIR_FORM_1, ...(project.fairForm1 ?? {}) },
    fairForm2: { ...DEFAULT_FAIR_FORM_2, ...(project.fairForm2 ?? {}) },
    shopTemplate: nextTemplate,
    tolerances: project.tolerances,
    zoneGrid: project.zoneGrid,
    balloonStyle: project.balloonStyle,
    numbering: { ...DEFAULT_NUMBERING_CONFIG, ...(project.numbering ?? {}) },
    exportBranding: project.exportBranding,
    balloons: summary.updatedBalloons,
    revisionClouds: project.revisionClouds ?? [],
  });

  return {
    projectJson,
    matchedCharacteristics: summary.matchedCharacteristics,
    importedMeasurements: summary.importedMeasurements,
    skippedRows: summary.skippedRows,
    suggestedSampleCount: summary.suggestedSampleCount,
  };
}

export async function exportFairArtifactTool(
  projectJsonText: string,
  format: HeadlessExportFormat
): Promise<{ bytes: Uint8Array; defaultExtension: string; mimeType: string }> {
  const project = parseProjectJson(projectJsonText);
  const fairForm1 = { ...DEFAULT_FAIR_FORM_1, ...(project.fairForm1 ?? {}) };
  const fairForm2 = { ...DEFAULT_FAIR_FORM_2, ...(project.fairForm2 ?? {}) };
  const shopTemplate = { ...DEFAULT_SHOP_TEMPLATE, ...(project.shopTemplate ?? {}) };

  if (format === 'as9102') {
    const bytes = await generateAs9102FullFairWorkbook(
      project.fairHeader,
      fairForm1,
      fairForm2,
      project.balloons
    );
    return {
      bytes,
      defaultExtension: '.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  if (format === 'shop') {
    const bytes = await generateShopSheetWorkbook(
      project.fairHeader,
      project.balloons,
      project.tolerances,
      project.fileName,
      shopTemplate
    );
    return {
      bytes,
      defaultExtension: '.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  if (format === 'pdf-report') {
    const bytes = await generatePrintableFairPdfReport({
      fairHeader: project.fairHeader,
      fairForm1,
      fairForm2,
      balloons: project.balloons,
      tolerances: project.tolerances,
      shopTemplate,
      fileName: project.fileName,
      exportBranding: project.exportBranding,
    });
    return {
      bytes,
      defaultExtension: '.pdf',
      mimeType: 'application/pdf',
    };
  }

  const csv = generateInspectionCsv(project.fairHeader, project.balloons);
  return {
    bytes: new TextEncoder().encode(csv),
    defaultExtension: '.csv',
    mimeType: 'text/csv',
  };
}
