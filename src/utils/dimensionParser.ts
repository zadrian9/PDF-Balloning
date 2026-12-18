import {
  INCH_DECIMAL_DEFAULTS,
  MM_DECIMAL_DEFAULTS,
  type DrawingUnit,
  type FeatureType,
  type ToleranceDefaults,
} from '../types';

export interface ParsedDimension {
  requirement: string;
  qty: string;
  featureType: FeatureType;
  nominal: string;
  tolPlus: string;
  tolMinus: string;
  min: string;
  max: string;
  units: DrawingUnit;
}

export interface UnitDetectionResult {
  units: 'in' | 'mm';
  confidence: 'explicit' | 'heuristic' | 'default';
  reason: string;
}

/**
 * Formats a numeric value cleanly to a fixed number of decimal places without
 * IEEE-754 floating point artifacts (e.g. 1.2520000000000002 -> "1.252").
 */
export function formatDimensionNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '';
  const safeDecimals = Math.max(0, Math.min(6, Math.round(decimals)));
  const factor = Math.pow(10, safeDecimals);
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  const fixed = rounded.toFixed(safeDecimals);
  return fixed === '-0' || /^-0\.0+$/.test(fixed) ? fixed.slice(1) : fixed;
}

/**
 * Counts digits after the decimal point in a numeric token string.
 */
export function countDecimalPlaces(token: string): number {
  const cleaned = token.trim().replace(/^[+-]/, '');
  const idx = cleaned.indexOf('.');
  if (idx === -1) return 0;
  return cleaned.slice(idx + 1).replace(/[^0-9]/g, '').length;
}

/**
 * Scans extracted PDF page text to infer whether the engineering print uses
 * inches or millimeters (following the drawing's native title-block units).
 */
