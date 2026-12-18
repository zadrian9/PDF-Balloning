import { describe, expect, it } from 'vitest';
import { DEFAULT_ZONE_GRID, type BalloonItem } from '../../types';
import {
  computeAlignedPositions,
  computeArrowheadWings,
  computeDistributedPositions,
  computeDrawingZone,
  computeLeaderSegment,
  getBalloonShapeVertices,
  normalizedRectToPdfRect,
  normalizedToPdfPoint,
  pdfPointToNormalized,
  suggestBalloonPositionForBox,
} from '../coordinateMath';
import { computeRotatedTextPlacement } from '../exportPdf';

function makeDummyBalloon(id: string, x: number, y: number): BalloonItem {
  return {
    id,
    charNo: id,
    page: 1,
    x,
    y,
    source: 'manual',
    refLocation: 'Sht 1, Zone B4',
    designator: '',
    requirement: '',
    results: '',
    tooling: '',
    ncrNumber: '',
    comments: '',
    qty: '1',
    featureType: 'Linear',
    nominal: '',
    tolPlus: '',
    tolMinus: '',
    min: '',
    max: '',
    units: 'in',
    inspectionMethod: '',
    measuredValues: ['', '', ''],
  };
}

describe('coordinateMath', () => {
  const W = 1224;
  const H = 792;

  it.each([0, 90, 180, 270] as const)(
    'round-trips normalized <-> PDF coordinates accurately at %d° rotation',
    (rot) => {
      const samples = [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.5 },
        { x: 0.85, y: 0.12 },
        { x: 0.27, y: 0.91 },
      ];
      for (const pt of samples) {
        const pdfPt = normalizedToPdfPoint(pt.x, pt.y, W, H, rot);
        const back = pdfPointToNormalized(pdfPt.x, pdfPt.y, W, H, rot);
        expect(back.x).toBeCloseTo(pt.x, 6);
        expect(back.y).toBeCloseTo(pt.y, 6);
      }
    }
  );

  it('matches exact PROJECT_SPEC rotation formulas for 0°, 90°, 180°, 270°', () => {
    const nx = 0.25;
    const ny = 0.4;

    expect(normalizedToPdfPoint(nx, ny, W, H, 0)).toEqual({
      x: nx * W,
      y: (1 - ny) * H,
    });
    expect(normalizedToPdfPoint(nx, ny, W, H, 90)).toEqual({
      x: ny * W,
      y: nx * H,
    });
    expect(normalizedToPdfPoint(nx, ny, W, H, 180)).toEqual({
      x: (1 - nx) * W,
      y: ny * H,
    });
    expect(normalizedToPdfPoint(nx, ny, W, H, 270)).toEqual({
      x: (1 - ny) * W,
      y: (1 - nx) * H,
    });
  });

  it('maps capture boxes into valid positive PDF rects across rotations', () => {
    const box = { x: 0.2, y: 0.3, w: 0.15, h: 0.08 };
    for (const rot of [0, 90, 180, 270]) {
      const pdfRect = normalizedRectToPdfRect(box, W, H, rot);
      expect(pdfRect.width).toBeGreaterThan(0);
      expect(pdfRect.height).toBeGreaterThan(0);
      if (rot === 0 || rot === 180) {
        expect(pdfRect.width).toBeCloseTo(box.w * W, 5);
        expect(pdfRect.height).toBeCloseTo(box.h * H, 5);
      } else {
        expect(pdfRect.width).toBeCloseTo(box.h * W, 5);
        expect(pdfRect.height).toBeCloseTo(box.w * H, 5);
      }
    }
  });

  it('connects leader line from balloon outer edge to nearest box perimeter point', () => {
    const box = { minX: 100, minY: 200, maxX: 200, maxY: 240 };
    const center = { x: 260, y: 220 };
    const radius = 14;

    const seg = computeLeaderSegment(center, radius, box);
    expect(seg).not.toBeNull();
    if (!seg) return;

    // Starts exactly on balloon circumference
    const distFromCenter = Math.hypot(seg.x1 - center.x, seg.y1 - center.y);
    expect(distFromCenter).toBeCloseTo(radius, 5);

    // Ends cleanly on the right edge of the box (never crosses into box interior)
    expect(seg.x2).toBeCloseTo(200, 5);
    expect(seg.y2).toBeCloseTo(220, 5);
  });

  it('returns null leader when balloon overlaps box perimeter', () => {
    const box = { minX: 100, minY: 200, maxX: 200, maxY: 240 };
    const center = { x: 205, y: 220 };
    expect(computeLeaderSegment(center, 14, box)).toBeNull();
  });

  it('computes symmetric arrowhead wings pointing at leader endpoint', () => {
    const seg = { x1: 100, y1: 50, x2: 140, y2: 50 };
    const [w1, w2] = computeArrowheadWings(seg, 8, 3);
    expect(w1.x).toBeCloseTo(132, 5);
    expect(w2.x).toBeCloseTo(132, 5);
    expect(w1.y).toBeCloseTo(53, 5);
    expect(w2.y).toBeCloseTo(47, 5);
  });

  it('generates valid polygon vertices for hexagon, square, and flag shapes', () => {
    expect(getBalloonShapeVertices('hexagon', 12)).toHaveLength(6);
    expect(getBalloonShapeVertices('square', 12)).toHaveLength(4);
    const flagPts = getBalloonShapeVertices('flag', 12);
    expect(flagPts).toHaveLength(5);
    // Flag nose extends furthest to the right (+x)
    expect(Math.max(...flagPts.map((p) => p.x))).toBeCloseTo(12 * 1.15, 5);
  });

  it('aligns selected balloons along left, right, top, and bottom edges', () => {
    const items = [
      makeDummyBalloon('1', 0.2, 0.3),
      makeDummyBalloon('2', 0.5, 0.1),
      makeDummyBalloon('3', 0.8, 0.7),
    ];
    const sel = new Set(['1', '2', '3']);

    const left = computeAlignedPositions(items, sel, 'left');
    expect(left.get('3')).toEqual({ x: 0.2, y: 0.7 });

    const right = computeAlignedPositions(items, sel, 'right');
    expect(right.get('1')).toEqual({ x: 0.8, y: 0.3 });

    const top = computeAlignedPositions(items, sel, 'top');
    expect(top.get('3')).toEqual({ x: 0.8, y: 0.1 });

    const bottom = computeAlignedPositions(items, sel, 'bottom');
    expect(bottom.get('2')).toEqual({ x: 0.5, y: 0.7 });
  });

  it('evenly distributes 5 selected balloons horizontally and vertically', () => {
    const items = [
      makeDummyBalloon('a', 0.1, 0.2),
      makeDummyBalloon('b', 0.15, 0.35),
      makeDummyBalloon('c', 0.42, 0.5),
      makeDummyBalloon('d', 0.77, 0.65),
      makeDummyBalloon('e', 0.9, 0.8),
    ];
    const sel = new Set(['a', 'b', 'c', 'd', 'e']);

    const horiz = computeDistributedPositions(items, sel, 'horizontal');
    expect(horiz.get('a')?.x).toBeCloseTo(0.1, 6);
    expect(horiz.get('b')?.x).toBeCloseTo(0.3, 6);
    expect(horiz.get('c')?.x).toBeCloseTo(0.5, 6);
    expect(horiz.get('d')?.x).toBeCloseTo(0.7, 6);
    expect(horiz.get('e')?.x).toBeCloseTo(0.9, 6);

    const vert = computeDistributedPositions(items, sel, 'vertical');
    expect(vert.get('a')?.y).toBeCloseTo(0.2, 6);
    expect(vert.get('b')?.y).toBeCloseTo(0.35, 6);
    expect(vert.get('c')?.y).toBeCloseTo(0.5, 6);
    expect(vert.get('d')?.y).toBeCloseTo(0.65, 6);
    expect(vert.get('e')?.y).toBeCloseTo(0.8, 6);
  });

  it('computes ASME drawing border zones accurately', () => {
    // Top-left is Row D, Col 8
    expect(computeDrawingZone(0.05, 0.05, 1, DEFAULT_ZONE_GRID)).toBe('Sht 1, Zone D8');
    // Bottom-right is Row A, Col 1
    expect(computeDrawingZone(0.95, 0.95, 2, DEFAULT_ZONE_GRID)).toBe('Sht 2, Zone A1');
  });

  it('keeps suggested balloon placement inside sheet bounds near corners', () => {
    const topRight = suggestBalloonPositionForBox({ x: 0.92, y: 0.01, w: 0.06, h: 0.03 });
    expect(topRight.x).toBeGreaterThanOrEqual(0);
    expect(topRight.x).toBeLessThanOrEqual(1);
    expect(topRight.y).toBeGreaterThanOrEqual(0);
    expect(topRight.y).toBeLessThanOrEqual(1);
  });

  it('computes upright rotated text origins for all 4 PDF rotations', () => {
    expect(computeRotatedTextPlacement(100, 200, 20, 10, 0)).toEqual({
      x: 90,
      y: 195,
      rotateDeg: 0,
    });
    expect(computeRotatedTextPlacement(100, 200, 20, 10, 90)).toEqual({
      x: 105,
      y: 190,
      rotateDeg: 90,
    });
    expect(computeRotatedTextPlacement(100, 200, 20, 10, 180)).toEqual({
      x: 110,
      y: 205,
      rotateDeg: 180,
    });
    expect(computeRotatedTextPlacement(100, 200, 20, 10, 270)).toEqual({
      x: 95,
      y: 210,
      rotateDeg: 270,
    });
  });
});
