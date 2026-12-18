import ExcelJS from 'exceljs';
import { PDFDocument, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { parseProjectJson, serializeProjectJson } from '../../state/persistence';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_FAIR_FORM_1,
  DEFAULT_FAIR_FORM_2,
  DEFAULT_SHOP_TEMPLATE,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type FairHeader,
} from '../../types';
import {
  generateAs9102Form3Workbook,
  generateAs9102FullFairWorkbook,
  generateInspectionCsv,
  generateShopSheetWorkbook,
  parseShopTemplateJson,
  serializeShopTemplateJson,
} from '../exportExcel';
import { exportBalloonedPdfBytes } from '../exportPdf';

const SAMPLE_HEADER: FairHeader = {
  partNumber: 'PB-4420-C',
  partName: 'Actuator Bracket',
  serialNumber: 'SN-042',
  fairIdentifier: 'FAIR-2026-01',
};

const SAMPLE_BALLOONS: BalloonItem[] = [
  {
    id: 'b-1',
    charNo: '1',
    page: 1,
    x: 0.35,
    y: 0.25,
    box: { x: 0.25, y: 0.26, w: 0.08, h: 0.04 },
    source: 'pdf-text',
    refLocation: 'Sht 1, Zone D6',
    designator: 'Critical',
    requirement: '4X Ø.250 +.002/-.001',
    results: '0.2505',
    tooling: 'Pin Gage',
    ncrNumber: '',
    comments: 'All 4 holes verified',
    qty: '4',
    featureType: 'Diameter',
    nominal: '.250',
    tolPlus: '+.002',
    tolMinus: '-.001',
    min: '0.249',
    max: '0.252',
    units: 'in',
    inspectionMethod: 'Pin Gage',
    measuredValues: ['0.2505', '0.2502', '0.2504'],
  },
  {
    id: 'b-2',
    charNo: '2',
    page: 2,
    x: 0.6,
    y: 0.4,
    box: { x: 0.5, y: 0.42, w: 0.08, h: 0.04 },
    source: 'pdf-text',
    refLocation: 'Sht 2, Zone C4',
    designator: 'Major',
    requirement: '1.875 ±.003',
    results: '1.874',
    tooling: 'Micrometer',
    ncrNumber: '',
    comments: '',
    qty: '1',
    featureType: 'Linear',
    nominal: '1.875',
    tolPlus: '+0.003',
    tolMinus: '-0.003',
    min: '1.872',
    max: '1.878',
    units: 'in',
    inspectionMethod: 'Micrometer',
    measuredValues: ['1.874', '', ''],
  },
];

