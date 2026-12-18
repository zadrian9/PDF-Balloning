import ExcelJS from 'exceljs';
import { PDFDocument, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { parseProjectJson, serializeProjectJson } from '../../state/persistence';
import {
  DEFAULT_BALLOON_STYLE,
  DEFAULT_TOLERANCES,
  DEFAULT_ZONE_GRID,
  type BalloonItem,
  type FairHeader,
} from '../../types';
import {
  generateAs9102Form3Workbook,
  generateInspectionCsv,
  generateShopSheetWorkbook,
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

    // Row 5 = first characteristic
    expect(ws.getCell('A5').value).toBe('1');
    expect(ws.getCell('F5').value).toBe('.250');
    expect(ws.getCell('I5').value).toBe('0.249');
    expect(ws.getCell('J5').value).toBe('0.252');
    expect(ws.getCell('M5').value).toBe('0.2505');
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
});
