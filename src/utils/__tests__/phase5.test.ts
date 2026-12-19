import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { sanitizeExportBranding } from '../../state/persistence';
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
import { rotateNormalizedPoint, rotateNormalizedRect } from '../coordinateMath';
import { parseDimensionCallout } from '../dimensionParser';
import { generateFullInspectionPackageZip } from '../exportBatch';
import { exportBalloonedPdfBytes } from '../exportPdf';
import {
  generatePrintableFairPdfReport,
  toPdfReportSafeText,
} from '../exportPdfReport';
import { evaluateFairReadiness } from '../fairReadiness';
import { lookupIso286Fit } from '../iso286';
import { generateSampleEngineeringPdf, rotatePdfPageBytes } from '../pdfEngine';

function makeBalloon(overrides: Partial<BalloonItem>): BalloonItem {
  return {
    id: 'b-1',
    charNo: '1',
    page: 1,
    x: 0.5,
    y: 0.5,
    source: 'manual',
    refLocation: 'Sht 1, Zone B4',
    designator: '',
    requirement: 'Ø.500 ±.002',
    results: '0.500',
    tooling: 'CMM',
    ncrNumber: '',
    comments: '',
    qty: '1',
    featureType: 'Diameter',
    nominal: '.500',
    tolPlus: '+.002',
    tolMinus: '-.002',
    min: '0.498',
    max: '0.502',
    units: 'in',
    inspectionMethod: 'CMM',
    measuredValues: ['0.500', '', ''],
    ...overrides,
  };
}

describe('Phase 5 — Feature 3: ISO 286 Hole & Shaft Fit Lookup', () => {
  it('computes exact ISO 286-2 deviations for standard holes and shafts', () => {
    const h7_25 = lookupIso286Fit(25, 'H7');
    expect(h7_25).not.toBeNull();
    expect(h7_25?.upperDevMm).toBeCloseTo(0.021, 5);
    expect(h7_25?.lowerDevMm).toBeCloseTo(0, 5);

    const g6_25 = lookupIso286Fit(25, 'g6');
    expect(g6_25).not.toBeNull();
    expect(g6_25?.upperDevMm).toBeCloseTo(-0.007, 5);
    expect(g6_25?.lowerDevMm).toBeCloseTo(-0.020, 5);

    const h7_50 = lookupIso286Fit(50, 'H7');
    expect(h7_50).not.toBeNull();
    expect(h7_50?.upperDevMm).toBeCloseTo(0.025, 5);
    expect(h7_50?.lowerDevMm).toBeCloseTo(0, 5);

    // K7 uses ISO 286 Delta rule: ES = -ei(k) + Delta = -2 + (21 - 13) = +6 um, EI = -15 um
    const k7_25 = lookupIso286Fit(25, 'K7');
    expect(k7_25).not.toBeNull();
    expect(k7_25?.upperDevMm).toBeCloseTo(0.006, 5);
    expect(k7_25?.lowerDevMm).toBeCloseTo(-0.015, 5);

    // P7 for 18..30 mm: ei(p) = +22 um, Delta(IT7-IT6 = 8) -> ES = -14 um, EI = -35 um
    const p7_25 = lookupIso286Fit(25, 'P7');
    expect(p7_25).not.toBeNull();
    expect(p7_25?.upperDevMm).toBeCloseTo(-0.014, 5);
    expect(p7_25?.lowerDevMm).toBeCloseTo(-0.035, 5);

    const js7_20 = lookupIso286Fit(20, 'JS7');
    expect(js7_20).not.toBeNull();
    expect(js7_20?.upperDevMm).toBeCloseTo(0.0105, 5);
    expect(js7_20?.lowerDevMm).toBeCloseTo(-0.0105, 5);

    expect(lookupIso286Fit(600, 'H7')).toBeNull();
  });

  it('integrates ISO 286 fits into parseDimensionCallout without breaking thread parsing', () => {
    const hole = parseDimensionCallout('Ø25 H7', DEFAULT_TOLERANCES);
    expect(hole.featureType).toBe('Diameter');
    expect(hole.nominal).toBe('25');
    expect(hole.tolPlus).toBe('+0.021');
    expect(hole.tolMinus).toBe('0.000');
    expect(hole.min).toBe('25.000');
    expect(hole.max).toBe('25.021');
    expect(hole.units).toBe('mm');

    const shaft = parseDimensionCallout('12 g6', DEFAULT_TOLERANCES);
    expect(shaft.nominal).toBe('12');
    expect(shaft.tolPlus).toBe('-0.006');
    expect(shaft.tolMinus).toBe('-0.017');
    expect(shaft.min).toBe('11.983');
    expect(shaft.max).toBe('11.994');
    expect(shaft.units).toBe('mm');

    const fitPair = parseDimensionCallout('2X Ø50 H7/g6', DEFAULT_TOLERANCES);
    expect(fitPair.qty).toBe('2');
    expect(fitPair.featureType).toBe('Diameter');
    expect(fitPair.min).toBe('50.000');
    expect(fitPair.max).toBe('50.025');
    expect(fitPair.units).toBe('mm');

    // Metric threads like M6 x 1.0 must remain Thread, not ISO 286 M6 hole fit
    const thread = parseDimensionCallout('4X M6 x 1.0 - 6H', DEFAULT_TOLERANCES);
    expect(thread.featureType).toBe('Thread');
  });
});

