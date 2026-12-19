import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import type {
  BalloonItem,
  ExportBrandingConfig,
  FairForm1Data,
  FairForm2Data,
  FairHeader,
  ShopTemplateConfig,
  ToleranceDefaults,
} from '../types';
import { toWinAnsiSafeText } from './exportPdf';
import { evaluateBalloonSamples } from './fairReadiness';

export interface PrintableReportInput {
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  balloons: BalloonItem[];
  tolerances: ToleranceDefaults;
  shopTemplate: ShopTemplateConfig;
  fileName: string;
  exportBranding?: ExportBrandingConfig;
}

function parseHexToPdfRgb(hex: string) {
  const clean = (hex || '#DC2626').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0.86,
    Number.isFinite(g) ? g : 0.15,
    Number.isFinite(b) ? b : 0.15
  );
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const buf = (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (buf) {
    return new Uint8Array(buf.from(b64, 'base64'));
  }
  throw new Error('Base64 decoder unavailable.');
}

async function embedBrandingLogo(
  pdfDoc: PDFDocument,
  dataUrl?: string
): Promise<PDFImage | null> {
  if (!dataUrl) return null;
  const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  try {
    const bytes = decodeBase64ToBytes(match[2]);
    if (match[1] === 'png') {
      return await pdfDoc.embedPng(bytes);
    }
    return await pdfDoc.embedJpg(bytes);
  } catch {
    return null;
  }
}

/**
 * Translates GD&T Unicode symbols into clean readable ASCII/WinAnsi tags before
 * delegating to toWinAnsiSafeText so StandardFonts.Helvetica never throws or drops context.
 */
export function toPdfReportSafeText(raw: string): string {
  const mapped = (raw ?? '')
    .replace(/⌖/g, '[POS]')
    .replace(/⊥/g, '[PERP]')
    .replace(/∥/g, '[PAR]')
    .replace(/⌭/g, '[CYL]')
    .replace(/⏥/g, '[FLAT]')
    .replace(/○/g, '[CIRC]')
    .replace(/⌓/g, '[PROF]')
    .replace(/↗/g, '[RUN]')
    .replace(/⌰/g, '[TRUN]')
    .replace(/⌸/g, '[CONC]')
    .replace(/⌹/g, '[SYM]')
    .replace(/⌴/g, 'CBORE ')
    .replace(/⌵/g, 'CSK ')
    .replace(/↧/g, 'DEPTH ')
    .replace(/Ⓜ/g, '(M)')
    .replace(/Ⓛ/g, '(L)')
    .replace(/Ⓟ/g, '(P)')
    .replace(/μ/g, 'u')
    .replace(/[\r\n]+/g, ' ');
  return toWinAnsiSafeText(mapped);
}

function truncateText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string {
  const safe = toPdfReportSafeText(text);
  if (!safe) return '';
  if (font.widthOfTextAtSize(safe, fontSize) <= maxWidth) return safe;
  let out = safe;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, fontSize) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  maxLines = 2
): string[] {
  const safe = toPdfReportSafeText(text);
  if (!safe) return [''];
  if (font.widthOfTextAtSize(safe, fontSize) <= maxWidth) return [safe];

  const words = safe.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Ensure last line fits maxWidth
  const lastIdx = lines.length - 1;
  if (lastIdx >= 0 && font.widthOfTextAtSize(lines[lastIdx], fontSize) > maxWidth) {
    lines[lastIdx] = truncateText(lines[lastIdx], font, fontSize, maxWidth);
  }
  return lines.length > 0 ? lines : [''];
}

const DARK_NAVY = rgb(0.06, 0.09, 0.16);
const SLATE_TEXT = rgb(0.12, 0.16, 0.24);
const MUTED_TEXT = rgb(0.39, 0.45, 0.54);
const BORDER_GRAY = rgb(0.8, 0.84, 0.89);
const LIGHT_BG = rgb(0.95, 0.96, 0.98);
const ALT_ROW_BG = rgb(0.975, 0.982, 0.992);
const RED_ACCENT = rgb(0.82, 0.13, 0.13);
const RED_BG = rgb(0.995, 0.91, 0.91);
const GREEN_ACCENT = rgb(0.05, 0.52, 0.29);
const GREEN_BG = rgb(0.88, 0.98, 0.92);
const WHITE = rgb(1, 1, 1);

