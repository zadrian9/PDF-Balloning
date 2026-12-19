import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { BalloonItem, BalloonStyle, ExportBrandingConfig, RevisionCloud } from '../types';
import {
  buildRevisionCloudPath,
  computeArrowheadWings,
  computeLeaderSegment,
  computePointLeaderSegment,
  getBalloonShapeVertices,
  normalizeRotation,
  normalizedRectToPdfRect,
  normalizedToPdfPoint,
} from './coordinateMath';

function parseHexToRgb(hex: string) {
  const clean = hex.replace('#', '').trim();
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

export function computeRotatedTextPlacement(
  centerX: number,
  centerY: number,
  textWidth: number,
  capHeight: number,
  rotationAngle: number
): { x: number; y: number; rotateDeg: 0 | 90 | 180 | 270 } {
  const rot = normalizeRotation(rotationAngle);
  switch (rot) {
    case 90:
      return { x: centerX + capHeight / 2, y: centerY - textWidth / 2, rotateDeg: 90 };
    case 180:
      return { x: centerX + textWidth / 2, y: centerY + capHeight / 2, rotateDeg: 180 };
    case 270:
      return { x: centerX - capHeight / 2, y: centerY + textWidth / 2, rotateDeg: 270 };
    case 0:
    default:
      return { x: centerX - textWidth / 2, y: centerY - capHeight / 2, rotateDeg: 0 };
  }
}

/**
 * Rotates a 2D offset vector (dx, dy) in SVG y-down space into pdf-lib's
 * drawSvgPath relative y-down space compensated for PDF /Rotate angle.
 */
function rotateVertexForPdfPage(
  dx: number,
  dy: number,
  rot: 0 | 90 | 180 | 270
): { x: number; y: number } {
  // Visual right (+dx) and visual down (+dy) mapped to PDF (x-right, y-down-for-svgPath)
  switch (rot) {
    case 90:
      return { x: dy, y: -dx };
    case 180:
      return { x: -dx, y: -dy };
    case 270:
      return { x: -dy, y: dx };
    case 0:
    default:
      return { x: dx, y: dy };
  }
}

function buildClosedSvgPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  const segments = [`M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`];
  for (const p of rest) {
    segments.push(`L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`);
  }
  segments.push('Z');
  return segments.join(' ');
}