describe('Phase 5 — Feature 2: Pre-Export FAIR Readiness Checker', () => {
  it('returns 100% customer-ready on a complete, compliant FAIR package', () => {
    const report = evaluateFairReadiness({
      fairHeader: {
        partNumber: 'PB-1000',
        partName: 'Actuator Bracket',
        serialNumber: 'SN-001',
        fairIdentifier: 'FAIR-2026-01',
      },
      fairForm1: {
        ...DEFAULT_FAIR_FORM_1,
        partRevisionLevel: 'C',
        drawingNumber: 'DWG-1000',
        drawingRevisionLevel: 'C',
        organizationName: 'Acme Aerospace',
        preparedBy: 'J. Inspector',
        faiType: 'Full',
        faiComplete: true,
      },
      fairForm2: {
        ...DEFAULT_FAIR_FORM_2,
        items: [
          {
            id: 'm1',
            category: 'Material',
            name: '7075-T651 Aluminum',
            specification: 'AMS-QQ-A-250/12',
            code: '',
            supplier: 'Alcoa',
            customerApproval: 'Yes',
            certNumber: 'CERT-99',
            functionalTestNo: '',
            acceptanceReportNo: '',
            comments: '',
          },
        ],
      },
      balloons: [
        makeBalloon({ id: 'b1', charNo: '1', designator: 'Critical', results: '0.500', measuredValues: ['0.500'] }),
        makeBalloon({ id: 'b2', charNo: '2', designator: 'Major', results: '0.501', measuredValues: ['0.501'] }),
      ],
      shopSampleCount: 1,
      numbering: DEFAULT_NUMBERING_CONFIG,
    });

    expect(report.readyForCustomer).toBe(true);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.scorePct).toBe(100);
  });

  it('flags blockers (missing headers, duplicates, FAIL without NCR, unmeasured Critical, faiComplete conflict) and warnings', () => {
    const report = evaluateFairReadiness({
      fairHeader: DEFAULT_FAIR_HEADER,
      fairForm1: {
        ...DEFAULT_FAIR_FORM_1,
        faiType: 'Partial',
        partialFaiReason: '',
        faiComplete: true,
      },
      fairForm2: DEFAULT_FAIR_FORM_2,
      balloons: [
        makeBalloon({
          id: 'b1',
          charNo: '1',
          designator: 'Critical',
          results: '',
          measuredValues: [''],
          tooling: '',
        }),
        makeBalloon({
          id: 'b2',
          charNo: '1', // duplicate
          results: '0.550', // out of tolerance
          measuredValues: ['0.550'],
          ncrNumber: '',
          tooling: '',
        }),
        makeBalloon({
          id: 'b3',
          charNo: '4', // skipped 2, 3
          results: '0.500',
          measuredValues: ['0.500'],
          tooling: 'Micrometer',
        }),
      ],
      shopSampleCount: 1,
      numbering: { ...DEFAULT_NUMBERING_CONFIG, freezeNumbering: false },
    });

    expect(report.readyForCustomer).toBe(false);
    expect(report.errorCount).toBeGreaterThanOrEqual(6);
    expect(report.warningCount).toBeGreaterThanOrEqual(3);
    const ids = report.issues.map((i) => i.id);
    expect(ids).toContain('hdr-part-no');
    expect(ids).toContain('f1-partial-reason');
    expect(ids).toContain('f1-fai-complete-conflict');
    expect(ids).toContain('num-dup-b2');
    expect(ids).toContain('fail-ncr-b2');
    expect(ids).toContain('crit-unmeas-b1');
    expect(ids).toContain('num-gaps');
  });
});

