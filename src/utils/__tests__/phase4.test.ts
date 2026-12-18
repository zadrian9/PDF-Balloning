import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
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
  type RevisionCloud,
} from '../../types';
import { evaluateSampleStatus } from '../../components/InspectionTable';
import { parseProjectJson, serializeProjectJson } from '../../state/persistence';
import { mergeCmmRowsIntoBalloons, parseCmmResultsCsv } from '../cmmImport';
import {
  buildRevisionCloudPath,
  computePointLeaderSegment,
} from '../coordinateMath';
import { parseDimensionCallout } from '../dimensionParser';
import { generateInspectionCsv, generateShopSheetWorkbook } from '../exportExcel';
import {
  exportBalloonedPdfBytes,
  exportSingleSheetPdfBytes,
  toWinAnsiSafeText,
} from '../exportPdf';
import { resolveLocalOcrPaths } from '../ocrEngine';
import { parseStylePresetsJson } from '../stylePresets';
import {
  applyTitleBlockToFairData,
  extractTitleBlockMetadata,
} from '../titleBlockExtractor';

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
    results: '',
    tooling: '',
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
    inspectionMethod: '',
    measuredValues: ['', '', ''],
    ...overrides,
  };
}

describe('Phase 4 — Feature 1: Self-hosted Air-Gapped OCR Bundle', () => {
  it('resolves local ./ocr/ paths cleanly at root and GitHub Pages subpaths', () => {
    const rootPaths = resolveLocalOcrPaths('https://example.com/');
    expect(rootPaths.workerPath).toBe('https://example.com/ocr/worker.min.js');
    expect(rootPaths.corePath).toBe('https://example.com/ocr');
    expect(rootPaths.langPath).toBe('https://example.com/ocr');

    const subpath = resolveLocalOcrPaths('https://user.github.io/printballoon/index.html');
    expect(subpath.workerPath).toBe('https://user.github.io/printballoon/ocr/worker.min.js');
    expect(subpath.corePath).toBe('https://user.github.io/printballoon/ocr');
    expect(subpath.langPath).toBe('https://user.github.io/printballoon/ocr');
  });

  it('ships all required local OCR worker, WASM-JS cores, and eng.traineddata.gz in public/ocr/', () => {
    const ocrDir = resolve(process.cwd(), 'public/ocr');
    const requiredFiles = [
      'worker.min.js',
      'tesseract-core-lstm.wasm.js',
      'tesseract-core-simd-lstm.wasm.js',
      'tesseract-core-relaxedsimd-lstm.wasm.js',
      'eng.traineddata.gz',
    ];
    for (const file of requiredFiles) {
      const fullPath = resolve(ocrDir, file);
      expect(existsSync(fullPath)).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(10_000);
    }
  });
});

describe('Phase 4 — Feature 2: Title-Block Auto-Extractor', () => {
  it('extracts Part No., Part Name, Drawing No., Rev, Material, Finish, Scale, and Standard', () => {
    const sampleText = [
      'PART NO: PB-4420-REV-C   ACTUATOR MOUNTING BRACKET',
      'DWG NO: DWG-4420   REV: C   SCALE: 1:1',
      'MATERIAL: 7075-T651 AL PER AMS-QQ-A-250/12 | FINISH: TYPE III ANODIZE PER MIL-A-8625',
      'ASME Y14.5-2018 | DIMENSIONS IN INCHES',
    ].join('\n');

    const extracted = extractTitleBlockMetadata(sampleText, 'PB-4420-REV-C.pdf');
    expect(extracted.partNumber).toBe('PB-4420-REV-C');
    expect(extracted.partName).toBe('ACTUATOR MOUNTING BRACKET');
    expect(extracted.drawingNumber).toBe('DWG-4420');
    expect(extracted.revision).toBe('C');
    expect(extracted.material).toContain('7075-T651');
    expect(extracted.materialSpec).toBe('AMS-QQ-A-250/12');
    expect(extracted.finish).toContain('TYPE III ANODIZE');
    expect(extracted.finishSpec).toBe('MIL-A-8625');
    expect(extracted.scale).toBe('1:1');
    expect(extracted.standard).toBe('ASME Y14.5-2018');

    const applied = applyTitleBlockToFairData(
      extracted,
      {
        fairHeader: { ...DEFAULT_FAIR_HEADER },
        fairForm1: { ...DEFAULT_FAIR_FORM_1 },
        fairForm2: { ...DEFAULT_FAIR_FORM_2 },
      },
      false
    );
    expect(applied.fairHeader.partNumber).toBe('PB-4420-REV-C');
    expect(applied.fairForm1.drawingRevisionLevel).toBe('C');
    expect(applied.fairForm2.items.some((i) => i.category === 'Material' && i.specification === 'AMS-QQ-A-250/12')).toBe(true);
    expect(applied.fairForm2.items.some((i) => i.category === 'Special Process' && i.specification === 'MIL-A-8625')).toBe(true);
  });
});

