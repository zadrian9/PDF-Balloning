/**
 * ISO 286-1 & ISO 286-2 Hole and Shaft Limits & Fits Calculator (100% local, zero network).
 * Supports basic metric sizes > 0 mm up to 500 mm across standard IT5–IT12 tolerance grades
 * and engineering hole/shaft classes (H, G, F, E, D, C, JS, K, M, N, P, R, S and lowercase shafts).
 */

export interface Iso286FitResult {
  fitClass: string; // e.g. "H7", "g6", "JS7"
  kind: 'hole' | 'shaft';
  grade: number;
  upperDevMm: number; // ES (hole) or es (shaft) in mm
  lowerDevMm: number; // EI (hole) or ei (shaft) in mm
  upperDevUm: number;
  lowerDevUm: number;
  minMm: number;
  maxMm: number;
}

// 13 primary ISO 286 basic size steps (mm): (min, max]
const PRIMARY_MAX_MM: ReadonlyArray<number> = [
  3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500,
];

// 21 fine sub-steps for fundamental deviations that split above 30 mm (c, r, s)
const SUB_MAX_MM: ReadonlyArray<number> = [
  3, 6, 10, 18, 30, 40, 50, 65, 80, 100, 120, 140, 160, 180, 200, 225, 250, 280, 315, 355, 400, 450, 500,
];

// ISO 286-1 Table 1 — Standard Tolerance Grades IT4..IT12 (µm) across the 13 primary steps
const IT_TABLE_UM: Record<number, ReadonlyArray<number>> = {
  4: [3, 4, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20],
  5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27],
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
  12: [100, 120, 150, 180, 210, 250, 300, 350, 400, 460, 520, 570, 630],
};

// Shaft clearance fundamental upper deviations es (µm, <= 0) across 13 primary steps
const SHAFT_CLEARANCE_ES_PRIMARY: Record<string, ReadonlyArray<number>> = {
  h: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  g: [-2, -4, -5, -6, -7, -9, -10, -12, -14, -15, -17, -18, -20],
  f: [-6, -10, -13, -16, -20, -25, -30, -36, -43, -50, -56, -62, -68],
  e: [-14, -20, -25, -32, -40, -50, -60, -72, -85, -100, -110, -125, -135],
  d: [-20, -30, -40, -50, -65, -80, -100, -120, -145, -170, -190, -210, -230],
};

// Shaft clearance 'c' es (µm, <= 0) across 23 fine sub-steps
const SHAFT_C_ES_SUB: ReadonlyArray<number> = [
  -60, -70, -80, -95, -110, -120, -130, -140, -150, -170, -180, -200, -210, -230, -240, -260, -280, -300, -330, -360, -400, -440, -480,
];

// Shaft transition/interference fundamental lower deviations ei (µm, >= 0) across 13 primary steps
const SHAFT_INTERFERENCE_EI_PRIMARY: Record<string, ReadonlyArray<number>> = {
  k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5],
  m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23],
  n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40],
  p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68],
};

// Shaft interference 'r' and 's' ei (µm, >= 0) across 23 fine sub-steps
const SHAFT_R_EI_SUB: ReadonlyArray<number> = [
  10, 15, 19, 23, 28, 34, 34, 41, 43, 51, 54, 63, 65, 68, 77, 80, 84, 94, 98, 108, 114, 126, 132,
];

const SHAFT_S_EI_SUB: ReadonlyArray<number> = [
  14, 19, 23, 28, 35, 43, 43, 53, 59, 71, 79, 92, 100, 108, 122, 130, 140, 158, 170, 190, 208, 232, 252,
];

const SUPPORTED_LETTERS = new Set([
  'c', 'd', 'e', 'f', 'g', 'h', 'js', 'k', 'm', 'n', 'p', 'r', 's',
]);

function findStepIndex(nominalMm: number, table: ReadonlyArray<number>): number {
  for (let i = 0; i < table.length; i++) {
    if (nominalMm <= table[i]) return i;
  }
  return -1;
}

/**
 * Resolves an ISO 286 hole or shaft tolerance class (e.g. "H7", "g6", "JS7", "f7", "p6")
 * for a given nominal metric dimension in mm (0 < nominalMm <= 500).
 * Returns null if the class, grade, or nominal range is unsupported.
 */
