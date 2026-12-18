import JSZip from 'jszip';
import { PDFDocument, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_FORM_1,
  DEFAULT_FAIR_FORM_2,
  DEFAULT_NUMBERING_CONFIG,
  DEFAULT_SHOP_TEMPLATE,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type BalloonStylePreset,
  type FairHeader,
} from '../../types';
import { getRegisteredAutoDetectProviders } from '../autoBalloon';
import {
  generateFullInspectionPackageZip,
  generatePerSheetPdfZip,
} from '../exportBatch';
import { exportSingleSheetPdfBytes } from '../exportPdf';
import {
  computeSauvolaMask,
  extractTextRegionsFromMask,
  stripLongCadLines,
} from '../scanDetector';
import {
  BUILT_IN_BALLOON_PRESETS,
  parseStylePresetsJson,
  serializeStylePresetsJson,
} from '../stylePresets';

const HEADER: FairHeader = {
  partNumber: 'PB-9001-A',
  partName: 'Hydraulic Manifold',
  serialNumber: 'SN-101',
  fairIdentifier: 'FAIR-2026-99',
};

const BALLOONS: BalloonItem[] = [
  {
    id: 'b1',
    charNo: '1',
    page: 1,
    x: 0.3,
    y: 0.3,
    box: { x: 0.2, y: 0.32, w: 0.1, h: 0.04 },
    source: 'pdf-text',
    refLocation: 'Sht 1, Zone C6',
    designator: 'Key',
    requirement: '2X Ø.500 ±.002',
    results: '0.5005',
    tooling: 'Bore Gage',
    ncrNumber: '',
    comments: '',
    qty: '2',
    featureType: 'Diameter',
    nominal: '.500',
    tolPlus: '+0.002',
    tolMinus: '-0.002',
    min: '0.498',
    max: '0.502',
    units: 'in',
    inspectionMethod: 'Bore Gage',
    measuredValues: ['0.5005', '0.5001', '0.5003'],
  },
  {
    id: 'b2',
    charNo: '2',
    page: 2,
    x: 0.5,
    y: 0.4,
    box: { x: 0.4, y: 0.42, w: 0.1, h: 0.04 },
    source: 'pdf-text',
    refLocation: 'Sht 2, Zone C4',
    designator: '',
    requirement: '1.250 ±.005',
    results: '1.251',
    tooling: 'Caliper',
    ncrNumber: '',
    comments: '',
    qty: '1',
    featureType: 'Linear',
    nominal: '1.250',
    tolPlus: '+0.005',
    tolMinus: '-0.005',
    min: '1.245',
    max: '1.255',
    units: 'in',
    inspectionMethod: 'Caliper',
    measuredValues: ['1.251', '', ''],
  },
];