describe('Phase 5 — Feature 4: Per-Sheet PDF & Annotation Rotation', () => {
  it('rotates normalized points and rects accurately with 4x90° identity round-trip', () => {
    const pt = { x: 0.25, y: 0.8 };
    const cw1 = rotateNormalizedPoint(pt, 90);
    expect(cw1.x).toBeCloseTo(0.2, 6);
    expect(cw1.y).toBeCloseTo(0.25, 6);

    const back = rotateNormalizedPoint(cw1, -90);
    expect(back.x).toBeCloseTo(pt.x, 6);
    expect(back.y).toBeCloseTo(pt.y, 6);

    let box = { x: 0.1, y: 0.2, w: 0.3, h: 0.15 };
    for (let i = 0; i < 4; i++) {
      box = rotateNormalizedRect(box, 90);
    }
    expect(box.x).toBeCloseTo(0.1, 6);
    expect(box.y).toBeCloseTo(0.2, 6);
    expect(box.w).toBeCloseTo(0.3, 6);
    expect(box.h).toBeCloseTo(0.15, 6);
  });

  it('rotates only the targeted PDF sheet via pdf-lib /Rotate without affecting other sheets', async () => {
    const original = await generateSampleEngineeringPdf();
    const doc0 = await PDFDocument.load(original);
    const p1Before = doc0.getPage(0).getRotation().angle;
    const p2Before = doc0.getPage(1).getRotation().angle;

    const cwResult = await rotatePdfPageBytes(original, 1, 90);
    expect(cwResult.nextRotation).toBe((p1Before + 90) % 360);
    const doc1 = await PDFDocument.load(cwResult.bytes);
    expect(doc1.getPage(0).getRotation().angle).toBe((p1Before + 90) % 360);
    expect(doc1.getPage(1).getRotation().angle).toBe(p2Before);

    const ccwResult = await rotatePdfPageBytes(cwResult.bytes, 1, -90);
    expect(ccwResult.nextRotation).toBe(p1Before);
    const doc2 = await PDFDocument.load(ccwResult.bytes);
    expect(doc2.getPage(0).getRotation().angle).toBe(p1Before);
    expect(doc2.getPage(1).getRotation().angle).toBe(p2Before);
  });
});

