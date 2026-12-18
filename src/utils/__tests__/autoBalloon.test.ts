import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TOLERANCES, DEFAULT_ZONE_GRID } from '../../types';
import {
  detectVectorCalloutCandidates,
  getRegisteredAutoDetectProviders,
  registerAutoDetectProvider,
  type AutoDetectProvider,
} from '../autoBalloon';
import { generateSampleEngineeringPdf, loadPdfDocument } from '../pdfEngine';

describe('Local Tier A Vector Auto-Ballooning & Tier B Provider Registry', () => {
  it('detects dimensional callouts on 0° and 90° rotated CAD sheets while excluding border zones and title block text', async () => {
    const sampleBytes = await generateSampleEngineeringPdf();
    const doc = await loadPdfDocument(sampleBytes);

    const sheet1 = await detectVectorCalloutCandidates({
      pdfDoc: doc,
      pageNumber: 1,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
    });

    expect(sheet1.length).toBeGreaterThanOrEqual(4);
    const s1Texts = sheet1.map((c) => c.rawText);
    expect(s1Texts.some((t) => t.includes('4.500'))).toBe(true);
    expect(s1Texts.some((t) => t.includes('.250'))).toBe(true);
    expect(s1Texts.some((t) => t.includes('1.124'))).toBe(true);

    // Must exclude border zone labels and title-block boilerplate
    expect(s1Texts.some((t) => /^[A-D]$|^[1-8]$/.test(t.trim()))).toBe(false);
    expect(s1Texts.some((t) => /UNLESS OTHERWISE SPECIFIED/i.test(t))).toBe(false);
    expect(s1Texts.some((t) => /PART NO\./i.test(t))).toBe(false);
    expect(s1Texts.some((t) => /MATERIAL:/i.test(t))).toBe(false);

    // Sheet 2 (90° rotated) should detect its dimensions too
    const sheet2 = await detectVectorCalloutCandidates({
      pdfDoc: doc,
      pageNumber: 2,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
    });
    expect(sheet2.length).toBeGreaterThanOrEqual(2);
    expect(sheet2.some((c) => c.rawText.includes('1.875'))).toBe(true);
  });

  it('clusters stacked asymmetric tolerances (.500 with +.002 above -.001) into a single callout candidate', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([800, 600]);

    // Draw nominal and stacked tolerances as 3 separate vector text runs
    page.drawText('DIA .500', { x: 260, y: 340, size: 12, font, color: rgb(0, 0, 0) });
    page.drawText('+.002', { x: 315, y: 346, size: 9, font, color: rgb(0, 0, 0) });
    page.drawText('-.001', { x: 315, y: 334, size: 9, font, color: rgb(0, 0, 0) });

    // Also add a second independent callout far away to ensure no over-merging
    page.drawText('2.250 +/-.005', { x: 520, y: 200, size: 12, font, color: rgb(0, 0, 0) });

    const bytes = await pdf.save();
    const doc = await loadPdfDocument(bytes);

    const candidates = await detectVectorCalloutCandidates({
      pdfDoc: doc,
      pageNumber: 1,
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
    });

    // Exactly 2 distinct callouts — NOT 4 separate balloons
    expect(candidates).toHaveLength(2);
    const stacked = candidates.find((c) => c.rawText.includes('.500'));
    expect(stacked).toBeDefined();
    expect(stacked?.rawText).toContain('+.002');
    expect(stacked?.rawText).toContain('-.001');
    expect(stacked?.min).toBe('0.499');
    expect(stacked?.max).toBe('0.502');
  });

  it('scopes vector auto-detection strictly to a user-dragged region', async () => {
    const sampleBytes = await generateSampleEngineeringPdf();
    const doc = await loadPdfDocument(sampleBytes);

    // Region tightly around "4.500 +/-.005" on Sheet 1
    const scoped = await detectVectorCalloutCandidates({
      pdfDoc: doc,
      pageNumber: 1,
      region: { x: 0.28, y: 0.24, w: 0.16, h: 0.09 },
      tolerances: DEFAULT_TOLERANCES,
      zoneGrid: DEFAULT_ZONE_GRID,
    });

    expect(scoped.length).toBe(1);
    expect(scoped[0].rawText).toContain('4.500');
  });

  it('supports registering custom Tier B AutoDetectProvider plugins', () => {
    const customProvider: AutoDetectProvider = {
      id: 'test-onnx-detector',
      label: 'Test ONNX Detector',
      tier: 'wasm-onnx',
      detect: async () => [],
    };
    registerAutoDetectProvider(customProvider);
    const ids = getRegisteredAutoDetectProviders().map((p) => p.id);
    expect(ids).toContain('vector-pdf');
    expect(ids).toContain('local-scan-cc');
    expect(ids).toContain('test-onnx-detector');
  });
});