export function detectPrintUnitsFromText(fullText: string): UnitDetectionResult {
  const text = fullText.replace(/\s+/g, ' ').trim();
  if (!text) {
    return {
      units: 'in',
      confidence: 'default',
      reason: 'No vector text found — defaulted to Inch (override in Tolerances)',
    };
  }

  // 1. Explicit title-block unit statements (highest priority)
  const explicitMm =
    /\b(DIMENSIONS?\s+(ARE\s+)?IN\s+MILLIMET(ER|RE)S?|ALL\s+DIMENSIONS?\s+(ARE\s+)?IN\s+MM|UNITS?\s*[:=-]\s*(MM|MILLIMET(ER|RE)S?)|MILLIMET(ER|RE)S?\s+UNLESS|ISO\s*2768|DIN\s*ISO\s*2768|METRIC\s+DRAWING)\b/i;
  const explicitIn =
    /\b(DIMENSIONS?\s+(ARE\s+)?IN\s+INCHES?|ALL\s+DIMENSIONS?\s+(ARE\s+)?IN\s+IN\.?|UNITS?\s*[:=-]\s*(IN|INCH|INCHES)|INCHES?\s+UNLESS|ASME\s*Y14\.5\s*[-–]?\s*\d{4}?\s*INCHES?)\b/i;

  const hasExplicitMm = explicitMm.test(text);
  const hasExplicitIn = explicitIn.test(text);

  if (hasExplicitMm && !hasExplicitIn) {
    return {
      units: 'mm',
      confidence: 'explicit',
      reason: 'Detected Metric (mm) from title block note',
    };
  }
  if (hasExplicitIn && !hasExplicitMm) {
    return {
      units: 'in',
      confidence: 'explicit',
      reason: 'Detected Inch (in) from title block note',
    };
  }

  // 2. Heuristic scoring from callouts, threads, and decimal conventions
  let mmScore = 0;
  let inScore = 0;

  if (/\bmm\b/i.test(text)) mmScore += 2;
  if (/\binch(es)?\b/i.test(text)) inScore += 2;

  // Metric ISO threads (M3, M6x1, M8-6H) vs Unified inch threads (1/4-20 UNC, 10-32 UNF)
  const metricThreads = text.match(/\bM\d{1,2}(\.\d)?\s*[xX×-]\s*\d(\.\d+)?\b|\bM\d{1,2}\s*-?\s*6[Hg]\b/g);
  const inchThreads = text.match(/\b(\d+\/\d+|#?\d{1,2})-\d{2}\s*(UNC|UNF|UNEF|NPT)\b/gi);
  if (metricThreads) mmScore += metricThreads.length * 2;
  if (inchThreads) inScore += inchThreads.length * 2;

  // ASME inch omits leading zero (.250, .005); ISO metric keeps leading zero (0.50, 0.05)
  const inchNoLeadingZero = text.match(/(?:^|[\s±ØR(])\.[0-9]{2,4}\b/g);
  const metricLeadingZero = text.match(/(?:^|[\s±ØR(])0\.[0-9]{1,3}\b/g);
  if (inchNoLeadingZero) inScore += Math.min(6, inchNoLeadingZero.length);
  if (metricLeadingZero) mmScore += Math.min(6, metricLeadingZero.length);

  if (mmScore > inScore && mmScore >= 2) {
    return {
      units: 'mm',
      confidence: 'heuristic',
      reason: 'Inferred Metric (mm) from drawing callouts',
    };
  }
  if (inScore > mmScore && inScore >= 2) {
    return {
      units: 'in',
      confidence: 'heuristic',
      reason: 'Inferred Inch (in) from drawing callouts',
    };
  }

  return {
    units: 'in',
    confidence: 'default',
    reason: 'No explicit unit note found — defaulted to Inch',
  };
}

/**
 * Returns a fresh decimal tolerance table matching the given unit system.
 */
export function getDefaultDecimalTableForUnits(units: 'in' | 'mm') {
  return units === 'mm' ? { ...MM_DECIMAL_DEFAULTS } : { ...INCH_DECIMAL_DEFAULTS };
}

/**
 * Normalizes raw PDF text or OCR strings into clean engineering notation.
 */
export function normalizeCalloutText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[∅⌀]/g, 'Ø')
    .replace(/\+\s*\/\s*-/g, '±')
    .replace(/[−–—]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

function lookupDecimalTolerance(
  decimals: number,
  defaults: ToleranceDefaults
): { tol: number; tolDecimals: number } {
  const table = defaults.decimal;
  if (decimals >= 4) return { tol: table.x4, tolDecimals: Math.max(4, countDecimalPlaces(String(table.x4))) };
  if (decimals === 3) return { tol: table.x3, tolDecimals: Math.max(3, countDecimalPlaces(String(table.x3))) };
  if (decimals === 2) return { tol: table.x2, tolDecimals: Math.max(2, countDecimalPlaces(String(table.x2))) };
  return { tol: table.x1, tolDecimals: Math.max(1, countDecimalPlaces(String(table.x1))) };
}

/**
 * Recalculates Min and Max whenever Nominal, +Tol, or -Tol is edited in the table.
 *
 * Sign conventions handled intuitively:
 * - tolPlus: "+0.002" or "0.002" => +0.002; "-0.001" => -0.001 (unilateral below nominal)
 * - tolMinus: "-0.001" or "0.001" => -0.001; "+0.001" => +0.001 (unilateral above nominal)
 */
export function recalculateMinMax(
  nominalStr: string,
  tolPlusStr: string,
  tolMinusStr: string
): { min: string; max: string } {
  const nomClean = nominalStr.trim().replace(/[°]/g, '');
  if (!nomClean || Number.isNaN(Number(nomClean))) {
    return { min: '', max: '' };
  }
  const nom = Number(nomClean);
  const nomDec = countDecimalPlaces(nomClean);

  const plusClean = tolPlusStr.trim().replace(/[°±]/g, '');
  const minusClean = tolMinusStr.trim().replace(/[°±]/g, '');

  const hasPlus = plusClean !== '' && !Number.isNaN(Number(plusClean));
  const hasMinus = minusClean !== '' && !Number.isNaN(Number(minusClean));

  if (!hasPlus && !hasMinus) {
    return { min: '', max: '' };
  }

  const plusVal = hasPlus ? Number(plusClean) : 0;
  let minusSigned = 0;
  if (hasMinus) {
    if (minusClean.startsWith('+')) {
      minusSigned = Math.abs(Number(minusClean));
    } else if (minusClean.startsWith('-')) {
      minusSigned = -Math.abs(Number(minusClean));
    } else {
      // Unsigned positive entry in "-Tol" column represents downward deviation
      minusSigned = -Math.abs(Number(minusClean));
    }
  }

  const plusDec = hasPlus ? countDecimalPlaces(plusClean) : 0;
  const minusDec = hasMinus ? countDecimalPlaces(minusClean) : 0;
  const decimals = Math.max(nomDec, plusDec, minusDec);

  const boundA = nom + plusVal;
  const boundB = nom + minusSigned;

  return {
    min: formatDimensionNumber(Math.min(boundA, boundB), decimals),
    max: formatDimensionNumber(Math.max(boundA, boundB), decimals),
  };
}

/**
 * Parses an engineering callout string (from PDF vector text, OCR, or manual input)
 * into structured dimensional fields, tolerances, and Min/Max limits.
 */
export function parseDimensionCallout(
  rawText: string,
  defaults: ToleranceDefaults
): ParsedDimension {
  const normalized = normalizeCalloutText(rawText);
  const singleLine = normalized.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();

  const base: ParsedDimension = {
    requirement: singleLine,
    qty: '1',
    featureType: 'Note',
    nominal: '',
    tolPlus: '',
    tolMinus: '',
    min: '',
    max: '',
    units: defaults.units,
  };

  if (!singleLine) {
    return base;
  }

  // Detect explicit unit suffix override inside the callout itself
  let detectedCalloutUnit: DrawingUnit = defaults.units;
  if (/\bmm\b/i.test(singleLine)) {
    detectedCalloutUnit = 'mm';
  } else if (/\b(in\.?|inch|inches)\b/i.test(singleLine)) {
    detectedCalloutUnit = 'in';
  }

  // 1. Extract quantity prefix: "4X", "2 x", "6 PLACES", "(3X)"
  let working = singleLine;
  const qtyPrefixMatch = working.match(/^\(?(\d+)\s*[xX×](?:\s+|$)/);
  if (qtyPrefixMatch) {
    base.qty = qtyPrefixMatch[1];
    working = working.slice(qtyPrefixMatch[0].length).replace(/^\)\s*/, '').trim();
  } else {
    const placesMatch = working.match(/\b(\d+)\s*(?:PLACES|PLCS|PLC|TYP)\b/i);
    if (placesMatch) {
      base.qty = placesMatch[1];
    }
  }

  // 2. Check non-linear special feature classifications first
  const gdtRegex = /[⌖⊥∥⌭⏥○⌓↗⌰⌸⌹]/;
  if (gdtRegex.test(singleLine)) {
    base.featureType = 'GD&T';
    base.units = detectedCalloutUnit;
    // Extract primary tolerance value inside feature control frame if present
    const gdtTolMatch = singleLine.match(/[⌖⊥∥⌭⏥○⌓↗⌰⌸⌹]\s*[ØR]?\s*(\d*\.?\d+)/);
    if (gdtTolMatch) {
      base.tolPlus = gdtTolMatch[1];
      base.max = gdtTolMatch[1];
      base.min = '0';
    }
    return base;
  }

  const surfaceRegex = /\b(Ra|Rz|RMS)\s*\d*\.?\d+|\d+\s*(μin|uin|μm|um)\b/i;
  if (surfaceRegex.test(singleLine)) {
    base.featureType = 'Surface';
    base.units = /μm|um/i.test(singleLine) ? 'mm' : detectedCalloutUnit;
    return base;
  }

  const threadRegex =
    /\b(M\d+(?:\.\d+)?\s*(?:[xX×]\s*\d+(?:\.\d+)?)?(?:\s*-?\s*\d[GHgh])?|(?:\d+\/\d+|#?\d{1,2})-\d{2}\s*(?:UNC|UNF|UNEF|UNJC|UNJF|NPT|NPTF))\b/i;
  if (threadRegex.test(working)) {
    base.featureType = 'Thread';
    base.units = /\bM\d+/i.test(working) ? 'mm' : 'in';
    return base;
  }

  // 3. Identify Diameter / Radius / Angle prefix or markers
  let featureType: FeatureType = 'Linear';
  if (/(?:^|\s)(?:Ø|DIA\.?)\s*/i.test(working)) {
    featureType = 'Diameter';
    working = working.replace(/^(?:Ø|DIA\.?)\s*/i, '').trim();
  } else if (/^(?:S?R)\s*(?=\.?\d)/i.test(working)) {
    featureType = 'Radius';
    working = working.replace(/^S?R\s*/i, '').trim();
  }

  // 4. Angular dimension: "45° ± 0.5°", "45.0° +0.5°/-0.2°", "30°", "45 DEG ± 1 DEG"
  const angleAsymMatch = working.match(
    /^(\d+(?:\.\d+)?)\s*(?:°|DEG\.?)\s*([+-]\s*\d*\.?\d+)\s*(?:°|DEG\.?)?\s*\/?\s*([+-]\s*\d*\.?\d+)\s*(?:°|DEG\.?)?/i
  );
  if (angleAsymMatch) {
    const nomStr = angleAsymMatch[1];
    const pStr = angleAsymMatch[2].replace(/\s+/g, '');
    const mStr = angleAsymMatch[3].replace(/\s+/g, '');
    const { min, max } = recalculateMinMax(nomStr, pStr, mStr);
    return {
      ...base,
      featureType: 'Angle',
      nominal: nomStr,
      tolPlus: pStr,
      tolMinus: mStr,
      min,
      max,
      units: 'deg',
    };
  }

  const angleSymMatch = working.match(
    /^(\d+(?:\.\d+)?)\s*(?:°|DEG\.?)\s*±\s*(\d*\.?\d+)\s*(?:°|DEG\.?)?/i
  );
  if (angleSymMatch) {
    const nomStr = angleSymMatch[1];
    const tolStr = angleSymMatch[2];
    const { min, max } = recalculateMinMax(nomStr, `+${tolStr}`, `-${tolStr}`);
    return {
      ...base,
      featureType: 'Angle',
      nominal: nomStr,
      tolPlus: `+${tolStr}`,
      tolMinus: `-${tolStr}`,
      min,
      max,
      units: 'deg',
    };
  }

  const angleSingleMatch = working.match(/^(\d+(?:\.\d+)?)\s*(?:°|DEG\.?)(?:\s|$)/i);
  if (angleSingleMatch) {
    const nomStr = angleSingleMatch[1];
    const tolVal = defaults.angleDeg;
    const tolStr = String(tolVal);
    const { min, max } = recalculateMinMax(nomStr, `+${tolStr}`, `-${tolStr}`);
    return {
      ...base,
      featureType: 'Angle',
      nominal: nomStr,
      tolPlus: `+${tolStr}`,
      tolMinus: `-${tolStr}`,
      min,
      max,
      units: 'deg',
    };
  }

  const numPat = '(?:\\d+\\.\\d+|\\.\\d+|\\d+)';

  // 5. Asymmetric bilateral / unilateral: ".500 +.002/-.001" or "12.5 +0.05 -0.02"
  const asymRegex = new RegExp(
    `^(${numPat})\\s*([+-]\\s*${numPat})\\s*(?:\\/\\s*)?([+-]\\s*${numPat})(?:\\s|$|[^0-9.])`
  );
  const asymMatch = working.match(asymRegex);
  if (asymMatch) {
    const nomStr = asymMatch[1];
    const t1 = asymMatch[2].replace(/\s+/g, '');
    const t2 = asymMatch[3].replace(/\s+/g, '');
    const v1 = Number(t1);
    const v2 = Number(t2);
    const tolPlus = v1 >= v2 ? t1 : t2;
    const tolMinus = v1 >= v2 ? t2 : t1;
    const { min, max } = recalculateMinMax(nomStr, tolPlus, tolMinus);
    return {
      ...base,
      featureType,
      nominal: nomStr,
      tolPlus,
      tolMinus,
      min,
      max,
      units: detectedCalloutUnit,
    };
  }

  // 6. Symmetric bilateral: "1.250 ± .005" or "25.0 ±0.1"
  const symRegex = new RegExp(`^(${numPat})\\s*±\\s*(${numPat})(?:\\s|$|[^0-9.])`);
  const symMatch = working.match(symRegex);
  if (symMatch) {
    const nomStr = symMatch[1];
    const tolStr = symMatch[2];
    const { min, max } = recalculateMinMax(nomStr, `+${tolStr}`, `-${tolStr}`);
    return {
      ...base,
      featureType,
      nominal: nomStr,
      tolPlus: `+${tolStr}`,
      tolMinus: `-${tolStr}`,
      min,
      max,
      units: detectedCalloutUnit,
    };
  }

  // 7. Limit dimensions: ".248 - .252", "12.45 - 12.55", or stacked two-line limits ".252\n.248"
  const limitRegex = new RegExp(`^(${numPat})\\s*(?:-|to|\\/)\\s*(${numPat})(?:\\s|$|[^0-9.])`, 'i');
  const limitMatch = working.match(limitRegex);
  if (limitMatch) {
    const aStr = limitMatch[1];
    const bStr = limitMatch[2];
    const a = Number(aStr);
    const b = Number(bStr);
    if (!Number.isNaN(a) && !Number.isNaN(b) && a !== b) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const decimals = Math.max(countDecimalPlaces(aStr), countDecimalPlaces(bStr));
      const mid = (lo + hi) / 2;
      const halfSpan = (hi - lo) / 2;
      const trimmedHalf = formatDimensionNumber(halfSpan, decimals + 1).replace(/0+$/, '');
      const midDec = Math.min(6, Math.max(decimals, countDecimalPlaces(trimmedHalf)));
      return {
        ...base,
        featureType,
        nominal: formatDimensionNumber(mid, midDec),
        tolPlus: `+${formatDimensionNumber(halfSpan, midDec)}`,
        tolMinus: `-${formatDimensionNumber(halfSpan, midDec)}`,
        min: formatDimensionNumber(lo, decimals),
        max: formatDimensionNumber(hi, decimals),
        units: detectedCalloutUnit,
      };
    }
  }

  // Stacked limit dimensions across 2 lines (e.g. ".252\n.248" without signs)
  const rawLines = normalized
    .split('\n')
    .map((l) => l.replace(/^(?:\d+\s*[xX×]\s*)?(?:Ø|DIA\.?|S?R)\s*/i, '').trim())
    .filter(Boolean);
  if (rawLines.length === 2) {
    const singleNumRe = new RegExp(`^(${numPat})$`);
    const m1 = rawLines[0].match(singleNumRe);
    const m2 = rawLines[1].match(singleNumRe);
    if (m1 && m2) {
      const a = Number(m1[1]);
      const b = Number(m2[1]);
      if (!Number.isNaN(a) && !Number.isNaN(b) && a !== b) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const decimals = Math.max(countDecimalPlaces(m1[1]), countDecimalPlaces(m2[1]));
        const mid = (lo + hi) / 2;
        const halfSpan = (hi - lo) / 2;
        return {
          ...base,
          featureType,
          nominal: formatDimensionNumber(mid, decimals),
          tolPlus: `+${formatDimensionNumber(halfSpan, decimals)}`,
          tolMinus: `-${formatDimensionNumber(halfSpan, decimals)}`,
          min: formatDimensionNumber(lo, decimals),
          max: formatDimensionNumber(hi, decimals),
          units: detectedCalloutUnit,
        };
      }
    }
  }

  // 8. Reference / Basic dimension in parentheses or plain single nominal with decimal title-block lookup
  const isReference = /^\(.*\)$/.test(working) || /\bREF\b/i.test(working);
  const strippedWorking = working.replace(/^\(|\)$/g, '').trim();
  const singleNomRegex = new RegExp(`^(${numPat})(?:\\s*(?:in\\.?|mm|MAX|MIN|REF|TYP|THRU|DEEP|DP)?)?(?:\\s|$)`, 'i');
  const singleMatch = strippedWorking.match(singleNomRegex);

  if (singleMatch) {
    const nomStr = singleMatch[1];
    const decimals = countDecimalPlaces(nomStr);

    // If explicitly MAX/MIN or Reference, capture nominal without applying general ± tolerance
    if (isReference) {
      return {
        ...base,
        featureType,
        nominal: nomStr,
        units: detectedCalloutUnit,
      };
    }

    if (/\bMAX\b/i.test(strippedWorking)) {
      return {
        ...base,
        featureType,
        nominal: nomStr,
        min: '0',
        max: nomStr,
        units: detectedCalloutUnit,
      };
    }

    if (/\bMIN\b/i.test(strippedWorking)) {
      return {
        ...base,
        featureType,
        nominal: nomStr,
        min: nomStr,
        units: detectedCalloutUnit,
      };
    }

    // Apply title-block decimal default tolerance
    const { tol, tolDecimals } = lookupDecimalTolerance(decimals, defaults);
    const tolStr = formatDimensionNumber(tol, tolDecimals);
    const { min, max } = recalculateMinMax(nomStr, `+${tolStr}`, `-${tolStr}`);
    return {
      ...base,
      featureType,
      nominal: nomStr,
      tolPlus: `+${tolStr}`,
      tolMinus: `-${tolStr}`,
      min,
      max,
      units: detectedCalloutUnit,
    };
  }

  // Fallback: unparsed note or textual callout
  return {
    ...base,
    featureType: featureType === 'Linear' ? 'Note' : featureType,
    units: '',
  };
}