describe('Phase 5 — Feature 5: Printable Vector PDF FAIR & Shop Report', () => {
  it('maps GD&T Unicode symbols to readable WinAnsi-safe ASCII tags', () => {
    expect(toPdfReportSafeText('[⌖ | Ø0.005 Ⓜ | A | B]')).toBe('[[POS] | Ø0.005 (M) | A | B]');
    expect(toPdfReportSafeText('⊥ 0.002 | A')).toBe('[PERP] 0.002 | A');
    expect(toPdfReportSafeText('⏥ 0.001')).toBe('[FLAT] 0.001');
    expect(toPdfReportSafeText('⌴Ø.500 ↧.250 ⌵Ø.600')).toBe('CBORE Ø.500 DEPTH .250 CSK Ø.600');
  });

  it('generates a paginated multi-page landscape Letter vector PDF report and bundles it in Full Package ZIP', async () => {
    const samplePdf = await generateSampleEngineeringPdf();
    const manyBalloons: BalloonItem[] = Array.from({ length: 28 }, (_, idx) =>
      makeBalloon({
        id: `b-${idx + 1}`,
        charNo: String(idx + 1),
        requirement: idx % 2 === 0 ? '[⌖ | Ø0.005 Ⓜ | A | B]' : 'Ø25 H7',
        nominal: idx % 2 === 0 ? '0.005' : '25',
        min: idx % 2 === 0 ? '0.000' : '25.000',
        max: idx % 2 === 0 ? '0.005' : '25.021',
        results: idx === 3 ? '25.050' : idx % 2 === 0 ? '0.002' : '25.010',
        measuredValues: [idx === 3 ? '25.050' : idx % 2 === 0 ? '0.002' : '25.010', '', ''],
        ncrNumber: idx === 3 ? 'NCR-01' : '',
        units: 'mm',
      })
    );

    const reportBytes = await generatePrintableFairPdfReport({
      fairHeader: {
        partNumber: 'PB-5000',
        partName: 'Turbine Housing',
        serialNumber: 'SN-042',
        fairIdentifier: 'FAIR-5000',
      },
      fairForm1: {
        ...DEFAULT_FAIR_FORM_1,
        organizationName: 'PrintBalloon Metrology',
        drawingNumber: 'DWG-5000',
        drawingRevisionLevel: 'B',
      },
      fairForm2: DEFAULT_FAIR_FORM_2,
      balloons: manyBalloons,
      tolerances: DEFAULT_TOLERANCES,
      shopTemplate: DEFAULT_SHOP_TEMPLATE,
      fileName: 'PB-5000.pdf',
    });

    const loadedReport = await PDFDocument.load(reportBytes);
    // Page 1 = Form 1 + Form 2 cover, Page 2+ = paginated Form 3 characteristics (28 rows needs >= 2 table pages)
    expect(loadedReport.getPageCount()).toBeGreaterThanOrEqual(3);
    const p1Size = loadedReport.getPage(0).getSize();
    expect(p1Size.width).toBe(792);
    expect(p1Size.height).toBe(612);

    const zipBytes = await generateFullInspectionPackageZip({
      originalPdfBytes: samplePdf,
      fileName: 'PB-5000.pdf',
      stem: 'PB-5000',
      fairHeader: {
        partNumber: 'PB-5000',
        partName: 'Turbine Housing',
        serialNumber: 'SN-042',
        fairIdentifier: 'FAIR-5000',
      },
      fairForm1: DEFAULT_FAIR_FORM_1,
      fairForm2: DEFAULT_FAIR_FORM_2,
      shopTemplate: DEFAULT_SHOP_TEMPLATE,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
      balloonStyle: DEFAULT_BALLOON_STYLE,
      numbering: DEFAULT_NUMBERING_CONFIG,
      balloons: manyBalloons.slice(0, 4),
      revisionClouds: [],
    });

    const zip = await JSZip.loadAsync(zipBytes);
    expect(zip.file('PB-5000_Inspection_Report.pdf')).not.toBeNull();
    expect(zip.file('PB-5000_ballooned_all_sheets.pdf')).not.toBeNull();
    expect(zip.file('PB-5000_AS9102_FAIR_Package.xlsx')).not.toBeNull();
  });
});