/**
 * Generates a clean, multi-page landscape Letter printable PDF inspection report
 * covering AS9102 Rev C Form 1, Form 2, and paginated Form 3 / Shop Sheet results
 * with PASS/FAIL badges and sign-off blocks — 100% locally via pdf-lib.
 */
export async function generatePrintableFairPdfReport(
  input: PrintableReportInput
): Promise<Uint8Array> {
  const {
    fairHeader,
    fairForm1,
    fairForm2,
    balloons,
    tolerances,
    shopTemplate,
    fileName,
    exportBranding,
  } = input;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`AS9102 FAIR Inspection Report — ${fairHeader.partNumber || fileName || 'PrintBalloon'}`);
  pdfDoc.setCreator('PrintBalloon (100% Local Air-Gapped Workbench)');

  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const embeddedLogo = await embedBrandingLogo(pdfDoc, exportBranding?.companyLogoDataUrl);
  const headerNoteSafe = toPdfReportSafeText(exportBranding?.headerNote?.trim() || '');

  const PAGE_W = 792; // Letter Landscape (11 in)
  const PAGE_H = 612; // Letter Landscape (8.5 in)
  const M = 30;
  const CONTENT_W = PAGE_W - M * 2;

  const drawBoxField = (
    page: PDFPage,
    x: number,
    yTop: number,
    w: number,
    h: number,
    label: string,
    value: string,
    mono = false
  ) => {
    const y = yTop - h;
    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      color: WHITE,
      borderColor: BORDER_GRAY,
      borderWidth: 0.7,
    });
    page.drawRectangle({
      x,
      y: yTop - 13,
      width: w,
      height: 13,
      color: LIGHT_BG,
      borderColor: BORDER_GRAY,
      borderWidth: 0.5,
    });
    page.drawText(truncateText(label, fontBold, 7.2, w - 8), {
      x: x + 4,
      y: yTop - 9.5,
      size: 7.2,
      font: fontBold,
      color: MUTED_TEXT,
    });
    const valFont = mono ? fontMono : fontBold;
    page.drawText(truncateText(value || '-', valFont, 8.5, w - 8), {
      x: x + 4,
      y: y + 5,
      size: 8.5,
      font: valFont,
      color: SLATE_TEXT,
    });
  };

  // =========================================================================
  // PAGE 1: AS9102 REV C FORM 1 (PART ACCOUNTABILITY) + FORM 2 (MATERIALS)
  // =========================================================================
  const p1 = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - M;

  // Banner
  p1.drawRectangle({
    x: M,
    y: cursorY - 26,
    width: CONTENT_W,
    height: 26,
    color: DARK_NAVY,
  });

  let titleStartX = M + 10;
  if (embeddedLogo && embeddedLogo.width > 0 && embeddedLogo.height > 0) {
    const scale = Math.min(68 / embeddedLogo.width, 16 / embeddedLogo.height);
    const logoW = Math.max(10, embeddedLogo.width * scale);
    const logoH = Math.max(8, embeddedLogo.height * scale);
    const badgeW = logoW + 6;
    const badgeH = 20;
    const badgeX = M + 4;
    const badgeY = cursorY - 23;
    p1.drawRectangle({
      x: badgeX,
      y: badgeY,
      width: badgeW,
      height: badgeH,
      color: WHITE,
    });
    p1.drawImage(embeddedLogo, {
      x: badgeX + 3,
      y: badgeY + (badgeH - logoH) / 2,
      width: logoW,
      height: logoH,
    });
    titleStartX = badgeX + badgeW + 10;
  }

  const dateTag = toPdfReportSafeText(
    `Units: ${tolerances.units.toUpperCase()} | Printed: ${new Date().toISOString().slice(0, 10)}`
  );
  const dateTagW = fontReg.widthOfTextAtSize(dateTag, 8);
  const maxTitleW = Math.max(120, PAGE_W - M - dateTagW - 22 - titleStartX);
  p1.drawText(
    truncateText(
      'AS9102 REV C — FIRST ARTICLE INSPECTION REPORT (FORMS 1 & 2)',
      fontBold,
      10.5,
      maxTitleW
    ),
    {
      x: titleStartX,
      y: cursorY - 17,
      size: 10.5,
      font: fontBold,
      color: WHITE,
    }
  );
  p1.drawText(dateTag, {
    x: PAGE_W - M - dateTagW - 10,
    y: cursorY - 16.5,
    size: 8,
    font: fontReg,
    color: rgb(0.8, 0.85, 0.92),
  });
  cursorY -= 26;

  if (headerNoteSafe) {
    const noteH = 15;
    p1.drawRectangle({
      x: M,
      y: cursorY - noteH,
      width: CONTENT_W,
      height: noteH,
      color: LIGHT_BG,
      borderColor: BORDER_GRAY,
      borderWidth: 0.6,
    });
    p1.drawText(truncateText(headerNoteSafe, fontBold, 7.6, CONTENT_W - 14), {
      x: M + 8,
      y: cursorY - 10.5,
      size: 7.6,
      font: fontBold,
      color: SLATE_TEXT,
    });
    cursorY -= noteH + 5;
  } else {
    cursorY -= 6;
  }

  // Fields 1-4
  const qW = CONTENT_W / 4;
  drawBoxField(p1, M, cursorY, qW, 30, '1. PART NUMBER', fairHeader.partNumber, true);
  drawBoxField(p1, M + qW, cursorY, qW, 30, '2. PART NAME', fairHeader.partName);
  drawBoxField(p1, M + qW * 2, cursorY, qW, 30, '3. SERIAL / LOT NO.', fairHeader.serialNumber, true);
  drawBoxField(p1, M + qW * 3, cursorY, qW, 30, '4. FAIR IDENTIFIER', fairHeader.fairIdentifier, true);
  cursorY -= 30;

  // Fields 5-8
  drawBoxField(p1, M, cursorY, qW, 28, '5. PART REV LEVEL', fairForm1.partRevisionLevel, true);
  drawBoxField(p1, M + qW, cursorY, qW, 28, '6. DRAWING NUMBER', fairForm1.drawingNumber, true);
  drawBoxField(p1, M + qW * 2, cursorY, qW, 28, '7. DRAWING REV', fairForm1.drawingRevisionLevel, true);
  drawBoxField(p1, M + qW * 3, cursorY, qW, 28, '8. ADDITIONAL CHANGES', fairForm1.additionalChanges);
  cursorY -= 28;

  // Fields 9-12
  drawBoxField(p1, M, cursorY, qW, 28, '9. MFG PROCESS REF.', fairForm1.mfgProcessRef, true);
  drawBoxField(p1, M + qW, cursorY, qW, 28, '10. ORGANIZATION NAME', fairForm1.organizationName);
  drawBoxField(p1, M + qW * 2, cursorY, qW, 28, '11. SUPPLIER CODE', fairForm1.supplierCode, true);
  drawBoxField(p1, M + qW * 3, cursorY, qW, 28, '12. P.O. NUMBER', fairForm1.poNumber, true);
  cursorY -= 28;

  // Fields 13-14
  drawBoxField(p1, M, cursorY, qW, 28, '13. DETAIL / ASSEMBLY', fairForm1.detailOrAssembly);
  drawBoxField(
    p1,
    M + qW,
    cursorY,
    qW,
    28,
    '14. FULL / PARTIAL FAI',
    fairForm1.faiType === 'Partial'
      ? `Partial (Base: ${fairForm1.baselinePartNumber || '-'})`
      : 'Full FAI'
  );
  drawBoxField(
    p1,
    M + qW * 2,
    cursorY,
    qW * 2,
    28,
    '14c. REASON FOR PARTIAL / DELTA FAI',
    fairForm1.partialFaiReason || (fairForm1.faiType === 'Full' ? 'N/A - Full FAI' : '')
  );
  cursorY -= 38;

  // Form 2 Section: Materials, Special Processes & Functional Testing
  p1.drawRectangle({
    x: M,
    y: cursorY - 18,
    width: CONTENT_W,
    height: 18,
    color: DARK_NAVY,
  });
  p1.drawText('FORM 2: PRODUCT ACCOUNTABILITY — MATERIALS, SPECIAL PROCESSES & FUNCTIONAL TESTING', {
    x: M + 8,
    y: cursorY - 12.5,
    size: 8.5,
    font: fontBold,
    color: WHITE,
  });
  cursorY -= 18;

  const f2Cols: Array<{ label: string; w: number }> = [
    { label: 'Category', w: 86 },
    { label: '5. Material / Process', w: 136 },
    { label: '6. Spec Number', w: 112 },
    { label: '7. Code', w: 48 },
    { label: '8. Supplier', w: 105 },
    { label: '9. Appr.', w: 42 },
    { label: '10. Cert / CoC #', w: 85 },
    { label: '11-12. Test / Rpt #', w: 118 },
  ];

  // Form 2 table header
  p1.drawRectangle({
    x: M,
    y: cursorY - 16,
    width: CONTENT_W,
    height: 16,
    color: LIGHT_BG,
    borderColor: BORDER_GRAY,
    borderWidth: 0.6,
  });
  let f2x = M;
  for (const col of f2Cols) {
    p1.drawText(col.label, {
      x: f2x + 4,
      y: cursorY - 11.5,
      size: 7.5,
      font: fontBold,
      color: SLATE_TEXT,
    });
    f2x += col.w;
  }
  cursorY -= 16;

  const maxForm2Rows = headerNoteSafe ? 8 : 9;
  const f2Rows =
    fairForm2.items.length > 0
      ? fairForm2.items.slice(0, maxForm2Rows)
      : [
          {
            id: 'none',
            category: 'Material' as const,
            name: 'None recorded',
            specification: '-',
            code: '-',
            supplier: '-',
            customerApproval: 'N/A' as const,
            certNumber: '-',
            functionalTestNo: '',
            acceptanceReportNo: '',
            comments: '',
          },
        ];

  f2Rows.forEach((item, idx) => {
    const rowH = 18;
    p1.drawRectangle({
      x: M,
      y: cursorY - rowH,
      width: CONTENT_W,
      height: rowH,
      color: idx % 2 === 1 ? ALT_ROW_BG : WHITE,
      borderColor: BORDER_GRAY,
      borderWidth: 0.5,
    });
    const cells = [
      item.category,
      item.name,
      item.specification,
      item.code,
      item.supplier,
      item.customerApproval,
      item.certNumber,
      [item.functionalTestNo, item.acceptanceReportNo].filter(Boolean).join(' / ') || '-',
    ];
    let cx = M;
    cells.forEach((val, ci) => {
      p1.drawText(truncateText(val, fontReg, 7.8, f2Cols[ci].w - 8), {
        x: cx + 4,
        y: cursorY - 12,
        size: 7.8,
        font: ci === 2 || ci === 6 ? fontMono : fontReg,
        color: SLATE_TEXT,
      });
      cx += f2Cols[ci].w;
    });
    cursorY -= rowH;
  });

  if (fairForm2.items.length > maxForm2Rows) {
    cursorY -= 12;
    p1.drawText(
      `(+ ${fairForm2.items.length - maxForm2Rows} additional Form 2 items exported in AS9102 Excel workbook)`,
      {
        x: M + 4,
        y: cursorY,
        size: 7.5,
        font: fontReg,
        color: MUTED_TEXT,
      }
    );
  }

  // Quality Summary + Form 1 Sign-Off Block pinned cleanly near bottom of Page 1
  const activeBalloons = balloons.filter((b) => b.deltaStatus !== 'Deleted');
  let measuredTotal = 0;
  let passTotal = 0;
  let failTotal = 0;
  let ncrTotal = 0;
  for (const b of activeBalloons) {
    const ev = evaluateBalloonSamples(b, shopTemplate.sampleCount);
    if (ev.hasAnyMeasurement) measuredTotal++;
    if (ev.status === 'PASS') passTotal++;
    if (ev.status === 'FAIL') failTotal++;
    if (b.ncrNumber.trim()) ncrTotal++;
  }
  const pctMeasured =
    activeBalloons.length > 0 ? Math.round((measuredTotal / activeBalloons.length) * 100) : 0;

  const signTop = M + 106;
  drawBoxField(
    p1,
    M,
    signTop,
    CONTENT_W * 0.34,
    28,
    '19. NONCONFORMANCES / FAI STATUS',
    fairForm1.faiComplete ? 'No Open NCRs - FAI Complete' : 'Open Nonconformance / Pending'
  );
  drawBoxField(
    p1,
    M + CONTENT_W * 0.34,
    signTop,
    CONTENT_W * 0.66,
    28,
    'INSPECTION SUMMARY',
    `${activeBalloons.length} Active Chars | ${pctMeasured}% Inspected (${measuredTotal}/${activeBalloons.length}) | PASS: ${passTotal} | FAIL: ${failTotal} | Open NCRs: ${ncrTotal}`,
    true
  );

  const signRow2Top = signTop - 28;
  const thirdW = CONTENT_W / 3;
  drawBoxField(
    p1,
    M,
    signRow2Top,
    thirdW,
    30,
    '21. VERIFIED / PREPARED BY & 22. DATE',
    [fairForm1.preparedBy, fairForm1.preparedDate].filter(Boolean).join('  |  ')
  );
  drawBoxField(
    p1,
    M + thirdW,
    signRow2Top,
    thirdW,
    30,
    '23. REVIEWED / APPROVED BY & 24. DATE',
    [fairForm1.reviewedBy, fairForm1.reviewedDate].filter(Boolean).join('  |  ')
  );
  drawBoxField(
    p1,
    M + thirdW * 2,
    signRow2Top,
    thirdW,
    30,
    '25. CUSTOMER APPROVAL & 26. DATE',
    [fairForm1.customerApprovedBy, fairForm1.customerApprovedDate].filter(Boolean).join('  |  ')
  );

  drawBoxField(
    p1,
    M,
    signRow2Top - 30,
    CONTENT_W,
    26,
    '20. FORM 1 COMMENTS',
    fairForm1.comments || '-'
  );

  // =========================================================================
  // PAGE 2+: PAGINATED AS9102 FORM 3 / SHOP FLOOR CHARACTERISTIC REPORT
  // =========================================================================
  const f3Cols: Array<{ label: string; w: number; align?: 'left' | 'center' | 'right' }> = [
    { label: '5. Char', w: 40, align: 'center' },
    { label: '6. Ref Loc', w: 74, align: 'left' },
    { label: '7. Desig.', w: 50, align: 'center' },
    { label: '8. Requirement / Callout', w: 162, align: 'left' },
    { label: 'Min', w: 54, align: 'right' },
    { label: 'Max', w: 54, align: 'right' },
    { label: '9. Results / Meas.', w: 94, align: 'right' },
    { label: 'Status', w: 44, align: 'center' },
    { label: '10. Tooling', w: 78, align: 'left' },
    { label: '11. NCR #', w: 44, align: 'left' },
    { label: '12. Comments', w: 38, align: 'left' },
  ];

  const startForm3Page = (): { page: PDFPage; y: number } => {
    const pg = pdfDoc.addPage([PAGE_W, PAGE_H]);
    let y = PAGE_H - M;

    pg.drawRectangle({
      x: M,
      y: y - 22,
      width: CONTENT_W,
      height: 22,
      color: DARK_NAVY,
    });
    pg.drawText('AS9102 REV C — FORM 3: CHARACTERISTIC ACCOUNTABILITY & SHOP RESULTS', {
      x: M + 8,
      y: y - 14.5,
      size: 9.5,
      font: fontBold,
      color: WHITE,
    });
    const partBanner = truncateText(
      `Part: ${fairHeader.partNumber || '-'} | Rev: ${fairForm1.drawingRevisionLevel || '-'} | FAIR: ${fairHeader.fairIdentifier || '-'}`,
      fontReg,
      8,
      290
    );
    pg.drawText(partBanner, {
      x: PAGE_W - M - fontReg.widthOfTextAtSize(partBanner, 8) - 8,
      y: y - 14,
      size: 8,
      font: fontReg,
      color: rgb(0.82, 0.87, 0.94),
    });
    y -= 26;

    // Column Header Row
    pg.drawRectangle({
      x: M,
      y: y - 20,
      width: CONTENT_W,
      height: 20,
      color: LIGHT_BG,
      borderColor: BORDER_GRAY,
      borderWidth: 0.7,
    });
    let cx = M;
    for (const col of f3Cols) {
      const tw = fontBold.widthOfTextAtSize(col.label, 7.5);
      const tx =
        col.align === 'center'
          ? cx + (col.w - tw) / 2
          : col.align === 'right'
            ? cx + col.w - tw - 4
            : cx + 4;
      pg.drawText(col.label, {
        x: tx,
        y: y - 13,
        size: 7.5,
        font: fontBold,
        color: SLATE_TEXT,
      });
      cx += col.w;
    }
    return { page: pg, y: y - 20 };
  };

  let cur = startForm3Page();
  const minRowY = M + 22;

  if (balloons.length === 0) {
    cur.page.drawText('No characteristics captured in this inspection package.', {
      x: M + 10,
      y: cur.y - 22,
      size: 9,
      font: fontReg,
      color: MUTED_TEXT,
    });
  } else {
    balloons.forEach((b, idx) => {
      const reqLines = wrapTextLines(b.requirement || '-', fontMono, 7.6, f3Cols[3].w - 8, 2);
      const rowH = reqLines.length > 1 ? 25 : 18;

      if (cur.y - rowH < minRowY) {
        cur = startForm3Page();
      }

      const evalRes = evaluateBalloonSamples(b, shopTemplate.sampleCount);
      const isFail = evalRes.status === 'FAIL';
      const isPass = evalRes.status === 'PASS';

      cur.page.drawRectangle({
        x: M,
        y: cur.y - rowH,
        width: CONTENT_W,
        height: rowH,
        color: isFail ? RED_BG : idx % 2 === 1 ? ALT_ROW_BG : WHITE,
        borderColor: BORDER_GRAY,
        borderWidth: 0.45,
      });

      // Assemble compact measured readings summary
      const measValues: string[] = [];
      for (let s = 0; s < shopTemplate.sampleCount; s++) {
        const m0 = b.measuredValues[0];
        const v =
          s === 0
            ? m0 !== undefined && m0 !== ''
              ? m0
              : (b.results ?? '')
            : (b.measuredValues[s] ?? '');
        if (v.trim()) measValues.push(v.trim());
      }
      const measSummary = measValues.join(', ') || b.results || '-';

      const commentText = [b.deltaStatus ? `[${b.deltaStatus}]` : '', b.comments]
        .filter(Boolean)
        .join(' ');

      const rowVals = [
        b.charNo || '?',
        b.refLocation || `Sht ${b.page}`,
        b.designator || '-',
        '', // rendered multi-line
        b.min || '-',
        b.max || '-',
        measSummary,
        evalRes.status || '-',
        b.tooling || '-',
        b.ncrNumber || '-',
        commentText || '-',
      ];

      let cx = M;
      f3Cols.forEach((col, ci) => {
        // Subtle vertical divider
        if (ci > 0) {
          cur.page.drawLine({
            start: { x: cx, y: cur.y },
            end: { x: cx, y: cur.y - rowH },
            thickness: 0.35,
            color: BORDER_GRAY,
          });
        }

        if (ci === 3) {
          reqLines.forEach((line, li) => {
            cur.page.drawText(line, {
              x: cx + 4,
              y: cur.y - 10.5 - li * 9.5,
              size: 7.6,
              font: fontMono,
              color: SLATE_TEXT,
            });
          });
        } else if (ci === 7 && (isPass || isFail)) {
          const pillW = 32;
          const pillH = 11.5;
          const px = cx + (col.w - pillW) / 2;
          const py = cur.y - rowH + (rowH - pillH) / 2;
          cur.page.drawRectangle({
            x: px,
            y: py,
            width: pillW,
            height: pillH,
            color: isFail ? RED_ACCENT : GREEN_BG,
            borderColor: isFail ? RED_ACCENT : GREEN_ACCENT,
            borderWidth: 0.5,
          });
          const label = isFail ? 'FAIL' : 'PASS';
          const tw = fontBold.widthOfTextAtSize(label, 6.8);
          cur.page.drawText(label, {
            x: px + (pillW - tw) / 2,
            y: py + 3.2,
            size: 6.8,
            font: fontBold,
            color: isFail ? WHITE : GREEN_ACCENT,
          });
        } else {
          const fnt =
            ci === 0 ? fontBold : ci === 4 || ci === 5 || ci === 6 ? fontMono : fontReg;
          const fSize = ci === 0 ? 8 : 7.6;
          const text = truncateText(rowVals[ci], fnt, fSize, col.w - 7);
          const tw = fnt.widthOfTextAtSize(text, fSize);
          const tx =
            col.align === 'center'
              ? cx + (col.w - tw) / 2
              : col.align === 'right'
                ? cx + col.w - tw - 4
                : cx + 4;
          cur.page.drawText(text, {
            x: tx,
            y: cur.y - rowH / 2 - 2.6,
            size: fSize,
            font: fnt,
            color: ci === 0 ? RED_ACCENT : isFail && ci === 6 ? RED_ACCENT : SLATE_TEXT,
          });
        }

        cx += col.w;
      });

      cur.y -= rowH;
    });
  }

  // Stamp clean page footers ("Page X of Y") and optional diagonal watermark on every page
  const allPages = pdfDoc.getPages();
  const wmText =
    exportBranding?.watermarkEnabled && exportBranding.watermarkApplyToFairReport
      ? toPdfReportSafeText(exportBranding.watermarkText || '')
      : '';
  const wmColor = wmText ? parseHexToPdfRgb(exportBranding?.watermarkColor || '#DC2626') : RED_ACCENT;
  const wmOpacity = Math.max(0.05, Math.min(0.35, Number(exportBranding?.watermarkOpacity) || 0.14));

  allPages.forEach((pg, idx) => {
    const leftFooter = truncateText(
      `PrintBalloon Local FAIR Report — ${fileName || fairHeader.partNumber || 'Untitled Print'}`,
      fontReg,
      7.2,
      460
    );
    const rightFooter = `Page ${idx + 1} of ${allPages.length}`;
    pg.drawText(leftFooter, {
      x: M,
      y: 14,
      size: 7.2,
      font: fontReg,
      color: MUTED_TEXT,
    });
    pg.drawText(rightFooter, {
      x: PAGE_W - M - fontReg.widthOfTextAtSize(rightFooter, 7.2),
      y: 14,
      size: 7.2,
      font: fontReg,
      color: MUTED_TEXT,
    });

    if (wmText) {
      const diag = Math.hypot(PAGE_W, PAGE_H);
      let wmSize = 62;
      const unitW = fontBold.widthOfTextAtSize(wmText, 1);
      if (unitW > 0 && unitW * wmSize > diag * 0.64) {
        wmSize = Math.max(14, (diag * 0.64) / unitW);
      }
      const tw = fontBold.widthOfTextAtSize(wmText, wmSize);
      const ch = wmSize * 0.72;
      const thetaDeg = 32;
      const rad = (thetaDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      pg.drawText(wmText, {
        x: PAGE_W / 2 - (tw / 2) * cos + (ch / 2) * sin,
        y: PAGE_H / 2 - (tw / 2) * sin - (ch / 2) * cos,
        size: wmSize,
        font: fontBold,
        color: wmColor,
        opacity: wmOpacity,
        rotate: degrees(thetaDeg),
      });
    }
  });

  return pdfDoc.save();
}