function drawPdfDiagonalWatermark(
  page: PDFPage,
  font: PDFFont,
  branding?: ExportBrandingConfig
): void {
  if (!branding?.watermarkEnabled || !branding.watermarkApplyToBalloonedPdf) return;
  const text = toWinAnsiSafeText(branding.watermarkText || '');
  if (!text) return;

  const { width: pageW, height: pageH } = page.getSize();
  const rot = normalizeRotation(page.getRotation().angle);
  const visualW = rot === 90 || rot === 270 ? pageH : pageW;
  const visualH = rot === 90 || rot === 270 ? pageW : pageH;
  const visualDiag = Math.hypot(visualW, visualH);

  let fontSize = Math.max(18, Math.min(120, Math.min(visualW, visualH) * 0.11));
  const unitWidth = font.widthOfTextAtSize(text, 1);
  if (unitWidth > 0 && unitWidth * fontSize > visualDiag * 0.68) {
    fontSize = Math.max(12, (visualDiag * 0.68) / unitWidth);
  }

  const textWidth = font.widthOfTextAtSize(text, fontSize);
  const capHeight = fontSize * 0.72;
  const center = normalizedToPdfPoint(0.5, 0.5, pageW, pageH, rot);
  const thetaDeg = (rot + 35) % 360;
  const rad = (thetaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const x = center.x - (textWidth / 2) * cos + (capHeight / 2) * sin;
  const y = center.y - (textWidth / 2) * sin - (capHeight / 2) * cos;
  const opacity = Math.max(0.05, Math.min(0.35, Number(branding.watermarkOpacity) || 0.14));

  page.drawText(text, {
    x,
    y,
    size: fontSize,
    font,
    color: parseHexToRgb(branding.watermarkColor || '#DC2626'),
    opacity,
    rotate: degrees(thetaDeg),
  });
}

/**
 * Stamps true vector balloons (circle, hexagon, square, or flag), upright
 * centered numerals, perimeter-anchored or manual leader lines (with optional
 * vector arrowheads), optional capture boxes, scalloped revision clouds,
 * and optional rotation-aware diagonal watermarks directly onto untouched PDF bytes.
 */
export async function exportBalloonedPdfBytes(
  originalPdfBytes: Uint8Array,
  balloons: BalloonItem[],
  style: BalloonStyle,
  revisionClouds: RevisionCloud[] = [],
  exportBranding?: ExportBrandingConfig
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalPdfBytes.slice());
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  // Optional diagonal watermark stamped first so vector balloons remain crisp on top
  if (exportBranding?.watermarkEnabled && exportBranding.watermarkApplyToBalloonedPdf) {
    for (const page of pages) {
      drawPdfDiagonalWatermark(page, font, exportBranding);
    }
  }

  const defaultStrokeColor = parseHexToRgb(style.strokeColor);
  const fillColor = parseHexToRgb(style.fillColor);
  const defaultTextColor = parseHexToRgb(style.textColor);
  const deltaColorMap = {
    Added: parseHexToRgb('#059669'),
    Modified: parseHexToRgb('#D97706'),
    Deleted: parseHexToRgb('#64748B'),
  };
  const radiusPt = Math.max(7, Math.min(28, style.radiusPx));
  const fontScale = Math.max(0.7, Math.min(1.3, style.fontScale ?? 1));

  for (const item of balloons) {
    const pageIdx = item.page - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;

    const strokeColor =
      item.deltaStatus && item.deltaStatus in deltaColorMap
        ? deltaColorMap[item.deltaStatus]
        : defaultStrokeColor;
    const textColor =
      item.deltaStatus && item.deltaStatus in deltaColorMap
        ? deltaColorMap[item.deltaStatus]
        : defaultTextColor;

    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();
    const rot = normalizeRotation(page.getRotation().angle);

    const center = normalizedToPdfPoint(item.x, item.y, pageW, pageH, rot);

    // 1. Optional capture box + perimeter-anchored leader line / arrow
    if (item.box) {
      const pdfBox = normalizedRectToPdfRect(item.box, pageW, pageH, rot);

      if (style.showCaptureBoxes) {
        page.drawRectangle({
          x: pdfBox.x,
          y: pdfBox.y,
          width: pdfBox.width,
          height: pdfBox.height,
          borderColor: strokeColor,
          borderWidth: 0.75,
          borderOpacity: 0.65,
          color: strokeColor,
          opacity: 0.04,
        });
      }

      if (style.leaderStyle !== 'none') {
        const segment = computeLeaderSegment(center, radiusPt, {
          minX: pdfBox.x,
          minY: pdfBox.y,
          maxX: pdfBox.x + pdfBox.width,
          maxY: pdfBox.y + pdfBox.height,
        });
        if (segment) {
          page.drawLine({
            start: { x: segment.x1, y: segment.y1 },
            end: { x: segment.x2, y: segment.y2 },
            thickness: 1.15,
            color: strokeColor,
            opacity: 0.92,
          });

          if (style.leaderStyle === 'arrow') {
            const [w1, w2] = computeArrowheadWings(segment, 7.5, 3.2);
            // drawSvgPath uses y-down relative to anchor (segment.x2, segment.y2)
            const arrowPath = buildClosedSvgPath([
              { x: 0, y: 0 },
              { x: w1.x - segment.x2, y: -(w1.y - segment.y2) },
              { x: w2.x - segment.x2, y: -(w2.y - segment.y2) },
            ]);
            page.drawSvgPath(arrowPath, {
              x: segment.x2,
              y: segment.y2,
              color: strokeColor,
              opacity: 0.95,
            });
          }
        }
      }
    } else if (item.leaderTarget && style.leaderStyle !== 'none') {
      const targetPdf = normalizedToPdfPoint(
        item.leaderTarget.x,
        item.leaderTarget.y,
        pageW,
        pageH,
        rot
      );
      const segment = computePointLeaderSegment(center, radiusPt, targetPdf);
      if (segment) {
        page.drawLine({
          start: { x: segment.x1, y: segment.y1 },
          end: { x: segment.x2, y: segment.y2 },
          thickness: 1.15,
          color: strokeColor,
          opacity: 0.92,
        });

        if (style.leaderStyle === 'arrow') {
          const [w1, w2] = computeArrowheadWings(segment, 7.5, 3.2);
          const arrowPath = buildClosedSvgPath([
            { x: 0, y: 0 },
            { x: w1.x - segment.x2, y: -(w1.y - segment.y2) },
            { x: w2.x - segment.x2, y: -(w2.y - segment.y2) },
          ]);
          page.drawSvgPath(arrowPath, {
            x: segment.x2,
            y: segment.y2,
            color: strokeColor,
            opacity: 0.95,
          });
        }
      }
    }

    // 2. Vector balloon shape
    if (style.shape === 'circle') {
      page.drawCircle({
        x: center.x,
        y: center.y,
        size: radiusPt,
        color: fillColor,
        opacity: style.fillOpacity,
        borderColor: strokeColor,
        borderWidth: 1.6,
      });
    } else {
      const verts = getBalloonShapeVertices(style.shape, radiusPt).map((v) =>
        rotateVertexForPdfPage(v.x, v.y, rot)
      );
      const svgPath = buildClosedSvgPath(verts);
      page.drawSvgPath(svgPath, {
        x: center.x,
        y: center.y,
        color: fillColor,
        opacity: style.fillOpacity,
        borderColor: strokeColor,
        borderWidth: 1.6,
      });
    }

    // 3. Visually upright, centered characteristic number (WinAnsi-safe for StandardFonts)
    const label = toWinAnsiSafeText(item.charNo || '?') || '?';
    const baseSize =
      label.length <= 2
        ? radiusPt * 0.95
        : label.length === 3
          ? radiusPt * 0.76
          : radiusPt * 0.62;
    const fontSize = baseSize * fontScale;
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const capHeight = fontSize * 0.72;
    const placement = computeRotatedTextPlacement(
      center.x,
      center.y,
      textWidth,
      capHeight,
      rot
    );

    page.drawText(label, {
      x: placement.x,
      y: placement.y,
      size: fontSize,
      font,
      color: textColor,
      rotate: degrees(placement.rotateDeg),
    });
  }

  // 4. Vector scalloped Revision Clouds
  for (const cloud of revisionClouds) {
    const pageIdx = cloud.page - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;

    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();
    const rot = normalizeRotation(page.getRotation().angle);
    const pdfBox = normalizedRectToPdfRect(cloud.rect, pageW, pageH, rot);
    const cloudColor = parseHexToRgb(cloud.color || '#DC2626');
    const scallop = Math.max(10, Math.min(20, Math.min(pdfBox.width, pdfBox.height) * 0.25));
    const cloudPath = buildRevisionCloudPath(0, 0, pdfBox.width, pdfBox.height, scallop);

    // drawSvgPath uses y-down relative to (x, y); anchor at top-left of pdfBox in PDF y-up coords
    page.drawSvgPath(cloudPath, {
      x: pdfBox.x,
      y: pdfBox.y + pdfBox.height,
      borderColor: cloudColor,
      borderWidth: 1.5,
      borderOpacity: 0.9,
      color: cloudColor,
      opacity: 0.04,
    });

    const labelText = toWinAnsiSafeText(cloud.label.trim());
    if (labelText) {
      const fontSize = 8.5;
      const textWidth = font.widthOfTextAtSize(labelText, fontSize);
      const capHeight = fontSize * 0.72;
      const badgeAnchor = normalizedToPdfPoint(
        Math.min(0.96, cloud.rect.x + cloud.rect.w),
        Math.max(0.015, cloud.rect.y - 0.012),
        pageW,
        pageH,
        rot
      );
      const placement = computeRotatedTextPlacement(
        badgeAnchor.x,
        badgeAnchor.y,
        textWidth,
        capHeight,
        rot
      );
      page.drawText(labelText, {
        x: placement.x,
        y: placement.y,
        size: fontSize,
        font,
        color: cloudColor,
        rotate: degrees(placement.rotateDeg),
      });
    }
  }

  return pdfDoc.save();
}