export function lookupIso286Fit(nominalMm: number, rawClass: string): Iso286FitResult | null {
  if (!Number.isFinite(nominalMm) || nominalMm <= 0 || nominalMm > 500) return null;

  const trimmed = rawClass.trim();
  const match = trimmed.match(/^(JS|js|[A-Za-z])(\d{1,2})$/);
  if (!match) return null;

  const letterRaw = match[1];
  const grade = parseInt(match[2], 10);
  if (grade < 5 || grade > 12) return null;

  const isHole = letterRaw === letterRaw.toUpperCase();
  const isShaft = letterRaw === letterRaw.toLowerCase();
  if (!isHole && !isShaft) return null;

  const key = letterRaw.toLowerCase();
  if (!SUPPORTED_LETTERS.has(key)) return null;

  const pIdx = findStepIndex(nominalMm, PRIMARY_MAX_MM);
  const sIdx = findStepIndex(nominalMm, SUB_MAX_MM);
  if (pIdx < 0 || sIdx < 0) return null;

  const itUm = IT_TABLE_UM[grade]?.[pIdx];
  if (itUm === undefined) return null;

  let upperUm: number;
  let lowerUm: number;

  if (key === 'js') {
    upperUm = itUm / 2;
    lowerUm = -itUm / 2;
  } else if (isShaft) {
    if (key in SHAFT_CLEARANCE_ES_PRIMARY || key === 'c') {
      const es = key === 'c' ? SHAFT_C_ES_SUB[sIdx] : SHAFT_CLEARANCE_ES_PRIMARY[key][pIdx];
      upperUm = es;
      lowerUm = es - itUm;
    } else {
      let ei: number;
      if (key === 'k' && grade >= 8) {
        ei = 0;
      } else if (key === 'r') {
        ei = SHAFT_R_EI_SUB[sIdx];
      } else if (key === 's') {
        ei = SHAFT_S_EI_SUB[sIdx];
      } else {
        ei = SHAFT_INTERFERENCE_EI_PRIMARY[key][pIdx];
      }
      lowerUm = ei;
      upperUm = ei + itUm;
    }
  } else {
    // Hole (uppercase)
    if (key in SHAFT_CLEARANCE_ES_PRIMARY || key === 'c') {
      const shaftEs = key === 'c' ? SHAFT_C_ES_SUB[sIdx] : SHAFT_CLEARANCE_ES_PRIMARY[key][pIdx];
      lowerUm = -shaftEs; // EI = -es
      upperUm = lowerUm + itUm;
    } else {
      // Transition & interference holes (K, M, N, P, R, S)
      const prevItUm = IT_TABLE_UM[grade - 1]?.[pIdx] ?? 0;
      const deltaUm = itUm - prevItUm;

      let shaftEi: number;
      if (key === 'r') {
        shaftEi = SHAFT_R_EI_SUB[sIdx];
      } else if (key === 's') {
        shaftEi = SHAFT_S_EI_SUB[sIdx];
      } else {
        shaftEi = SHAFT_INTERFERENCE_EI_PRIMARY[key][pIdx];
      }

      if (key === 'k') {
        upperUm = grade <= 8 ? -shaftEi + deltaUm : 0;
      } else if (key === 'm') {
        upperUm = grade <= 8 ? -shaftEi + deltaUm : -shaftEi;
      } else if (key === 'n') {
        if (nominalMm <= 3 && grade <= 8) {
          upperUm = -shaftEi;
        } else {
          upperUm = grade <= 8 ? -shaftEi + deltaUm : 0;
        }
      } else {
        // P, R, S: apply delta for IT3..IT7 per ISO 286-1
        upperUm = grade <= 7 ? -shaftEi + deltaUm : -shaftEi;
      }
      lowerUm = upperUm - itUm;
    }
  }

  const upperDevMm = +(upperUm / 1000).toFixed(4);
  const lowerDevMm = +(lowerUm / 1000).toFixed(4);
  const minMm = +(nominalMm + lowerDevMm).toFixed(4);
  const maxMm = +(nominalMm + upperDevMm).toFixed(4);

  return {
    fitClass: `${letterRaw}${grade}`,
    kind: isHole ? 'hole' : 'shaft',
    grade,
    upperDevMm,
    lowerDevMm,
    upperDevUm: upperUm,
    lowerDevUm: lowerUm,
    minMm,
    maxMm,
  };
}

/**
 * Formats an ISO 286 signed deviation in mm cleanly (e.g., +0.021, 0.000, -0.007, +0.0105).
 */
export function formatIso286Deviation(devMm: number): string {
  const dec = Math.abs(Math.round(devMm * 10000) % 10) !== 0 ? 4 : 3;
  const fixed = Math.abs(devMm).toFixed(dec);
  if (devMm > 0) return `+${fixed}`;
  if (devMm < 0) return `-${fixed}`;
  return fixed;
}
