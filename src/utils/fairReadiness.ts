import type {
  BalloonItem,
  FairForm1Data,
  FairForm2Data,
  FairHeader,
  NumberingConfig,
} from '../types';

export type ReadinessSeverity = 'error' | 'warning';
export type ReadinessCategory = 'Header' | 'Numbering' | 'Inspection' | 'Compliance';

export interface FairReadinessIssue {
  id: string;
  severity: ReadinessSeverity;
  category: ReadinessCategory;
  title: string;
  detail: string;
  balloonId?: string;
  actionTarget?: 'form1' | 'form2' | 'balloon';
}

export interface FairReadinessReport {
  scorePct: number;
  readyForCustomer: boolean;
  errorCount: number;
  warningCount: number;
  totalBalloons: number;
  measuredCount: number;
  passCount: number;
  failCount: number;
  issues: FairReadinessIssue[];
}

export interface BalloonSampleEvaluation {
  status: 'PASS' | 'FAIL' | '';
  outOfTol: boolean[];
  hasAnyMeasurement: boolean;
}

/**
 * Shared pure sample evaluator (supports dot and European comma decimals,
 * measuredValues[0] -> results fallback, and one-sided or two-sided Min/Max limits).
 */
export function evaluateBalloonSamples(
  b: BalloonItem,
  sampleCount: number
): BalloonSampleEvaluation {
  const hasMin = b.min.trim() !== '' && Number.isFinite(Number(b.min));
  const hasMax = b.max.trim() !== '' && Number.isFinite(Number(b.max));
  const minNum = hasMin ? Number(b.min) : -Infinity;
  const maxNum = hasMax ? Number(b.max) : Infinity;

  const outOfTol: boolean[] = [];
  let numericMeasuredCount = 0;
  let anyFail = false;
  let anyTextMeasured = b.results.trim() !== '';

  for (let s = 0; s < sampleCount; s++) {
    const m0 = b.measuredValues[0];
    const raw =
      s === 0
        ? m0 !== undefined && m0 !== ''
          ? m0
          : (b.results ?? '')
        : (b.measuredValues[s] ?? '');
    const trimmed = raw.trim();
    if (trimmed !== '') anyTextMeasured = true;

    const numericStr = /^[+-]?\d+,\d+$/.test(trimmed) ? trimmed.replace(',', '.') : trimmed;
    if ((hasMin || hasMax) && numericStr !== '' && Number.isFinite(Number(numericStr))) {
      const val = Number(numericStr);
      numericMeasuredCount++;
      const bad = val < minNum || val > maxNum;
      outOfTol.push(bad);
      if (bad) anyFail = true;
    } else {
      outOfTol.push(false);
    }
  }

  if (!anyTextMeasured && (b.measuredValues ?? []).some((v) => v.trim() !== '')) {
    anyTextMeasured = true;
  }

  if (numericMeasuredCount === 0 || (!hasMin && !hasMax)) {
    return { status: '', outOfTol, hasAnyMeasurement: anyTextMeasured };
  }
  return {
    status: anyFail ? 'FAIL' : 'PASS',
    outOfTol,
    hasAnyMeasurement: anyTextMeasured,
  };
}

export interface FairReadinessInput {
  fairHeader: FairHeader;
  fairForm1: FairForm1Data;
  fairForm2: FairForm2Data;
  balloons: BalloonItem[];
  shopSampleCount: number;
  numbering?: NumberingConfig;
}

/**
 * Runs a comprehensive AS9102 Rev C pre-export QA readiness audit locally in the browser.
 * Flags missing header fields, duplicate/skipped characteristic numbers, failed measurements
 * without NCR numbers, unmeasured Critical/Key dimensions, and Form 1/2 completeness gaps.
 */