describe('Phase 4 — Feature 3: CMM / Gage CSV Results Import', () => {
  it('parses comma and tab delimited CMM exports and merges multi-sample readings by normalized Char No.', () => {
    const csv = [
      'Char. No.,Measured 1,Measured 2,Measured 3,Measured 4,Tooling,NCR #',
      '#01,0.501,0.500,0.499,0.503,Zeiss Contura CMM,NCR-42',
      'Char 2A,1.250,1.251,,,Mitutoyo Micrometer,',
      '99,0.123,,,,,',
    ].join('\n');

    const rows = parseCmmResultsCsv(csv);
    expect(rows).toHaveLength(3);

    const balloons = [
      makeBalloon({ id: 'b1', charNo: '1' }),
      makeBalloon({ id: 'b2', charNo: '2A' }),
    ];

    const summary = mergeCmmRowsIntoBalloons(balloons, rows, 3);
    expect(summary.matchedCharacteristics).toBe(2);
    expect(summary.importedMeasurements).toBe(6);
    expect(summary.skippedRows).toBe(1);
    expect(summary.suggestedSampleCount).toBe(5);
    expect(summary.updatedBalloons[0].results).toBe('0.501');
    expect(summary.updatedBalloons[0].measuredValues).toEqual(['0.501', '0.500', '0.499', '0.503']);
    expect(summary.updatedBalloons[0].tooling).toBe('Zeiss Contura CMM');
    expect(summary.updatedBalloons[0].ncrNumber).toBe('NCR-42');
    expect(summary.updatedBalloons[1].results).toBe('1.250');
  });

  it('aggregates repeated per-piece CMM rows for the same characteristic into sequential samples', () => {
    const tsv = [
      'Balloon\tActual',
      '1\t0.5001',
      '1\t0.5004',
      '1\t0.4998',
    ].join('\n');

    const rows = parseCmmResultsCsv(tsv);
    const summary = mergeCmmRowsIntoBalloons([makeBalloon({ id: 'b1', charNo: '1' })], rows, 1);
    expect(summary.matchedCharacteristics).toBe(1);
    expect(summary.importedMeasurements).toBe(3);
    expect(summary.suggestedSampleCount).toBe(3);
    expect(summary.updatedBalloons[0].measuredValues).toEqual(['0.5001', '0.5004', '0.4998']);
  });
});