describe('Pro Extras: Sauvola Scan Detector, Style Presets, and Multi-Sheet ZIP Batch Export', () => {
  it('applies Sauvola adaptive binarization, strips long CAD lines, and isolates text islands', () => {
    const w = 160;
    const h = 100;
    const gray = new Uint8Array(w * h);

    // Unevenly lit scan background: left side bright (245), right side shadowed gray (180)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        gray[y * w + x] = Math.round(245 - (x / w) * 65);
      }
    }

    // Draw a long horizontal CAD border/dimension line (120px long at y=20)
    for (let x = 15; x < 135; x++) {
      gray[20 * w + x] = 25;
    }
    // Draw a long vertical CAD part outline (70px tall at x=25)
    for (let y = 15; y < 85; y++) {
      gray[y * w + 25] = 25;
    }

    // Draw a synthetic dimension text block inside the shadowed right half (x=80..120, y=50..60)
    for (let gx = 80; gx <= 116; gx += 6) {
      for (let dy = 0; dy < 9; dy++) {
        gray[(50 + dy) * w + gx] = 35;
        gray[(50 + dy) * w + gx + 1] = 35;
      }
    }

    const sauvola = computeSauvolaMask(gray, w, h, 9, 0.22);
    // Both the long CAD line and the shadowed text strokes are captured by Sauvola
    expect(sauvola[20 * w + 60]).toBe(1);
    expect(sauvola[54 * w + 92]).toBe(1);

    // Strip long CAD lines (>= 26px)
    const textOnly = stripLongCadLines(sauvola, w, h, 26);
    expect(textOnly[20 * w + 60]).toBe(0); // horizontal CAD line stripped
    expect(textOnly[45 * w + 25]).toBe(0); // vertical CAD line stripped
    expect(textOnly[54 * w + 92]).toBe(1); // short text stroke preserved

    // Connected-component extraction finds the clean text cluster
    const regions = extractTextRegionsFromMask(textOnly, w, h);
    expect(regions.length).toBe(1);
    expect(regions[0].x0).toBeGreaterThanOrEqual(72);
    expect(regions[0].x1).toBeLessThanOrEqual(125);
    expect(regions[0].y0).toBeGreaterThanOrEqual(45);
    expect(regions[0].y1).toBeLessThanOrEqual(66);

    // Confirm Sauvola scan provider is registered in autoBalloon registry
    const providerIds = getRegisteredAutoDetectProviders().map((p) => p.id);
    expect(providerIds).toContain('sauvola-scan');
  });

  it('provides built-in presets and round-trips custom balloon style presets JSON', () => {
    expect(BUILT_IN_BALLOON_PRESETS.length).toBeGreaterThanOrEqual(5);

    const custom: BalloonStylePreset[] = [
      ...BUILT_IN_BALLOON_PRESETS,
      {
        id: 'custom-boeing-hex',
        name: 'Boeing FAIR Hex',
        builtIn: false,
        style: {
          ...DEFAULT_BALLOON_STYLE,
          shape: 'hexagon',
          strokeColor: '#059669',
          fillColor: '#ECFDF5',
          textColor: '#065F46',
          leaderStyle: 'arrow',
          radiusPx: 15,
        },
      },
    ];

    const json = serializeStylePresetsJson(custom);
    const parsed = parseStylePresetsJson(json);
    // Only custom presets are exported (built-in excluded)
    expect(parsed).toHaveLength(1);
    expect(parsed[0].name).toBe('Boeing FAIR Hex');
    expect(parsed[0].style.shape).toBe('hexagon');
    expect(parsed[0].style.leaderStyle).toBe('arrow');
  });

  it('exports single-sheet rotated PDF, batch per-sheet PDFs ZIP, and complete FAIR Inspection Package ZIP', async () => {
    const srcDoc = await PDFDocument.create();
    srcDoc.addPage([1224, 792]);
    const p2 = srcDoc.addPage([792, 1224]);
    p2.setRotation(degrees(90));
    const originalBytes = await srcDoc.save();

    // 1. Single-sheet export of Sheet 2 preserves 90° rotation as 1-page PDF
    const sheet2Bytes = await exportSingleSheetPdfBytes(
      originalBytes,
      2,
      BALLOONS,
      DEFAULT_BALLOON_STYLE
    );
    const sheet2Doc = await PDFDocument.load(sheet2Bytes);
    expect(sheet2Doc.getPageCount()).toBe(1);
    expect(sheet2Doc.getPage(0).getRotation().angle).toBe(90);

    // 2. Per-sheet PDF batch ZIP contains 2 individual valid PDFs
    const batchZipBytes = await generatePerSheetPdfZip(
      originalBytes,
      BALLOONS,
      DEFAULT_BALLOON_STYLE,
      'PB-9001-A'
    );
    const batchZip = await JSZip.loadAsync(batchZipBytes);
    const batchFiles = Object.keys(batchZip.files).sort();
    expect(batchFiles).toEqual(['PB-9001-A_sheet_01.pdf', 'PB-9001-A_sheet_02.pdf']);

    // 3. Full Inspection Package ZIP bundles all PDFs, sheets/, AS9102 FAIR, Shop Sheet, CSV, and JSON
    const pkgZipBytes = await generateFullInspectionPackageZip({
      originalPdfBytes: originalBytes,
      fileName: 'PB-9001-A.pdf',
      stem: 'PB-9001-A',
      fairHeader: HEADER,
      fairForm1: DEFAULT_FAIR_FORM_1,
      fairForm2: DEFAULT_FAIR_FORM_2,
      shopTemplate: DEFAULT_SHOP_TEMPLATE,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
      balloonStyle: DEFAULT_BALLOON_STYLE,
      numbering: DEFAULT_NUMBERING_CONFIG,
      balloons: BALLOONS,
    });
    const pkgZip = await JSZip.loadAsync(pkgZipBytes);
    const pkgFiles = Object.keys(pkgZip.files);
    expect(pkgFiles).toContain('PB-9001-A_ballooned_all_sheets.pdf');
    expect(pkgFiles).toContain('sheets/PB-9001-A_sheet_01.pdf');
    expect(pkgFiles).toContain('sheets/PB-9001-A_sheet_02.pdf');
    expect(pkgFiles).toContain('PB-9001-A_AS9102_FAIR_Package.xlsx');
    expect(pkgFiles).toContain('PB-9001-A_Shop_Inspection.xlsx');
    expect(pkgFiles).toContain('PB-9001-A_inspection.csv');
    expect(pkgFiles).toContain('PB-9001-A.balloon.json');

    // Verify nested sheet 2 PDF inside ZIP is loadable and rotated 90°
    const nestedSheet2 = await pkgZip.file('sheets/PB-9001-A_sheet_02.pdf')?.async('uint8array');
    expect(nestedSheet2).toBeDefined();
    if (nestedSheet2) {
      const parsedSheet2 = await PDFDocument.load(nestedSheet2);
      expect(parsedSheet2.getPageCount()).toBe(1);
      expect(parsedSheet2.getPage(0).getRotation().angle).toBe(90);
    }
  });
});