export function evaluateFairReadiness(input: FairReadinessInput): FairReadinessReport {
  const { fairHeader, fairForm1, fairForm2, balloons, shopSampleCount, numbering } = input;
  const issues: FairReadinessIssue[] = [];

  // 1. AS9102 Form 1 Required Header Checks
  if (!fairHeader.partNumber.trim()) {
    issues.push({
      id: 'hdr-part-no',
      severity: 'error',
      category: 'Header',
      title: 'Missing Part Number (Field 1)',
      detail: 'Enter the Part Number in the table header or Form 1 before customer submission.',
      actionTarget: 'form1',
    });
  }
  if (!fairHeader.partName.trim()) {
    issues.push({
      id: 'hdr-part-name',
      severity: 'warning',
      category: 'Header',
      title: 'Missing Part Name (Field 2)',
      detail: 'AS9102 Form 1–3 Field 2 expects the component description / part name.',
      actionTarget: 'form1',
    });
  }
  if (!fairForm1.drawingNumber.trim()) {
    issues.push({
      id: 'f1-dwg-no',
      severity: 'warning',
      category: 'Header',
      title: 'Missing Drawing Number (Form 1 Field 6)',
      detail: 'Populate Drawing Number in Form 1 (or click Auto-Fill from Title Block).',
      actionTarget: 'form1',
    });
  }
  if (!fairForm1.drawingRevisionLevel.trim()) {
    issues.push({
      id: 'f1-dwg-rev',
      severity: 'warning',
      category: 'Header',
      title: 'Missing Drawing Revision Level (Form 1 Field 7)',
      detail: 'Record the drawing revision level verified for this FAIR.',
      actionTarget: 'form1',
    });
  }
  if (!fairForm1.organizationName.trim()) {
    issues.push({
      id: 'f1-org',
      severity: 'warning',
      category: 'Header',
      title: 'Missing Organization Name (Form 1 Field 10)',
      detail: 'Enter your company or supplier name in Form 1.',
      actionTarget: 'form1',
    });
  }
  if (!fairForm1.preparedBy.trim()) {
    issues.push({
      id: 'f1-prepared',
      severity: 'warning',
      category: 'Compliance',
      title: 'Missing FAIR Verifier / Prepared By (Form 1 Field 21)',
      detail: 'Add inspector name and date before signing off the FAIR packet.',
      actionTarget: 'form1',
    });
  }

  if (fairForm1.faiType === 'Partial') {
    if (!fairForm1.baselinePartNumber.trim() || !fairForm1.partialFaiReason.trim()) {
      issues.push({
        id: 'f1-partial-reason',
        severity: 'error',
        category: 'Compliance',
        title: 'Incomplete Partial / Delta FAI Justification (Field 14b/14c)',
        detail:
          'Partial FAI requires both the baseline part/revision and the reason for partial FAI.',
        actionTarget: 'form1',
      });
    }
  }

  if (fairForm2.items.length === 0) {
    issues.push({
      id: 'f2-empty',
      severity: 'warning',
      category: 'Compliance',
      title: 'Form 2 Has No Materials or Special Processes',
      detail:
        'Record raw material certs, heat treat, anodize/plating, or functional tests in Form 2 if applicable.',
      actionTarget: 'form2',
    });
  }

  if (balloons.length === 0) {
    issues.push({
      id: 'no-balloons',
      severity: 'error',
      category: 'Inspection',
      title: 'No Ballooned Characteristics Captured',
      detail: 'Place at least one characteristic balloon on the drawing before exporting.',
    });
  }

  // 2. Numbering Integrity (duplicates, blanks, skipped integer gaps)
  const seenCharNos = new Map<string, BalloonItem>();
  const baseIntegers = new Set<number>();

  for (const b of balloons) {
    const key = b.charNo.trim();
    if (!key) {
      issues.push({
        id: `num-blank-${b.id}`,
        severity: 'error',
        category: 'Numbering',
        title: 'Blank Characteristic Number',
        detail: `A balloon on Sheet ${b.page} has no characteristic number.`,
        balloonId: b.id,
        actionTarget: 'balloon',
      });
      continue;
    }

    const existing = seenCharNos.get(key.toUpperCase());
    if (existing) {
      issues.push({
        id: `num-dup-${b.id}`,
        severity: 'error',
        category: 'Numbering',
        title: `Duplicate Characteristic #${key}`,
        detail: `Characteristic #${key} appears more than once (Sheets ${existing.page} & ${b.page}). Run Renumber or edit manually.`,
        balloonId: b.id,
        actionTarget: 'balloon',
      });
    } else {
      seenCharNos.set(key.toUpperCase(), b);
    }

    const intMatch = key.match(/^(\d+)/);
    if (intMatch) {
      const n = parseInt(intMatch[1], 10);
      if (n > 0) baseIntegers.add(n);
    }
  }

  if (baseIntegers.size > 0) {
    const maxInt = Math.max(...baseIntegers);
    const missing: number[] = [];
    for (let i = 1; i <= maxInt && missing.length < 8; i++) {
      if (!baseIntegers.has(i)) missing.push(i);
    }
    if (missing.length > 0) {
      const list = missing.join(', ') + (missing.length === 8 ? '…' : '');
      issues.push({
        id: 'num-gaps',
        severity: 'warning',
        category: 'Numbering',
        title: `Skipped Characteristic Number${missing.length === 1 ? '' : 's'}: ${list}`,
        detail: numbering?.freezeNumbering
          ? 'Numbering is currently Frozen—confirm skipped numbers are intentional (e.g. deleted Delta characteristics).'
          : 'Sequence has gaps. Click Renumber in the table toolbar if sequential 1..N numbering is expected.',
      });
    }
  }

  // 3. Per-Characteristic Measurement, Pass/Fail, NCR & Tooling Checks
  let measuredCount = 0;
  let passCount = 0;
  let failCount = 0;
  let anyOpenNcr = false;
  let unmeasuredStandardCount = 0;
  let firstUnmeasuredStandardId: string | undefined;
  let missingToolingCount = 0;
  let firstMissingToolingId: string | undefined;

  for (const b of balloons) {
    if (b.deltaStatus === 'Deleted') continue;

    const evalRes = evaluateBalloonSamples(b, shopSampleCount);
    if (evalRes.hasAnyMeasurement) measuredCount++;
    if (evalRes.status === 'PASS') passCount++;
    if (evalRes.status === 'FAIL') failCount++;
    if (b.ncrNumber.trim() !== '') anyOpenNcr = true;

    if (!b.requirement.trim()) {
      issues.push({
        id: `req-empty-${b.id}`,
        severity: 'warning',
        category: 'Inspection',
        title: `Char #${b.charNo || '?'}: Blank Requirement (Field 8)`,
        detail: `Enter the engineering specification or re-capture the callout on Sheet ${b.page}.`,
        balloonId: b.id,
        actionTarget: 'balloon',
      });
    }

    if (evalRes.status === 'FAIL' && !b.ncrNumber.trim()) {
      issues.push({
        id: `fail-ncr-${b.id}`,
        severity: 'error',
        category: 'Compliance',
        title: `Char #${b.charNo}: Out-of-Tolerance Reading Missing NCR #`,
        detail: `Measured value fails limits (${b.min || '—'} to ${b.max || '—'}) with no Nonconformance Number in Field 11.`,
        balloonId: b.id,
        actionTarget: 'balloon',
      });
    }

    const isCrit =
      b.designator === 'Critical' || b.designator === 'Key' || b.designator === 'Safety';
    if (!evalRes.hasAnyMeasurement) {
      if (isCrit) {
        issues.push({
          id: `crit-unmeas-${b.id}`,
          severity: 'error',
          category: 'Inspection',
          title: `Char #${b.charNo} (${b.designator}): Unmeasured Key Characteristic`,
          detail: `Critical/Key/Safety characteristic "${b.requirement || 'Unnamed'}" has no recorded measurement.`,
          balloonId: b.id,
          actionTarget: 'balloon',
        });
      } else {
        unmeasuredStandardCount++;
        if (!firstUnmeasuredStandardId) firstUnmeasuredStandardId = b.id;
      }
    } else if (!b.tooling.trim()) {
      missingToolingCount++;
      if (!firstMissingToolingId) firstMissingToolingId = b.id;
    }
  }

  if (unmeasuredStandardCount > 0) {
    issues.push({
      id: 'insp-unmeasured-summary',
      severity: 'warning',
      category: 'Inspection',
      title: `${unmeasuredStandardCount} Characteristic${unmeasuredStandardCount === 1 ? '' : 's'} Still Unmeasured`,
      detail: 'Record results in Form 3 Field 9 or Shop Sheet Measured columns before final release.',
      balloonId: firstUnmeasuredStandardId,
      actionTarget: firstUnmeasuredStandardId ? 'balloon' : undefined,
    });
  }

  if (missingToolingCount > 0) {
    issues.push({
      id: 'insp-tooling-summary',
      severity: 'warning',
      category: 'Inspection',
      title: `${missingToolingCount} Measured Characteristic${missingToolingCount === 1 ? '' : 's'} Missing Tooling / Gauge (Field 10)`,
      detail: 'Specify the inspection instrument (e.g. CMM, Micrometer, Pin Gage) for traceability.',
      balloonId: firstMissingToolingId,
      actionTarget: firstMissingToolingId ? 'balloon' : undefined,
    });
  }

  if (fairForm1.faiComplete && (failCount > 0 || anyOpenNcr)) {
    issues.push({
      id: 'f1-fai-complete-conflict',
      severity: 'error',
      category: 'Compliance',
      title: 'Form 1 Field 19 Marked "FAI Complete" With Open Failures / NCRs',
      detail:
        'Uncheck "FAI Complete (No open NCRs)" in Form 1 until all out-of-tolerance findings and NCRs are dispositioned.',
      actionTarget: 'form1',
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  // Compute intuitive readiness percentage (errors weigh 18 pts, warnings weigh 5 pts)
  const penalty = errorCount * 18 + warningCount * 5;
  const scorePct = Math.max(0, Math.min(100, 100 - penalty));

  const activeBalloonCount = balloons.filter((b) => b.deltaStatus !== 'Deleted').length;

  return {
    scorePct,
    readyForCustomer: errorCount === 0,
    errorCount,
    warningCount,
    totalBalloons: activeBalloonCount,
    measuredCount,
    passCount,
    failCount,
    issues,
  };
}
