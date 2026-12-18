import type { Iso2768GeoClass, Iso2768LinearClass } from '../types';

/**
 * ISO 2768-1 (General Tolerances for Linear and Angular Dimensions)
 * and ISO 2768-2 (General Geometrical Tolerances — H, K, L).
 *
 * All lookup inputs and returned linear/geometrical values are in millimeters (mm),
 * and angular values are in degrees (°).
 */

interface LinearBracket {
  min: number; // inclusive for first bracket (0.5), exclusive for subsequent brackets
  max: number; // inclusive
  f: number | null;
  m: number;
  c: number;
  v: number | null;
}

// ISO 2768-1 Table 1 — Permissible deviations for linear dimensions (mm)
const ISO_2768_1_LINEAR: ReadonlyArray<LinearBracket> = [
  { min: 0.5, max: 3, f: 0.05, m: 0.1, c: 0.2, v: null },
  { min: 3, max: 6, f: 0.05, m: 0.1, c: 0.3, v: 0.5 },
  { min: 6, max: 30, f: 0.1, m: 0.2, c: 0.5, v: 1.0 },
  { min: 30, max: 120, f: 0.15, m: 0.3, c: 0.8, v: 1.5 },
  { min: 120, max: 400, f: 0.2, m: 0.5, c: 1.2, v: 2.5 },
  { min: 400, max: 1000, f: 0.3, m: 0.8, c: 2.0, v: 4.0 },
  { min: 1000, max: 2000, f: 0.5, m: 1.2, c: 3.0, v: 6.0 },
  { min: 2000, max: 4000, f: null, m: 2.0, c: 4.0, v: 8.0 },
];

// ISO 2768-1 Table 2 — Broken edges (external radii and chamfer heights, mm)
const ISO_2768_1_BROKEN_EDGE: ReadonlyArray<LinearBracket> = [
  { min: 0.5, max: 3, f: 0.2, m: 0.2, c: 0.4, v: 0.4 },
  { min: 3, max: 6, f: 0.5, m: 0.5, c: 1.0, v: 1.0 },
  { min: 6, max: Infinity, f: 1.0, m: 1.0, c: 2.0, v: 2.0 },
];

interface AngleBracket {
  min: number;
  max: number;
  fm: number; // degrees for f and m
  c: number; // degrees for c
  v: number; // degrees for v
}

// ISO 2768-1 Table 3 — Angular dimensions (in decimal degrees, keyed by length of shorter side in mm)
const ISO_2768_1_ANGULAR: ReadonlyArray<AngleBracket> = [
  { min: 0, max: 10, fm: 1.0, c: 1.5, v: 3.0 },
  { min: 10, max: 50, fm: 0.5, c: 1.0, v: 2.0 },
  { min: 50, max: 120, fm: 1 / 3, c: 0.5, v: 1.0 }, // 0°20'
  { min: 120, max: 400, fm: 1 / 6, c: 0.25, v: 0.5 }, // 0°10'
  { min: 400, max: Infinity, fm: 1 / 12, c: 1 / 6, v: 1 / 3 }, // 0°5', 0°10', 0°20'
];

interface GeoBracket {
  min: number;
  max: number;
  H: number;
  K: number;
  L: number;
}

// ISO 2768-2 Table 1 — Straightness and Flatness (mm)
const ISO_2768_2_FLATNESS: ReadonlyArray<GeoBracket> = [
  { min: 0, max: 10, H: 0.02, K: 0.05, L: 0.1 },
  { min: 10, max: 30, H: 0.05, K: 0.1, L: 0.2 },
  { min: 30, max: 100, H: 0.1, K: 0.2, L: 0.4 },
  { min: 100, max: 300, H: 0.2, K: 0.4, L: 0.8 },
  { min: 300, max: 1000, H: 0.3, K: 0.6, L: 1.2 },
  { min: 1000, max: 3000, H: 0.4, K: 0.8, L: 1.6 },
];

// ISO 2768-2 Table 2 — Perpendicularity (mm)
const ISO_2768_2_PERPENDICULARITY: ReadonlyArray<GeoBracket> = [
  { min: 0, max: 100, H: 0.2, K: 0.4, L: 0.6 },
  { min: 100, max: 300, H: 0.3, K: 0.6, L: 1.0 },
  { min: 300, max: 1000, H: 0.4, K: 0.8, L: 1.5 },
  { min: 1000, max: 3000, H: 0.5, K: 1.0, L: 2.0 },
];

