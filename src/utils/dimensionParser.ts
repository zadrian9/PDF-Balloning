import {
  INCH_DECIMAL_DEFAULTS,
  MM_DECIMAL_DEFAULTS,
  type BalloonItem,
  type DrawingUnit,
  type FeatureType,
  type ToleranceDefaults,
} from '../types';
import {
  lookupIso2768Angular,
  lookupIso2768BrokenEdge,
  lookupIso2768Linear,
} from './iso2768';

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

export interface FeatureControlFrameInput {
  symbol: string;
  diameterZone: boolean;
  tolerance: string;
  materialModifier: '' | 'Ⓜ' | 'Ⓛ';
  datumA: string;
  datumB: string;
  datumC: string;
}

export const MM_PER_INCH = 25.4;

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

  let mmScore = 0;
  let inScore = 0;

  if (/\bmm\b/i.test(text)) mmScore += 2;
  if (/\binch(es)?\b/i.test(text)) inScore += 2;

  const metricThreads = text.match(/\bM\d{1,2}(\.\d)?\s*[xX×-]\s*\d(\.\d+)?\b|\bM\d{1,2}\s*-?\s*6[Hg]\b/g);
  const inchThreads = text.match(/\b(\d+\/\d+|#?\d{1,2})-\d{2}\s*(UNC|UNF|UNEF|NPT)\b/gi);
  if (metricThreads) mmScore += metricThreads.length * 2;
  if (inchThreads) inScore += inchThreads.length * 2;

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

export function getDefaultDecimalTableForUnits(units: 'in' | 'mm') {
  return units === 'mm' ? { ...MM_DECIMAL_DEFAULTS } : { ...INCH_DECIMAL_DEFAULTS };
}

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

function lookupGeneralTolerance(
  nominalVal: number,
  decimals: number,
  featureType: FeatureType,
  calloutUnit: DrawingUnit,
  defaults: ToleranceDefaults
): { tol: number; tolDecimals: number } | null {
  if (defaults.mode === 'iso-2768') {
    const isInch = calloutUnit === 'in';
    const nominalMm = isInch ? nominalVal * MM_PER_INCH : nominalVal;
    const tolMm =
      featureType === 'Radius'
        ? lookupIso2768BrokenEdge(nominalMm, defaults.isoLinearClass)
        : lookupIso2768Linear(nominalMm, defaults.isoLinearClass);

    if (tolMm !== null) {
      if (isInch) {
        const tolIn = tolMm / MM_PER_INCH;
        return { tol: tolIn, tolDecimals: Math.max(3, decimals) };
      }
      const tolDec = Math.max(decimals, countDecimalPlaces(String(tolMm)));
      return { tol: tolMm, tolDecimals: tolDec };
    }
    return null;
  }

  const table = defaults.decimal;
  if (decimals >= 4) {
    return { tol: table.x4, tolDecimals: Math.max(4, countDecimalPlaces(String(table.x4))) };
  }
  if (decimals === 3) {
    return { tol: table.x3, tolDecimals: Math.max(3, countDecimalPlaces(String(table.x3))) };
  }
  if (decimals === 2) {
    return { tol: table.x2, tolDecimals: Math.max(2, countDecimalPlaces(String(table.x2))) };
  }
  return { tol: table.x1, tolDecimals: Math.max(1, countDecimalPlaces(String(table.x1))) };
}

/**
 * Recalculates Min and Max whenever Nominal, +Tol, or -Tol is edited in the table.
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
 * Converts a single signed/unsigned dimensional string between inches and millimeters
 * accurately by 25.4 while preserving explicit sign prefix (+ / -).
 */
export function convertDimensionalString(
  raw: string,
  fromUnit: 'in' | 'mm',
  toUnit: 'in' | 'mm'
): string {
  if (fromUnit === toUnit) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const signPrefix = trimmed.startsWith('+')
    ? '+'
    : trimmed.startsWith('-')
      ? '-'
      : '';
  const numericPart = trimmed.replace(/^[+-]/, '');
  const val = Number(numericPart);
  if (Number.isNaN(val)) return raw;

  const factor = fromUnit === 'in' ? MM_PER_INCH : 1 / MM_PER_INCH;
  const converted = val * factor;
  const srcDecimals = countDecimalPlaces(numericPart);
  // Metric needs ~1 fewer decimal than inch (e.g. 0.005 in -> 0.13 mm); inch needs +1 (e.g. 0.1 mm -> 0.0039 in)
  const targetDecimals =
    toUnit === 'mm'
      ? Math.max(2, Math.min(4, srcDecimals > 0 ? srcDecimals - 1 : 2))
      : Math.max(3, Math.min(5, srcDecimals + 1));

  return `${signPrefix}${formatDimensionNumber(converted, targetDecimals)}`;
}

/**
 * Converts a BalloonItem's numeric fields (nominal, tolPlus, tolMinus, min, max, units)
 * between 'in' and 'mm'. Non-linear units ('deg', '') are left unchanged.
 */
export function convertBalloonItemUnits(
  item: BalloonItem,
  targetUnit: 'in' | 'mm'
): BalloonItem {
  if (item.units !== 'in' && item.units !== 'mm') {
    return item;
  }
  if (item.units === targetUnit) {
    return item;
  }

  const fromUnit = item.units;
  const nominal = convertDimensionalString(item.nominal, fromUnit, targetUnit);
  const tolPlus = convertDimensionalString(item.tolPlus, fromUnit, targetUnit);
  const tolMinus = convertDimensionalString(item.tolMinus, fromUnit, targetUnit);

  let min = convertDimensionalString(item.min, fromUnit, targetUnit);
  let max = convertDimensionalString(item.max, fromUnit, targetUnit);

  if (nominal && (tolPlus || tolMinus)) {
    const recalculated = recalculateMinMax(nominal, tolPlus, tolMinus);
    min = recalculated.min;
    max = recalculated.max;
  }

  return {
    ...item,
    nominal,
    tolPlus,
    tolMinus,
    min,
    max,
    units: targetUnit,
  };
}

/**
 * Formats a GD&T Feature Control Frame into crisp standardized bracket notation:
 * e.g., [⌖ | Ø0.005 Ⓜ | A | B | C]
 */
export function formatFeatureControlFrame(fcf: FeatureControlFrameInput): string {
  const parts: string[] = [fcf.symbol || '⌖'];
  const tolTrim = fcf.tolerance.trim();
  const zoneToken = `${fcf.diameterZone ? 'Ø' : ''}${tolTrim}${fcf.materialModifier ? ` ${fcf.materialModifier}` : ''}`.trim();
  if (zoneToken) parts.push(zoneToken);

  const datums = [fcf.datumA, fcf.datumB, fcf.datumC]
    .map((d) => d.trim().toUpperCase())
    .filter(Boolean);
  parts.push(...datums);

  return `[${parts.join(' | ')}]`;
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

  let detectedCalloutUnit: DrawingUnit = defaults.units;
  if (/\bmm\b/i.test(singleLine)) {
    detectedCalloutUnit = 'mm';
  } else if (/\b(in\.?|inch|inches)\b/i.test(singleLine)) {
    detectedCalloutUnit = 'in';
  }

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

  const gdtRegex = /[⌖⊥∥⌭⏥○⌓↗⌰⌸⌹]/;
  if (gdtRegex.test(singleLine)) {
    base.featureType = 'GD&T';
    base.units = detectedCalloutUnit;
    const gdtTolMatch = singleLine.match(/[⌖⊥∥⌭⏥○⌓↗⌰⌸⌹]\s*\|?\s*[ØR]?\s*(\d*\.?\d+)/);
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

  let featureType: FeatureType = 'Linear';
  if (/(?:^|\s)(?:Ø|DIA\.?)\s*/i.test(working)) {
    featureType = 'Diameter';
    working = working.replace(/^(?:Ø|DIA\.?)\s*/i, '').trim();
  } else if (/^(?:S?R)\s*(?=\.?\d)/i.test(working)) {
    featureType = 'Radius';
    working = working.replace(/^S?R\s*/i, '').trim();
  }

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
    const tolVal =
      defaults.mode === 'iso-2768'
        ? lookupIso2768Angular(defaults.isoLinearClass)
        : defaults.angleDeg;
    const tolStr = formatDimensionNumber(tolVal, 2).replace(/\.?0+$/, '') || '0.5';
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

  const isReference = /^\(.*\)$/.test(working) || /\bREF\b/i.test(working);
  const strippedWorking = working.replace(/^\(|\)$/g, '').trim();
  const singleNomRegex = new RegExp(
    `^(${numPat})(?:\\s*(?:in\\.?|mm|MAX|MIN|REF|TYP|THRU|DEEP|DP)?)?(?:\\s|$)`,
    'i'
  );
  const singleMatch = strippedWorking.match(singleNomRegex);

  if (singleMatch) {
    const nomStr = singleMatch[1];
    const nomVal = Number(nomStr);
    const decimals = countDecimalPlaces(nomStr);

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

    const general = lookupGeneralTolerance(
      nomVal,
      decimals,
      featureType,
      detectedCalloutUnit,
      defaults
    );
    if (!general) {
      return {
        ...base,
        featureType,
        nominal: nomStr,
        units: detectedCalloutUnit,
      };
    }

    const tolStr = formatDimensionNumber(general.tol, general.tolDecimals);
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

  return {
    ...base,
    featureType: featureType === 'Linear' ? 'Note' : featureType,
    units: '',
  };
}
