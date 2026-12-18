import type { NormalizedPoint, NormalizedRect, ZoneGridConfig } from '../types';

export interface PdfPoint {
  x: number;
  y: number;
}

export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LeaderSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function normalizeRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): NormalizedRect {
  const left = clamp01(Math.min(x1, x2));
  const right = clamp01(Math.max(x1, x2));
  const top = clamp01(Math.min(y1, y2));
  const bottom = clamp01(Math.max(y1, y2));
  return {
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
  };
}

/**
 * Normalizes any PDF /Rotate angle into 0 | 90 | 180 | 270.
 */
export function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) {
    return mod;
  }
  return 0;
}

/**
 * Converts normalized visual top-left coordinates (0..1, 0..1) into unrotated
 * PDF user-space points (bottom-left origin) used by pdf-lib.
 *
 * W = page.getSize().width (unrotated MediaBox width)
 * H = page.getSize().height (unrotated MediaBox height)
 */
export function normalizedToPdfPoint(
  nx: number,
  ny: number,
  pageWidth: number,
  pageHeight: number,
  rotationAngle: number
): PdfPoint {
  const rot = normalizeRotation(rotationAngle);
  switch (rot) {
    case 90:
      return {
        x: ny * pageWidth,
        y: nx * pageHeight,
      };
    case 180:
      return {
        x: (1 - nx) * pageWidth,
        y: ny * pageHeight,
      };
    case 270:
      return {
        x: (1 - ny) * pageWidth,
        y: (1 - nx) * pageHeight,
      };
    case 0:
    default:
      return {
        x: nx * pageWidth,
        y: (1 - ny) * pageHeight,
      };
  }
}

/**
 * Inverse of normalizedToPdfPoint: converts PDF user-space points back to
 * visual top-left normalized coordinates (0..1, 0..1).
 */
export function pdfPointToNormalized(
  px: number,
  py: number,
  pageWidth: number,
  pageHeight: number,
  rotationAngle: number
): NormalizedPoint {
  const rot = normalizeRotation(rotationAngle);
  const safeW = pageWidth || 1;
  const safeH = pageHeight || 1;
  switch (rot) {
    case 90:
      return {
        x: py / safeH,
        y: px / safeW,
      };
    case 180:
      return {
        x: 1 - px / safeW,
        y: py / safeH,
      };
    case 270:
      return {
        x: 1 - py / safeH,
        y: 1 - px / safeW,
      };
    case 0:
    default:
      return {
        x: px / safeW,
        y: 1 - py / safeH,
      };
  }
}

/**
 * Maps a normalized visual capture box into an axis-aligned rectangle in PDF
 * user-space points suitable for pdf-lib drawRectangle().
 */
export function normalizedRectToPdfRect(
  rect: NormalizedRect,
  pageWidth: number,
  pageHeight: number,
  rotationAngle: number
): PdfRect {
  const corners = [
    normalizedToPdfPoint(rect.x, rect.y, pageWidth, pageHeight, rotationAngle),
    normalizedToPdfPoint(rect.x + rect.w, rect.y, pageWidth, pageHeight, rotationAngle),
    normalizedToPdfPoint(rect.x, rect.y + rect.h, pageWidth, pageHeight, rotationAngle),
    normalizedToPdfPoint(
      rect.x + rect.w,
      rect.y + rect.h,
      pageWidth,
      pageHeight,
      rotationAngle
    ),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Computes the nearest point on the perimeter of an axis-aligned box to a given
 * point (works in both top-left canvas space and bottom-left PDF space).
 */
export function nearestPointOnBoxPerimeter(
  pt: { x: number; y: number },
  box: { minX: number; minY: number; maxX: number; maxY: number }
): { x: number; y: number } {
  const { minX, minY, maxX, maxY } = box;
  const insideX = pt.x >= minX && pt.x <= maxX;
  const insideY = pt.y >= minY && pt.y <= maxY;

  if (!insideX || !insideY) {
    return {
      x: Math.max(minX, Math.min(maxX, pt.x)),
      y: Math.max(minY, Math.min(maxY, pt.y)),
    };
  }

  // Point lies inside box: project to the closest of the 4 edges.
  const dLeft = pt.x - minX;
  const dRight = maxX - pt.x;
  const dTop = pt.y - minY;
  const dBottom = maxY - pt.y;
  const minDist = Math.min(dLeft, dRight, dTop, dBottom);

  if (minDist === dLeft) return { x: minX, y: pt.y };
  if (minDist === dRight) return { x: maxX, y: pt.y };
  if (minDist === dTop) return { x: pt.x, y: minY };
  return { x: pt.x, y: maxY };
}

/**
 * Computes the leader line segment from the balloon circle's outer edge to the
 * nearest point on the capture box perimeter so the leader never crosses over
 * balloon text or dimension text.
 */
export function computeLeaderSegment(
  balloonCenter: { x: number; y: number },
  balloonRadius: number,
  box: { minX: number; minY: number; maxX: number; maxY: number }
): LeaderSegment | null {
  const target = nearestPointOnBoxPerimeter(balloonCenter, box);
  const dx = target.x - balloonCenter.x;
  const dy = target.y - balloonCenter.y;
  const dist = Math.hypot(dx, dy);

  if (dist <= balloonRadius + 0.5) {
    return null;
  }

  const ux = dx / dist;
  const uy = dy / dist;

  return {
    x1: balloonCenter.x + ux * balloonRadius,
    y1: balloonCenter.y + uy * balloonRadius,
    x2: target.x,
    y2: target.y,
  };
}

/**
 * Computes the engineering drawing reference location (e.g. "Sht 1, Zone B4")
 * from normalized (0..1) visual top-left coordinates and the configured grid.
 */
export function computeDrawingZone(
  nx: number,
  ny: number,
  pageNumber: number,
  zoneGrid: ZoneGridConfig
): string {
  const { cols, rows, margins } = zoneGrid;
  if (cols.length === 0 || rows.length === 0) {
    return `Sht ${pageNumber}`;
  }

  const usableW = Math.max(0.01, 1 - margins.left - margins.right);
  const usableH = Math.max(0.01, 1 - margins.top - margins.bottom);

  const relX = clamp01((nx - margins.left) / usableW);
  const relY = clamp01((ny - margins.top) / usableH);

  const colIdx = Math.min(cols.length - 1, Math.floor(relX * cols.length));
  const rowIdx = Math.min(rows.length - 1, Math.floor(relY * rows.length));

  return `Sht ${pageNumber}, Zone ${rows[rowIdx]}${cols[colIdx]}`;
}

/**
 * Suggests a clean initial balloon placement just outside a capture box so
 * the balloon never covers the captured dimension or overflows sheet bounds.
 */
export function suggestBalloonPositionForBox(
  box: NormalizedRect,
  offsetX = 0.032,
  offsetY = 0.032
): NormalizedPoint {
  const preferRight = box.x + box.w + offsetX <= 0.96;
  const preferTop = box.y - offsetY >= 0.04;

  const x = preferRight
    ? clamp01(box.x + box.w + offsetX)
    : clamp01(Math.max(0.03, box.x - offsetX));
  const y = preferTop
    ? clamp01(box.y - offsetY)
    : clamp01(Math.min(0.96, box.y + box.h + offsetY));

  return { x, y };
}