// ISO 2768-2 Table 3 — Symmetry (mm)
const ISO_2768_2_SYMMETRY: ReadonlyArray<GeoBracket> = [
  { min: 0, max: 100, H: 0.5, K: 0.6, L: 0.6 },
  { min: 100, max: 300, H: 0.5, K: 0.6, L: 1.0 },
  { min: 300, max: 1000, H: 0.5, K: 0.8, L: 1.5 },
  { min: 1000, max: 3000, H: 0.5, K: 1.0, L: 2.0 },
];

// ISO 2768-2 Table 4 — Circular Run-out (mm, independent of length)
const ISO_2768_2_RUNOUT: Record<Iso2768GeoClass, number> = {
  H: 0.1,
  K: 0.2,
  L: 0.5,
};

export type Iso2768GeoFeature = 'flatness' | 'straightness' | 'perpendicularity' | 'symmetry' | 'runout';

/**
 * Looks up ISO 2768-1 linear permissible deviation (±mm) for a given nominal size in mm.
 * Returns null if out of table range (e.g., < 0.5 mm, > 4000 mm, or undefined cell like v for 0.5–3 mm).
 */
export function lookupIso2768Linear(
  nominalMm: number,
  tolClass: Iso2768LinearClass
): number | null {
  const val = Math.abs(nominalMm);
  if (!Number.isFinite(val) || val < 0.5 || val > 4000) return null;

  for (let i = 0; i < ISO_2768_1_LINEAR.length; i++) {
    const b = ISO_2768_1_LINEAR[i];
    const inBracket = i === 0 ? val >= b.min && val <= b.max : val > b.min && val <= b.max;
    if (inBracket) {
      return b[tolClass];
    }
  }
  return null;
}

/**
 * Looks up ISO 2768-1 permissible deviation (±mm) for external radii / chamfer heights.
 */
export function lookupIso2768BrokenEdge(
  nominalMm: number,
  tolClass: Iso2768LinearClass
): number | null {
  const val = Math.abs(nominalMm);
  if (!Number.isFinite(val) || val < 0.5) return null;

  for (let i = 0; i < ISO_2768_1_BROKEN_EDGE.length; i++) {
    const b = ISO_2768_1_BROKEN_EDGE[i];
    const inBracket = i === 0 ? val >= b.min && val <= b.max : val > b.min && val <= b.max;
    if (inBracket) {
      return b[tolClass];
    }
  }
  return null;
}

/**
 * Looks up ISO 2768-1 angular tolerance (±degrees) based on shorter leg length in mm.
 * Defaults to 25 mm leg length if unknown (the 10–50 mm bracket).
 */
export function lookupIso2768Angular(
  tolClass: Iso2768LinearClass,
  shorterSideMm = 25
): number {
  const val = Math.max(0, Math.abs(shorterSideMm));
  const bracket =
    ISO_2768_1_ANGULAR.find((b, i) =>
      i === 0 ? val >= b.min && val <= b.max : val > b.min && val <= b.max
    ) ?? ISO_2768_1_ANGULAR[1];

  if (tolClass === 'f' || tolClass === 'm') return bracket.fm;
  return bracket[tolClass];
}

/**
 * Looks up ISO 2768-2 general geometrical tolerance (mm) for class H, K, or L.
 */
export function lookupIso2768Geometric(
  feature: Iso2768GeoFeature,
  nominalLengthMm: number,
  geoClass: Iso2768GeoClass
): number | null {
  if (feature === 'runout') {
    return ISO_2768_2_RUNOUT[geoClass];
  }
  const val = Math.abs(nominalLengthMm);
  if (!Number.isFinite(val) || val <= 0 || val > 3000) return null;

  const table =
    feature === 'perpendicularity'
      ? ISO_2768_2_PERPENDICULARITY
      : feature === 'symmetry'
        ? ISO_2768_2_SYMMETRY
        : ISO_2768_2_FLATNESS;

  for (let i = 0; i < table.length; i++) {
    const b = table[i];
    const inBracket = i === 0 ? val > b.min && val <= b.max : val > b.min && val <= b.max;
    if (inBracket) {
      return b[geoClass];
    }
  }
  return null;
}
