import { describe, expect, it } from 'vitest';
import {
  lookupIso2768Angular,
  lookupIso2768BrokenEdge,
  lookupIso2768Geometric,
  lookupIso2768Linear,
} from '../iso2768';

describe('ISO 2768-1 & ISO 2768-2 tolerance lookup tables', () => {
  it('returns exact ISO 2768-1 linear permissible deviations across all 8 size brackets', () => {
    // 0.5 to 3 mm (inclusive)
    expect(lookupIso2768Linear(0.5, 'f')).toBe(0.05);
    expect(lookupIso2768Linear(3, 'm')).toBe(0.1);
    expect(lookupIso2768Linear(2.5, 'c')).toBe(0.2);
    expect(lookupIso2768Linear(2.5, 'v')).toBeNull();

    // >3 to 6 mm
    expect(lookupIso2768Linear(3.001, 'f')).toBe(0.05);
    expect(lookupIso2768Linear(6, 'm')).toBe(0.1);
    expect(lookupIso2768Linear(5, 'c')).toBe(0.3);
    expect(lookupIso2768Linear(5, 'v')).toBe(0.5);

    // >6 to 30 mm
    expect(lookupIso2768Linear(6.1, 'f')).toBe(0.1);
    expect(lookupIso2768Linear(25, 'm')).toBe(0.2);
    expect(lookupIso2768Linear(30, 'c')).toBe(0.5);
    expect(lookupIso2768Linear(15, 'v')).toBe(1.0);

    // >30 to 120 mm
    expect(lookupIso2768Linear(50, 'f')).toBe(0.15);
    expect(lookupIso2768Linear(120, 'm')).toBe(0.3);
    expect(lookupIso2768Linear(100, 'c')).toBe(0.8);
    expect(lookupIso2768Linear(100, 'v')).toBe(1.5);

    // >120 to 400 mm
    expect(lookupIso2768Linear(250, 'f')).toBe(0.2);
    expect(lookupIso2768Linear(400, 'm')).toBe(0.5);
    expect(lookupIso2768Linear(300, 'c')).toBe(1.2);
    expect(lookupIso2768Linear(300, 'v')).toBe(2.5);

    // >400 to 1000 mm
    expect(lookupIso2768Linear(500, 'f')).toBe(0.3);
    expect(lookupIso2768Linear(1000, 'm')).toBe(0.8);
    expect(lookupIso2768Linear(750, 'c')).toBe(2.0);
    expect(lookupIso2768Linear(750, 'v')).toBe(4.0);

    // >1000 to 2000 mm
    expect(lookupIso2768Linear(1500, 'f')).toBe(0.5);
    expect(lookupIso2768Linear(2000, 'm')).toBe(1.2);
    expect(lookupIso2768Linear(1500, 'c')).toBe(3.0);
    expect(lookupIso2768Linear(1500, 'v')).toBe(6.0);

    // >2000 to 4000 mm
    expect(lookupIso2768Linear(3000, 'f')).toBeNull();
    expect(lookupIso2768Linear(4000, 'm')).toBe(2.0);
    expect(lookupIso2768Linear(3500, 'c')).toBe(4.0);
    expect(lookupIso2768Linear(3500, 'v')).toBe(8.0);
  });

  it('returns null for out-of-range linear dimensions (< 0.5 mm or > 4000 mm)', () => {
    expect(lookupIso2768Linear(0.49, 'm')).toBeNull();
    expect(lookupIso2768Linear(4000.1, 'm')).toBeNull();
    expect(lookupIso2768Linear(Number.NaN, 'm')).toBeNull();
  });

  it('looks up ISO 2768-1 broken edges (radii & chamfers) and angular tolerances accurately', () => {
    expect(lookupIso2768BrokenEdge(0.4, 'm')).toBeNull();
    expect(lookupIso2768BrokenEdge(2.0, 'f')).toBe(0.2);
    expect(lookupIso2768BrokenEdge(2.0, 'c')).toBe(0.4);
    expect(lookupIso2768BrokenEdge(5.0, 'm')).toBe(0.5);
    expect(lookupIso2768BrokenEdge(5.0, 'v')).toBe(1.0);
    expect(lookupIso2768BrokenEdge(12.0, 'm')).toBe(1.0);
    expect(lookupIso2768BrokenEdge(12.0, 'c')).toBe(2.0);

    // Angular tolerances (shorter side in mm)
    expect(lookupIso2768Angular('m', 8)).toBe(1.0);
    expect(lookupIso2768Angular('m', 25)).toBe(0.5);
    expect(lookupIso2768Angular('f', 80)).toBeCloseTo(1 / 3, 5);
    expect(lookupIso2768Angular('c', 200)).toBe(0.25);
    expect(lookupIso2768Angular('v', 500)).toBeCloseTo(1 / 3, 5);
  });

  it('looks up ISO 2768-2 geometric tolerances (H, K, L) across all 4 feature tables', () => {
    // Straightness & Flatness
    expect(lookupIso2768Geometric('flatness', 10, 'H')).toBe(0.02);
    expect(lookupIso2768Geometric('straightness', 25, 'K')).toBe(0.1);
    expect(lookupIso2768Geometric('flatness', 80, 'L')).toBe(0.4);
    expect(lookupIso2768Geometric('flatness', 250, 'H')).toBe(0.2);
    expect(lookupIso2768Geometric('flatness', 800, 'K')).toBe(0.6);
    expect(lookupIso2768Geometric('flatness', 2500, 'L')).toBe(1.6);
    expect(lookupIso2768Geometric('flatness', 3500, 'H')).toBeNull();

    // Perpendicularity
    expect(lookupIso2768Geometric('perpendicularity', 50, 'H')).toBe(0.2);
    expect(lookupIso2768Geometric('perpendicularity', 200, 'K')).toBe(0.6);
    expect(lookupIso2768Geometric('perpendicularity', 500, 'L')).toBe(1.5);
    expect(lookupIso2768Geometric('perpendicularity', 1500, 'H')).toBe(0.5);

    // Symmetry
    expect(lookupIso2768Geometric('symmetry', 50, 'H')).toBe(0.5);
    expect(lookupIso2768Geometric('symmetry', 250, 'K')).toBe(0.6);
    expect(lookupIso2768Geometric('symmetry', 600, 'L')).toBe(1.5);
    expect(lookupIso2768Geometric('symmetry', 2000, 'K')).toBe(1.0);

    // Circular Run-out (length independent)
    expect(lookupIso2768Geometric('runout', 0, 'H')).toBe(0.1);
    expect(lookupIso2768Geometric('runout', 500, 'K')).toBe(0.2);
    expect(lookupIso2768Geometric('runout', 1000, 'L')).toBe(0.5);
  });
});
