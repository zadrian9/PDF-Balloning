import type {
  AlignmentKind,
  BalloonItem,
  DistributionKind,
  NormalizedPoint,
  NormalizedRect,
  ZoneGridConfig,
} from '../types';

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

export function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) {
    return mod;
  }
  return 0;
}

/**
 * Rotates a normalized 0..1 visual top-left point clockwise by 90°, 180°, or 270° (-90°).
 * Keeps placed balloons and leader targets locked to the exact drawing features when
 * a scanned sheet is rotated 90° CW or CCW.
 */
export function rotateNormalizedPoint(
  pt: NormalizedPoint,
  deltaDeg: 90 | -90 | 180 | 270
): NormalizedPoint {
  const rot = normalizeRotation(deltaDeg);
  switch (rot) {
    case 90:
      return { x: clamp01(1 - pt.y), y: clamp01(pt.x) };
    case 180:
      return { x: clamp01(1 - pt.x), y: clamp01(1 - pt.y) };
    case 270:
      return { x: clamp01(pt.y), y: clamp01(1 - pt.x) };
    case 0:
    default:
      return { x: clamp01(pt.x), y: clamp01(pt.y) };
  }
}

/**
 * Rotates a normalized 0..1 visual rectangle clockwise by 90°, 180°, or 270° (-90°).
 */
export function rotateNormalizedRect(
  rect: NormalizedRect,
  deltaDeg: 90 | -90 | 180 | 270
): NormalizedRect {
  const p1 = rotateNormalizedPoint({ x: rect.x, y: rect.y }, deltaDeg);
  const p2 = rotateNormalizedPoint({ x: rect.x + rect.w, y: rect.y + rect.h }, deltaDeg);
  return normalizeRect(p1.x, p1.y, p2.x, p2.y);
}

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
      return { x: ny * pageWidth, y: nx * pageHeight };
    case 180:
      return { x: (1 - nx) * pageWidth, y: ny * pageHeight };
    case 270:
      return { x: (1 - ny) * pageWidth, y: (1 - nx) * pageHeight };
    case 0:
    default:
      return { x: nx * pageWidth, y: (1 - ny) * pageHeight };
  }
}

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
      return { x: py / safeH, y: px / safeW };
    case 180:
      return { x: 1 - px / safeW, y: py / safeH };
    case 270:
      return { x: 1 - py / safeH, y: 1 - px / safeW };
    case 0:
    default:
      return { x: px / safeW, y: 1 - py / safeH };
  }
}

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
    normalizedToPdfPoint(rect.x + rect.w, rect.y + rect.h, pageWidth, pageHeight, rotationAngle),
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

export function computePointLeaderSegment(
  balloonCenter: { x: number; y: number },
  balloonRadius: number,
  targetPoint: { x: number; y: number }
): LeaderSegment | null {
  const dx = targetPoint.x - balloonCenter.x;
  const dy = targetPoint.y - balloonCenter.y;
  const dist = Math.hypot(dx, dy);

  if (dist <= balloonRadius + 1) {
    return null;
  }

  const ux = dx / dist;
  const uy = dy / dist;

  return {
    x1: balloonCenter.x + ux * balloonRadius,
    y1: balloonCenter.y + uy * balloonRadius,
    x2: targetPoint.x,
    y2: targetPoint.y,
  };
}

/**
 * Computes two wing points for a crisp filled arrowhead pointing at (x2, y2).
 */
export function computeArrowheadWings(
  segment: LeaderSegment,
  headLength = 7,
  headHalfWidth = 3.2
): [PdfPoint, PdfPoint] {
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const baseX = segment.x2 - ux * headLength;
  const baseY = segment.y2 - uy * headLength;

  return [
    { x: baseX + px * headHalfWidth, y: baseY + py * headHalfWidth },
    { x: baseX - px * headHalfWidth, y: baseY - py * headHalfWidth },
  ];
}

/**
 * Builds a closed SVG path consisting of outward-bowing quadratic Bezier scallops
 * tracing the perimeter of a rectangle (x, y, width, height) in y-down space.
 * Compatible with both DOM <svg><path d=.../> and pdf-lib page.drawSvgPath().
 */