describe('Export Branding — Company Logo, Header Stamp & Custom Diagonal Watermarks', () => {
  const TINY_PNG_DATA_URL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

  it('sanitizes exportBranding strictly, accepting PNG/JPEG base64 and rejecting SVG/script URLs', () => {
    const valid = sanitizeExportBranding({
      companyLogoDataUrl: TINY_PNG_DATA_URL,
      headerNote: 'AS9100D Controlled QA Record — Rev C',
      watermarkEnabled: true,
      watermarkText: 'ITAR / PROPRIETARY',
      watermarkOpacity: 0.9, // clamped to 0.35
      watermarkColor: '#1D4ED8',
      watermarkApplyToBalloonedPdf: true,
      watermarkApplyToFairReport: false,
    });
    expect(valid.companyLogoDataUrl).toBe(TINY_PNG_DATA_URL);
    expect(valid.watermarkOpacity).toBe(0.35);
    expect(valid.watermarkColor).toBe('#1D4ED8');
    expect(valid.watermarkApplyToBalloonedPdf).toBe(true);
    expect(valid.watermarkApplyToFairReport).toBe(false);

    const malicious = sanitizeExportBranding({
      companyLogoDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      watermarkColor: 'javascript:alert(1)',
      watermarkOpacity: 0.001, // clamped to 0.05
    });
    expect(malicious.companyLogoDataUrl).toBe('');
    expect(malicious.watermarkColor).toBe(DEFAULT_EXPORT_BRANDING.watermarkColor);
    expect(malicious.watermarkOpacity).toBe(0.05);
  });

  it('stamps rotation-aware diagonal watermarks onto 0° and 90° ballooned PDF pages', async () => {
    const samplePdf = await generateSampleEngineeringPdf();
    const balloons = [makeBalloon({ page: 1 }), makeBalloon({ id: 'b-2', charNo: '2', page: 2 })];

    const plainBytes = await exportBalloonedPdfBytes(samplePdf, balloons, DEFAULT_BALLOON_STYLE, []);
    const watermarkedBytes = await exportBalloonedPdfBytes(
      samplePdf,
      balloons,
      DEFAULT_BALLOON_STYLE,
      [],
      {
        ...DEFAULT_EXPORT_BRANDING,
        watermarkEnabled: true,
        watermarkText: 'CONTROLLED COPY',
        watermarkColor: '#DC2626',
        watermarkOpacity: 0.16,
        watermarkApplyToBalloonedPdf: true,
      }
    );

    const loaded = await PDFDocument.load(watermarkedBytes);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getPage(0).getRotation().angle).toBe(0);
    expect(loaded.getPage(1).getRotation().angle).toBe(90);
    expect(watermarkedBytes.byteLength).toBeGreaterThan(plainBytes.byteLength);
  });

  it('embeds PNG company logo, custom header stamp, and diagonal watermark into printable FAIR PDF report', async () => {
    const baseInput = {
      fairHeader: {
        partNumber: 'PB-7700',
        partName: 'Manifold Block',
        serialNumber: 'SN-10',
        fairIdentifier: 'FAIR-7700',
      },
      fairForm1: DEFAULT_FAIR_FORM_1,
      fairForm2: DEFAULT_FAIR_FORM_2,
      balloons: [makeBalloon({ id: 'b1', charNo: '1' })],
      tolerances: DEFAULT_TOLERANCES,
      shopTemplate: DEFAULT_SHOP_TEMPLATE,
      fileName: 'PB-7700.pdf',
    };

    const plainReport = await generatePrintableFairPdfReport(baseInput);
    const brandedReport = await generatePrintableFairPdfReport({
      ...baseInput,
      exportBranding: {
        companyLogoDataUrl: TINY_PNG_DATA_URL,
        headerNote: 'ACME AEROSPACE — AS9100D CONTROLLED RECORD',
        watermarkEnabled: true,
        watermarkText: 'PRELIMINARY',
        watermarkOpacity: 0.15,
        watermarkColor: '#2563EB',
        watermarkApplyToBalloonedPdf: true,
        watermarkApplyToFairReport: true,
      },
    });

    const loaded = await PDFDocument.load(brandedReport);
    expect(loaded.getPageCount()).toBe(2);
    expect(brandedReport.byteLength).toBeGreaterThan(plainReport.byteLength);
  });
});