describe('Phase 4 — Feature 5: Manual Leaders & Revision Clouds (Geometry, Persistence & Vector PDF)', () => {
  it('computes point leader segments and valid closed scalloped revision cloud SVG paths', () => {
    const seg = computePointLeaderSegment({ x: 100, y: 100 }, 12, { x: 160, y: 100 });
    expect(seg).not.toBeNull();
    expect(seg!.x1).toBeCloseTo(112, 3);
    expect(seg!.x2).toBe(160);

    const path = buildRevisionCloudPath(10, 20, 80, 50, 14);
    expect(path.startsWith('M 10.00 20.00')).toBe(true);
    expect(path).toContain(' Q ');
    expect(path.endsWith('Z')).toBe(true);
  });

  it('round-trips manual leaderTarget and revisionClouds in .balloon.json and stamps vector PDFs (0° & 90°)', async () => {
    const balloon = makeBalloon({
      id: 'b-man',
      charNo: '1',
      box: undefined,
      leaderTarget: { x: 0.42, y: 0.56 },
    });
    const cloud: RevisionCloud = {
      id: 'cloud-1',
      page: 1,
      rect: { x: 0.2, y: 0.25, w: 0.3, h: 0.18 },
      label: 'REV C',
      color: '#DC2626',
    };

    const json = serializeProjectJson({
      fileName: 'test.pdf',
      fairHeader: DEFAULT_FAIR_HEADER,
      fairForm1: DEFAULT_FAIR_FORM_1,
      fairForm2: DEFAULT_FAIR_FORM_2,
      shopTemplate: DEFAULT_SHOP_TEMPLATE,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
      balloonStyle: DEFAULT_BALLOON_STYLE,
      numbering: DEFAULT_NUMBERING_CONFIG,
      balloons: [balloon],
      revisionClouds: [cloud],
    });
    const parsed = parseProjectJson(json);
    expect(parsed.balloons[0].leaderTarget).toEqual({ x: 0.42, y: 0.56 });
    expect(parsed.revisionClouds).toHaveLength(1);
    expect(parsed.revisionClouds?.[0].label).toBe('REV C');

    const src = await PDFDocument.create();
    const p1 = src.addPage([792, 612]);
    p1.setRotation(degrees(90));
    const baseBytes = await src.save();

    const stamped = await exportBalloonedPdfBytes(baseBytes, [balloon], DEFAULT_BALLOON_STYLE, [cloud]);
    expect(stamped.byteLength).toBeGreaterThan(baseBytes.byteLength);

    const singleSheet = await exportSingleSheetPdfBytes(
      baseBytes,
      1,
      [balloon],
      DEFAULT_BALLOON_STYLE,
      [cloud]
    );
    expect(singleSheet.byteLength).toBeGreaterThan(baseBytes.byteLength);
  });
});

describe('Phase 4 — Feature 6: Expanded Dimension Parser (Comma Decimals, Chamfers, BASIC, MAX/MIN)', () => {
  it('parses European comma decimals cleanly into metric nominal and limits', () => {
    const res = parseDimensionCallout('12,5 ±0,1', DEFAULT_TOLERANCES);
    expect(res.featureType).toBe('Linear');
    expect(res.units).toBe('mm');
    expect(res.nominal).toBe('12.5');
    expect(res.tolPlus).toBe('+0.1');
    expect(res.tolMinus).toBe('-0.1');
    expect(res.min).toBe('12.4');
    expect(res.max).toBe('12.6');
  });

  it('parses ASME and ISO chamfer callouts (.030 X 45° and C0.5)', () => {
    const inchChamfer = parseDimensionCallout('2X .030 X 45°', DEFAULT_TOLERANCES);
    expect(inchChamfer.featureType).toBe('Chamfer');
    expect(inchChamfer.qty).toBe('2');
    expect(inchChamfer.nominal).toBe('.030');
    expect(inchChamfer.min).toBe('0.025');
    expect(inchChamfer.max).toBe('0.035');

    const isoChamfer = parseDimensionCallout('C0.5 ±0.1 mm', {
      ...DEFAULT_TOLERANCES,
      units: 'mm',
    });
    expect(isoChamfer.featureType).toBe('Chamfer');
    expect(isoChamfer.nominal).toBe('0.5');
    expect(isoChamfer.min).toBe('0.4');
    expect(isoChamfer.max).toBe('0.6');
    expect(isoChamfer.units).toBe('mm');
  });

  it('parses ASME boxed BASIC dimensions without inheriting general title-block tolerances', () => {
    const boxed = parseDimensionCallout('[25.00] mm', DEFAULT_TOLERANCES);
    expect(boxed.featureType).toBe('Linear');
    expect(boxed.nominal).toBe('25.00');
    expect(boxed.tolPlus).toBe('');
    expect(boxed.tolMinus).toBe('');
    expect(boxed.min).toBe('');
    expect(boxed.max).toBe('');

    const wordBasic = parseDimensionCallout('Ø1.500 BASIC', DEFAULT_TOLERANCES);
    expect(wordBasic.featureType).toBe('Diameter');
    expect(wordBasic.nominal).toBe('1.500');
    expect(wordBasic.tolPlus).toBe('');
    expect(wordBasic.min).toBe('');
  });

  it('parses prefix and suffix unilateral MAX/MIN callouts and preserves Radius/Diameter types', () => {
    const maxRes = parseDimensionCallout('MAX .030', DEFAULT_TOLERANCES);
    expect(maxRes.min).toBe('0');
    expect(maxRes.max).toBe('.030');

    const minRes = parseDimensionCallout('.015 MIN', DEFAULT_TOLERANCES);
    expect(minRes.min).toBe('.015');
    expect(minRes.max).toBe('');

    const maxRad = parseDimensionCallout('MAX R.030', DEFAULT_TOLERANCES);
    expect(maxRad.featureType).toBe('Radius');
    expect(maxRad.min).toBe('0');
    expect(maxRad.max).toBe('.030');

    const minDia = parseDimensionCallout('MIN Ø.500', DEFAULT_TOLERANCES);
    expect(minDia.featureType).toBe('Diameter');
    expect(minDia.min).toBe('.500');
  });
});