/**
 * Maps common engineering Unicode symbols and strips any remaining characters
 * outside WinAnsi (0x20-0x7E, 0xA0-0xFF) so StandardFonts.HelveticaBold never throws.
 */
export function toWinAnsiSafeText(raw: string): string {
  const mapped = raw
    .replace(/[Δ∆]/g, 'D')
    .replace(/[⌀∅]/g, 'Ø')
    .replace(/[–—−]/g, '-')
    .replace(/×/g, 'x')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[•·]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  let out = '';
  for (let i = 0; i < mapped.length; i++) {
    const code = mapped.charCodeAt(i);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += mapped[i];
    }
  }
  return out.trim();
}

/**
 * Extracts a single 1-indexed sheet from the original PDF and stamps only that
 * sheet's vector balloons & revision clouds onto it (preserving original page size & /Rotate).
 */
export async function exportSingleSheetPdfBytes(
  originalPdfBytes: Uint8Array,
  pageNumber: number,
  balloons: BalloonItem[],
  style: BalloonStyle,
  revisionClouds: RevisionCloud[] = [],
  exportBranding?: ExportBrandingConfig
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(originalPdfBytes.slice());
  const pageCount = srcDoc.getPageCount();
  const idx = Math.max(0, Math.min(pageCount - 1, pageNumber - 1));

  const singleDoc = await PDFDocument.create();
  const [copied] = await singleDoc.copyPages(srcDoc, [idx]);
  singleDoc.addPage(copied);
  const singleBaseBytes = await singleDoc.save();

  const sheetBalloons = balloons
    .filter((b) => b.page === idx + 1)
    .map((b) => ({ ...b, page: 1 }));
  const sheetClouds = revisionClouds
    .filter((c) => c.page === idx + 1)
    .map((c) => ({ ...c, page: 1 }));

  return exportBalloonedPdfBytes(
    singleBaseBytes,
    sheetBalloons,
    style,
    sheetClouds,
    exportBranding
  );
}