describe('Local Vector PDF, ExcelJS, CSV, and JSON Exports', () => {
  it('stamps vector balloons onto 0° and 90° rotated PDF pages without mutating original bytes', async () => {
    const srcDoc = await PDFDocument.create();
    srcDoc.addPage([1224, 792]); // Page 1: 0°
    const p2 = srcDoc.addPage([792, 1224]);
    p2.setRotation(degrees(90)); // Page 2: 90°
    const originalBytes = await srcDoc.save();
    const originalLen = originalBytes.byteLength;

    const exportedBytes = await exportBalloonedPdfBytes(
      originalBytes,
      SAMPLE_BALLOONS,
      DEFAULT_BALLOON_STYLE
    );

    // Original buffer untouched
    expect(originalBytes.byteLength).toBe(originalLen);

    // Exported PDF loads cleanly and preserves pages & rotation
    const outDoc = await PDFDocument.load(exportedBytes);
    expect(outDoc.getPageCount()).toBe(2);
    expect(outDoc.getPage(0).getRotation().angle).toBe(0);
    expect(outDoc.getPage(1).getRotation().angle).toBe(90);
    expect(exportedBytes.byteLength).toBeGreaterThan(originalLen);
  });

  it('generates valid AS9102 Rev C Form 3 .xlsx with Fields 1-12 intact', async () => {
    const xlsxBytes = await generateAs9102Form3Workbook(SAMPLE_HEADER, SAMPLE_BALLOONS);
    expect(xlsxBytes.byteLength).toBeGreaterThan(2000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes.buffer as ArrayBuffer);
    const ws = wb.getWorksheet('Form 3 - Characteristics');
    expect(ws).toBeDefined();
    if (!ws) return;

    // Header Fields 1-4
    expect(ws.getCell('A3').value).toBe('PB-4420-C');
    expect(ws.getCell('C3').value).toBe('Actuator Bracket');
    expect(ws.getCell('E3').value).toBe('SN-042');
    expect(ws.getCell('G3').value).toBe('FAIR-2026-01');

    // Data Row 1 (Row 6) Fields 5-12
    expect(ws.getCell('A6').value).toBe('1');
    expect(ws.getCell('B6').value).toBe('Sht 1, Zone D6');
    expect(ws.getCell('C6').value).toBe('Critical');
    expect(ws.getCell('D6').value).toBe('4X Ø.250 +.002/-.001');
    expect(ws.getCell('E6').value).toBe('0.2505');
    expect(ws.getCell('F6').value).toBe('Pin Gage');
    expect(ws.getCell('H6').value).toBe('All 4 holes verified');
  });

  it('generates valid Shop Floor Inspection Sheet .xlsx with Min/Max and Measured columns', async () => {
    const xlsxBytes = await generateShopSheetWorkbook(
      SAMPLE_HEADER,
      SAMPLE_BALLOONS,
      DEFAULT_TOLERANCES,
      'bracket.pdf'
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes.buffer as ArrayBuffer);
    const ws = wb.getWorksheet('Shop Inspection Sheet');
    expect(ws).toBeDefined();
    if (!ws) return;

    // Row 5 = first characteristic (numeric values for live Excel Pass/Fail formulas)
    expect(ws.getCell('A5').value).toBe('1');
    expect(ws.getCell('F5').value).toBe(0.25);
    expect(ws.getCell('I5').value).toBe(0.249);
    expect(ws.getCell('J5').value).toBe(0.252);
    expect(ws.getCell('M5').value).toBe(0.2505);
  });

  it('generates properly escaped CSV and round-trips .balloon.json cleanly', () => {
    const csv = generateInspectionCsv(SAMPLE_HEADER, SAMPLE_BALLOONS);
    expect(csv).toContain('Char. No.');
    expect(csv).toContain('"Sht 1, Zone D6"');
    expect(csv).toContain('4X Ø.250 +.002/-.001');

    const json = serializeProjectJson({
      fileName: 'bracket.pdf',
      fairHeader: SAMPLE_HEADER,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
      balloonStyle: DEFAULT_BALLOON_STYLE,
      balloons: SAMPLE_BALLOONS,
    });
    const parsed = parseProjectJson(json);
    expect(parsed.version).toBe(1);
    expect(parsed.fairHeader.partNumber).toBe('PB-4420-C');
    expect(parsed.balloons).toHaveLength(2);
    expect(parsed.balloons[0].requirement).toBe('4X Ø.250 +.002/-.001');
  });

  it('loads the 2-sheet sample CAD PDF via PDF.js legacy and extracts vector text cleanly', async () => {
    const {
      extractFullPageVectorText,
      extractVectorTextInBox,
      generateSampleEngineeringPdf,
      loadPdfDocument,
    } = await import('../pdfEngine');

    const sampleBytes = await generateSampleEngineeringPdf();
    const doc = await loadPdfDocument(sampleBytes);
    expect(doc.numPages).toBe(2);

    const sheet1Text = await extractFullPageVectorText(doc, 1);
    expect(sheet1Text).toContain('DIMENSIONS ARE IN INCHES');
    expect(sheet1Text).toContain('4.500 +/-.005');

    // Box around the "4.500 +/-.005" callout on Sheet 1 (x=375..490, y=560 in 1224x792)
    const boxText = await extractVectorTextInBox(doc, 1, {
      x: 0.29,
      y: 0.26,
      w: 0.14,
      h: 0.06,
    });
    expect(boxText).toContain('4.500');

    // Sheet 2 is 90° rotated and should also extract vector text
    const sheet2Text = await extractFullPageVectorText(doc, 2);
    expect(sheet2Text).toContain('1.875 +/-.003');
  });

  it('stamps hexagon, square, and flag vector shapes with arrowheads onto 90° and 270° rotated PDFs', async () => {
    const srcDoc = await PDFDocument.create();
    const p1 = srcDoc.addPage([792, 1224]);
    p1.setRotation(degrees(90));
    const p2 = srcDoc.addPage([792, 1224]);
    p2.setRotation(degrees(270));
    const originalBytes = await srcDoc.save();

    for (const shape of ['hexagon', 'square', 'flag'] as const) {
      const exported = await exportBalloonedPdfBytes(originalBytes, SAMPLE_BALLOONS, {
        ...DEFAULT_BALLOON_STYLE,
        shape,
        leaderStyle: 'arrow',
        fillOpacity: 0.85,
        fontScale: 1.15,
      });
      const outDoc = await PDFDocument.load(exported);
      expect(outDoc.getPageCount()).toBe(2);
      expect(outDoc.getPage(0).getRotation().angle).toBe(90);
      expect(outDoc.getPage(1).getRotation().angle).toBe(270);
      expect(exported.byteLength).toBeGreaterThan(originalBytes.byteLength);
    }
  });

  it('renumbers grouped sub-balloons cleanly in both decimal (2.1/2.2) and alpha (2A/2B) modes', async () => {
    const { renumberPreservingGroups } = await import('../../state/useProjectStore');
    const grouped: BalloonItem[] = [
      { ...SAMPLE_BALLOONS[0], id: 'i-1', charNo: '9' },
      { ...SAMPLE_BALLOONS[1], id: 'i-2', charNo: '10', groupId: 'grp-a' },
      { ...SAMPLE_BALLOONS[1], id: 'i-3', charNo: '11', groupId: 'grp-a' },
      { ...SAMPLE_BALLOONS[0], id: 'i-4', charNo: '12' },
    ];

    const dec = renumberPreservingGroups(grouped, 'decimal');
    expect(dec.map((b) => b.charNo)).toEqual(['1', '2.1', '2.2', '3']);

    const alpha = renumberPreservingGroups(grouped, 'alpha');
    expect(alpha.map((b) => b.charNo)).toEqual(['1', '2A', '2B', '3']);
  });

  it('generates full 3-tab AS9102 Rev C FAIR workbook (Forms 1, 2, 3) with formula-synced Fields 1-4 and Delta FAIR tagging', async () => {
    const form1 = {
      ...DEFAULT_FAIR_FORM_1,
      partRevisionLevel: 'C',
      drawingNumber: 'DWG-PB-4420',
      drawingRevisionLevel: 'C',
      organizationName: 'Apex Precision Aero',
      faiType: 'Partial' as const,
      baselinePartNumber: 'PB-4420-B',
      partialFaiReason: 'Revision C hole tolerance tightened',
      subAssemblies: [
        {
          id: 'sub-1',
          partNumber: 'PB-4420-BUSH',
          partName: 'Press-Fit Bushing',
          partType: 'Detail' as const,
          supplier: 'Apex Precision',
          fairIdentifier: 'FAIR-2026-01A',
        },
      ],
    };

    const form2 = {
      ...DEFAULT_FAIR_FORM_2,
      items: [
        {
          id: 'mat-1',
          category: 'Material' as const,
          name: '6061-T651 Aluminum Plate',
          specification: 'AMS-QQ-A-250/11',
          code: 'MAT-01',
          supplier: 'Pacific Metals Inc.',
          customerApproval: 'Yes' as const,
          certNumber: 'COC-88219',
          functionalTestNo: '',
          acceptanceReportNo: '',
          comments: 'Mill cert attached',
        },
      ],
    };

    const deltaBalloons: BalloonItem[] = [
      { ...SAMPLE_BALLOONS[0], deltaStatus: 'Modified' },
      { ...SAMPLE_BALLOONS[1], deltaStatus: 'Added' },
    ];

    const bytes = await generateAs9102FullFairWorkbook(SAMPLE_HEADER, form1, form2, deltaBalloons);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer as ArrayBuffer);

    const ws1 = wb.getWorksheet('Form 1 - Part Accountability');
    const ws2 = wb.getWorksheet('Form 2 - Product Accountability');
    const ws3 = wb.getWorksheet('Form 3 - Characteristics');
    expect(ws1).toBeDefined();
    expect(ws2).toBeDefined();
    expect(ws3).toBeDefined();
    if (!ws1 || !ws2 || !ws3) return;

    // Form 1 owns Fields 1-4
    expect(ws1.getCell('A3').value).toBe('PB-4420-C');
    expect(ws1.getCell('C3').value).toBe('Actuator Bracket');
    expect(ws1.getCell('E3').value).toBe('SN-042');
    expect(ws1.getCell('G3').value).toBe('FAIR-2026-01');

    // Form 2 & Form 3 Fields 1-4 cross-link via live Excel formulas to Form 1
    expect(ws2.getCell('A3').value).toMatchObject({
      formula: "'Form 1 - Part Accountability'!A3",
      result: 'PB-4420-C',
    });
    expect(ws3.getCell('A3').value).toMatchObject({
      formula: "'Form 1 - Part Accountability'!A3",
      result: 'PB-4420-C',
    });
    expect(ws3.getCell('G3').value).toMatchObject({
      formula: "'Form 1 - Part Accountability'!G3",
      result: 'FAIR-2026-01',
    });

    // Form 2 row present
    expect(ws2.getCell('A6').value).toBe('Material');
    expect(ws2.getCell('B6').value).toBe('6061-T651 Aluminum Plate');

    // Form 3 Delta FAIR comments tagged
    expect(String(ws3.getCell('H6').value)).toContain('[MODIFIED]');
    expect(String(ws3.getCell('H7').value)).toContain('[ADDED]');
  });

  it('generates customizable Shop Inspection Sheet with N=5 samples, live Pass/Fail formula, and JSON template round-trip', async () => {
    const customTemplate = {
      ...DEFAULT_SHOP_TEMPLATE,
      name: 'First Piece N=5',
      sampleCount: 5 as const,
      includePassFailFormula: true,
      highlightOutOfTolerance: true,
      columns: DEFAULT_SHOP_TEMPLATE.columns.map((c) =>
        c.key === 'refLocation' ? { ...c, visible: false } : c
      ),
    };

    // Round-trip template JSON
    const serialized = serializeShopTemplateJson(customTemplate);
    const parsedTpl = parseShopTemplateJson(serialized);
    expect(parsedTpl.name).toBe('First Piece N=5');
    expect(parsedTpl.sampleCount).toBe(5);
    expect(parsedTpl.columns.find((c) => c.key === 'refLocation')?.visible).toBe(false);

    const balloonsWithFail: BalloonItem[] = [
      { ...SAMPLE_BALLOONS[0], measuredValues: ['0.2505', '0.2501', '0.2510', '', ''] }, // PASS
      { ...SAMPLE_BALLOONS[1], measuredValues: ['1.885', '', '', '', ''] }, // FAIL (> max 1.878)
      {
        ...SAMPLE_BALLOONS[1],
        id: 'b-3',
        charNo: '3',
        requirement: 'R.030 MAX',
        min: '',
        max: '0.030',
        measuredValues: ['0.025', '', '', '', ''], // One-sided MAX-only PASS
      },
    ];

    const bytes = await generateShopSheetWorkbook(
      SAMPLE_HEADER,
      balloonsWithFail,
      DEFAULT_TOLERANCES,
      'bracket.pdf',
      customTemplate
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer as ArrayBuffer);
    const ws = wb.getWorksheet('Shop Inspection Sheet');
    expect(ws).toBeDefined();
    if (!ws) return;

    // Header row 4 should contain Measured 5 and Pass / Fail, and omit hidden Zone/Ref
    const headers: string[] = [];
    ws.getRow(4).eachCell((cell) => headers.push(String(cell.value ?? '')));
    expect(headers).not.toContain('Zone / Ref');
    expect(headers).toContain('Measured 5');
    expect(headers).toContain('Pass / Fail');

    const statusColIdx = headers.indexOf('Pass / Fail') + 1;
    const row1Status = ws.getRow(5).getCell(statusColIdx).value as {
      formula?: string;
      result?: string;
    };
    const row2Status = ws.getRow(6).getCell(statusColIdx).value as {
      formula?: string;
      result?: string;
    };
    const row3Status = ws.getRow(7).getCell(statusColIdx).value as {
      formula?: string;
      result?: string;
    };
    expect(row1Status.formula).toContain('MIN(');
    expect(row1Status.formula).toContain('MAX(');
    expect(row1Status.result).toBe('PASS');
    expect(row2Status.result).toBe('FAIL');
    expect(row3Status.result).toBe('PASS');
  });
});