describe('Post-Phase 4 Audit Hardening Regressions', () => {
  it('sanitizes non-WinAnsi Unicode labels in balloon charNo and revision clouds during PDF export', async () => {
    expect(toWinAnsiSafeText('Δ REV C ✓ • Ø.500')).toBe('D REV C  - Ø.500');

    const src = await PDFDocument.create();
    src.addPage([792, 612]);
    const baseBytes = await src.save();

    const unicodeBalloon = makeBalloon({ id: 'b-uni', charNo: '1Δ✓' });
    const unicodeCloud: RevisionCloud = {
      id: 'cloud-uni',
      page: 1,
      rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.2 },
      label: 'Δ REV C ⌖ ✓',
      color: '#DC2626',
    };

    const stamped = await exportBalloonedPdfBytes(
      baseBytes,
      [unicodeBalloon],
      DEFAULT_BALLOON_STYLE,
      [unicodeCloud]
    );
    expect(stamped.byteLength).toBeGreaterThan(baseBytes.byteLength);
  });

  it('rejects steel/material codes like C1045 as Chamfer while keeping valid C-chamfers', () => {
    const alloy = parseDimensionCallout('C1045', DEFAULT_TOLERANCES);
    expect(alloy.featureType).not.toBe('Chamfer');

    const chamfer = parseDimensionCallout('C2.5', { ...DEFAULT_TOLERANCES, units: 'mm' });
    expect(chamfer.featureType).toBe('Chamfer');
    expect(chamfer.nominal).toBe('2.5');
  });

  it('normalizes European semicolon-delimited comma decimals in CMM CSV import', () => {
    const csv = ['Char;Actual', '1;12,51', '2;0,499'].join('\n');
    const rows = parseCmmResultsCsv(csv);
    expect(rows[0].measured).toEqual(['12.51']);
    expect(rows[1].measured).toEqual(['0.499']);
  });

  it('falls back to results in evaluateSampleStatus when measuredValues[0] is empty string', () => {
    const item = makeBalloon({
      min: '0.498',
      max: '0.502',
      results: '0.505',
      measuredValues: ['', '', ''],
    });
    const evalRes = evaluateSampleStatus(item, 3);
    expect(evalRes.status).toBe('FAIL');
    expect(evalRes.outOfTol[0]).toBe(true);
  });

  it('exports Shop Sheet Excel cleanly even when reduced to 4 total columns (no degenerate merges)', async () => {
    const minimalTemplate = {
      ...DEFAULT_SHOP_TEMPLATE,
      sampleCount: 1 as const,
      columns: DEFAULT_SHOP_TEMPLATE.columns.map((c) => ({
        ...c,
        visible: c.key === 'charNo' || c.key === 'min',
      })),
    };
    const item = makeBalloon({
      min: '0.498',
      max: '0.502',
      results: '0.501',
      measuredValues: [''],
    });
    const bytes = await generateShopSheetWorkbook(
      DEFAULT_FAIR_HEADER,
      [item],
      DEFAULT_TOLERANCES,
      'minimal.pdf',
      minimalTemplate
    );
    expect(bytes.byteLength).toBeGreaterThan(1000);
  });

  it('neutralizes CSV spreadsheet formula payloads while preserving signed numeric tolerances and Results fallback', () => {
    const item = makeBalloon({
      tolPlus: '+0.005',
      tolMinus: '-.002',
      comments: '=CMD|\' /C calc\'!A0',
      tooling: '+SUM(A1:A2)',
      results: '',
      measuredValues: ['0.501', '', ''],
    });
    const csv = generateInspectionCsv(DEFAULT_FAIR_HEADER, [item]);
    // Signed numeric tolerances remain clean unprefixed values
    expect(csv).toContain(',+0.005,-.002,');
    // Formula payloads are safely prefixed with an apostrophe
    expect(csv).toContain("'=CMD|' /C calc'!A0");
    expect(csv).toContain("'+SUM(A1:A2)");
    // Results falls back to measuredValues[0]
    expect(csv).toContain(',0.501,');
  });

  it('sanitizes malformed .balloon.json entries, out-of-range coords, and invalid hex colors', () => {
    const raw = JSON.stringify({
      version: 1,
      balloons: [
        null,
        { id: 'b-ok', charNo: '1', page: -2, x: 99, y: -5, requirement: 'Ø.500' },
      ],
      balloonStyle: { strokeColor: 'javascript:alert(1)', fillColor: '#123456' },
      revisionClouds: [
        { id: 'c1', page: 1, rect: { x: -1, y: 2, w: 0.2, h: 0.2 }, color: 'not-hex', label: 'REV' },
      ],
    });
    const parsed = parseProjectJson(raw);
    expect(parsed.balloons).toHaveLength(1);
    expect(parsed.balloons[0].page).toBe(1);
    expect(parsed.balloons[0].x).toBe(1);
    expect(parsed.balloons[0].y).toBe(0);
    expect(parsed.balloonStyle.strokeColor).toBe(DEFAULT_BALLOON_STYLE.strokeColor);
    expect(parsed.balloonStyle.fillColor).toBe('#123456');
    expect(parsed.revisionClouds?.[0].color).toBe('#DC2626');
    expect(parsed.revisionClouds?.[0].rect.x).toBe(0);
    expect(parsed.revisionClouds?.[0].rect.y).toBe(1);

    const presets = parseStylePresetsJson(
      JSON.stringify([{ name: 'Test', style: { strokeColor: 'bad', fillColor: '#FFFFFF' } }])
    );
    expect(presets[0].style.strokeColor).toBe(DEFAULT_BALLOON_STYLE.strokeColor);
    expect(presets[0].style.fillColor).toBe('#FFFFFF');
  });

  it('evaluates European comma-decimal measurements in evaluateSampleStatus and neutralizes leading-space CSV formulas', () => {
    const item = makeBalloon({
      min: '12.40',
      max: '12.60',
      results: '',
      measuredValues: ['12,52', '12,65'],
      comments: ' =HYPERLINK("https://example.com")',
    });
    const evalRes = evaluateSampleStatus(item, 2);
    expect(evalRes.status).toBe('FAIL');
    expect(evalRes.outOfTol).toEqual([false, true]);

    const csv = generateInspectionCsv(DEFAULT_FAIR_HEADER, [item]);
    expect(csv).toContain(`"' =HYPERLINK(""https://example.com"")"`);
  });
});