/**
 * Produces one standalone vector-stamped PDF per sheet in the drawing set,
 * ideal for multi-sheet batch ZIP exports and shop-floor traveler packets.
 */
export async function exportPerSheetPdfFiles(
  originalPdfBytes: Uint8Array,
  balloons: BalloonItem[],
  style: BalloonStyle,
  stem: string,
  revisionClouds: RevisionCloud[] = [],
  exportBranding?: ExportBrandingConfig
): Promise<Array<{ pageNumber: number; fileName: string; bytes: Uint8Array }>> {
  const srcDoc = await PDFDocument.load(originalPdfBytes.slice());
  const pageCount = srcDoc.getPageCount();
  const padDigits = pageCount >= 100 ? 3 : 2;
  const results: Array<{ pageNumber: number; fileName: string; bytes: Uint8Array }> = [];

  for (let p = 1; p <= pageCount; p++) {
    const singleDoc = await PDFDocument.create();
    const [copied] = await singleDoc.copyPages(srcDoc, [p - 1]);
    singleDoc.addPage(copied);
    const singleBaseBytes = await singleDoc.save();
    const sheetBalloons = balloons
      .filter((b) => b.page === p)
      .map((b) => ({ ...b, page: 1 }));
    const sheetClouds = revisionClouds
      .filter((c) => c.page === p)
      .map((c) => ({ ...c, page: 1 }));
    const stamped = await exportBalloonedPdfBytes(
      singleBaseBytes,
      sheetBalloons,
      style,
      sheetClouds,
      exportBranding
    );
    const label = String(p).padStart(padDigits, '0');
    results.push({
      pageNumber: p,
      fileName: `${stem}_sheet_${label}.pdf`,
      bytes: stamped,
    });
  }

  return results;
}