export function buildRevisionCloudPath(
  x: number,
  y: number,
  width: number,
  height: number,
  scallopLength = 14
): string {
  const w = Math.max(4, width);
  const h = Math.max(4, height);
  const step = Math.max(6, Math.min(scallopLength, Math.max(w, h) / 2));

  const edges: Array<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    nx: number;
    ny: number;
  }> = [
    { x0: x, y0: y, x1: x + w, y1: y, nx: 0, ny: -1 }, // top (outward up)
    { x0: x + w, y0: y, x1: x + w, y1: y + h, nx: 1, ny: 0 }, // right (outward right)
    { x0: x + w, y0: y + h, x1: x, y1: y + h, nx: 0, ny: 1 }, // bottom (outward down)
    { x0: x, y0: y + h, x1: x, y1: y, nx: -1, ny: 0 }, // left (outward left)
  ];

  const parts: string[] = [`M ${x.toFixed(2)} ${y.toFixed(2)}`];

  for (const edge of edges) {
    const edgeLen = Math.hypot(edge.x1 - edge.x0, edge.y1 - edge.y0);
    const count = Math.max(1, Math.round(edgeLen / step));
    const segLen = edgeLen / count;
    const bulge = Math.min(segLen * 0.58, step * 0.65);

    for (let i = 0; i < count; i++) {
      const t0 = i / count;
      const t1 = (i + 1) / count;
      const sx = edge.x0 + (edge.x1 - edge.x0) * t0;
      const sy = edge.y0 + (edge.y1 - edge.y0) * t0;
      const ex = edge.x0 + (edge.x1 - edge.x0) * t1;
      const ey = edge.y0 + (edge.y1 - edge.y0) * t1;
      const cx = (sx + ex) / 2 + edge.nx * bulge;
      const cy = (sy + ey) / 2 + edge.ny * bulge;
      parts.push(`Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${ex.toFixed(2)} ${ey.toFixed(2)}`);
    }
  }

  parts.push('Z');
  return parts.join(' ');
}

/**
 * Generates polygon vertices centered at (0, 0) for non-circular balloon shapes
 * ('hexagon', 'square', 'flag') in visual space (y-down or y-up symmetric).
 */
export function getBalloonShapeVertices(
  shape: 'hexagon' | 'square' | 'flag',
  radius: number
): PdfPoint[] {
  if (shape === 'square') {
    const r = radius * 0.92;
    return [
      { x: -r, y: -r },
      { x: r, y: -r },
      { x: r, y: r },
      { x: -r, y: r },
    ];
  }

  if (shape === 'flag') {
    // Aerospace/ASME pentagon inspection flag pointing right
    const r = radius;
    return [
      { x: -r * 0.95, y: -r * 0.85 },
      { x: r * 0.45, y: -r * 0.85 },
      { x: r * 1.15, y: 0 },
      { x: r * 0.45, y: r * 0.85 },
      { x: -r * 0.95, y: r * 0.85 },
    ];
  }

  // Regular flat-top hexagon
  const pts: PdfPoint[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    pts.push({
      x: Math.cos(angle) * radius * 1.08,
      y: Math.sin(angle) * radius * 1.08,
    });
  }
  return pts;
}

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

/**
 * Computes aligned normalized coordinates for a subset of selected balloons.
 */
export function computeAlignedPositions(
  balloons: BalloonItem[],
  selectedIds: Set<string>,
  alignment: AlignmentKind
): Map<string, NormalizedPoint> {
  const targets = balloons.filter((b) => selectedIds.has(b.id));
  const updates = new Map<string, NormalizedPoint>();
  if (targets.length < 2) return updates;

  if (alignment === 'left') {
    const minX = Math.min(...targets.map((b) => b.x));
    for (const b of targets) updates.set(b.id, { x: minX, y: b.y });
  } else if (alignment === 'right') {
    const maxX = Math.max(...targets.map((b) => b.x));
    for (const b of targets) updates.set(b.id, { x: maxX, y: b.y });
  } else if (alignment === 'top') {
    const minY = Math.min(...targets.map((b) => b.y));
    for (const b of targets) updates.set(b.id, { x: b.x, y: minY });
  } else if (alignment === 'bottom') {
    const maxY = Math.max(...targets.map((b) => b.y));
    for (const b of targets) updates.set(b.id, { x: b.x, y: maxY });
  }

  return updates;
}

/**
 * Evenly distributes 3 or more selected balloons horizontally or vertically
 * between their outermost anchors.
 */
export function computeDistributedPositions(
  balloons: BalloonItem[],
  selectedIds: Set<string>,
  axis: DistributionKind
): Map<string, NormalizedPoint> {
  const targets = balloons.filter((b) => selectedIds.has(b.id));
  const updates = new Map<string, NormalizedPoint>();
  if (targets.length < 3) return updates;

  const sorted = [...targets].sort((a, b) =>
    axis === 'horizontal' ? a.x - b.x : a.y - b.y
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = axis === 'horizontal' ? last.x - first.x : last.y - first.y;
  const step = span / (sorted.length - 1);

  sorted.forEach((b, idx) => {
    if (axis === 'horizontal') {
      updates.set(b.id, { x: clamp01(first.x + step * idx), y: b.y });
    } else {
      updates.set(b.id, { x: b.x, y: clamp01(first.y + step * idx) });
    }
  });

  return updates;
}
