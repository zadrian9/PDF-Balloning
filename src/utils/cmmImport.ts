import type { BalloonItem, ShopSampleCount } from '../types';

export interface ParsedCmmRow {
  charNo: string;
  measured: string[];
  tooling?: string;
  ncrNumber?: string;
  comments?: string;
}

export interface CmmImportSummary {
  matchedCharacteristics: number;
  importedMeasurements: number;
  skippedRows: number;
  maxSampleDepth: number;
  suggestedSampleCount: ShopSampleCount;
  updatedBalloons: BalloonItem[];
}

function detectDelimiter(sampleLine: string): ',' | '\t' | ';' {
  const tabs = (sampleLine.match(/\t/g) || []).length;
  const semis = (sampleLine.match(/;/g) || []).length;
  const commas = (sampleLine.match(/,/g) || []).length;
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

/**
 * RFC-4180 compliant CSV / TSV parser supporting quoted fields, escaped quotes,
 * embedded commas/newlines, and automatic comma/tab/semicolon delimiter detection.
 */
export function parseDelimitedText(rawText: string): string[][] {
  const clean = rawText.replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];

  const firstNewline = clean.search(/\r?\n/);
  const firstLine = firstNewline >= 0 ? clean.slice(0, firstNewline) : clean;
  const delim = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }

  return rows;
}

/**
 * Normalizes characteristic numbers for tolerant matching across CMM exports:
 * e.g., "#01" -> "1", "Char 5.1" -> "5.1", "005A" -> "5A".
 */
export function normalizeCharNoKey(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^(?:char(?:acteristic)?|balloon|item|dim|no\.?|#)\s*/i, '')
    .trim()
    .toUpperCase();
  if (/^\d+$/.test(cleaned)) {
    return String(parseInt(cleaned, 10));
  }
  const sub = cleaned.match(/^0*(\d+)([.\-][0-9]+|[A-Z]+[0-9]*)$/);
  if (sub) {
    return `${parseInt(sub[1], 10)}${sub[2].replace('-', '.')}`;
  }
  return cleaned;
}

function isCharIdHeader(h: string): boolean {
  return /^(?:char(?:acteristic)?\.?\s*(?:no\.?|#|id)?|balloon(?:\s*(?:no\.?|#))?|item(?:\s*(?:no\.?|#))?|dim(?:ension)?\s*(?:no\.?|#)|id|#|no\.?)$/i.test(
    h.trim()
  );
}

function getMeasuredSampleIndex(h: string): number | null {
  const s = h.trim();
  const numbered = s.match(
    /^(?:meas(?:ured)?|sample|actual|result|reading|part|pc|piece|val(?:ue)?)\s*[#_-]?\s*(\d{1,2})$/i
  );
  if (numbered) {
    const idx = parseInt(numbered[1], 10) - 1;
    return idx >= 0 && idx < 10 ? idx : null;
  }
  if (/^(?:actual|measured|results?|reading|cmm\s*actual|gage\s*value|value)$/i.test(s)) {
    return 0;
  }
  return null;
}

/**
 * Parses CMM / Keyence / Mitutoyo / PrintBalloon CSV or TSV inspection exports
 * into structured characteristic measurement records.
 */
export function parseCmmResultsCsv(rawText: string): ParsedCmmRow[] {
  const rows = parseDelimitedText(rawText);
  if (rows.length < 2) {
    throw new Error('CSV file must include a header row and at least one measurement row.');
  }

  const headers = rows[0];
  let charColIdx = headers.findIndex((h) => isCharIdHeader(h));
  if (charColIdx === -1) {
    // Fallback: look for any header containing "char" or "balloon"
    charColIdx = headers.findIndex((h) => /char|balloon/i.test(h));
  }
  if (charColIdx === -1) {
    throw new Error(
      'Could not locate Characteristic / Balloon No. column (expected headers like "Char. No.", "Balloon", or "ID").'
    );
  }

  const measuredCols: Array<{ colIdx: number; sampleIdx: number }> = [];
  let toolingIdx = -1;
  let ncrIdx = -1;
  let commentsIdx = -1;

  headers.forEach((h, idx) => {
    if (idx === charColIdx) return;
    const sIdx = getMeasuredSampleIndex(h);
    if (sIdx !== null) {
      measuredCols.push({ colIdx: idx, sampleIdx: sIdx });
      return;
    }
    if (toolingIdx === -1 && /^(?:tooling|gage|gauge|instrument|method|designed\s*tooling)/i.test(h)) {
      toolingIdx = idx;
    } else if (ncrIdx === -1 && /^(?:ncr|non[- ]?conformance)/i.test(h)) {
      ncrIdx = idx;
    } else if (commentsIdx === -1 && /^(?:comments?|notes?|remarks?)/i.test(h)) {
      commentsIdx = idx;
    }
  });

  if (measuredCols.length === 0) {
    throw new Error(
      'Could not locate Measured / Actual / Results columns (expected headers like "Actual", "Results", "Measured 1", etc.).'
    );
  }

  // Deduplicate sample slots if multiple generic columns matched slot 0
  const usedSlots = new Set<number>();
  const normalizedMeasuredCols = measuredCols.map((m) => {
    let slot = m.sampleIdx;
    while (usedSlots.has(slot) && slot < 9) slot++;
    usedSlots.add(slot);
    return { colIdx: m.colIdx, sampleIdx: slot };
  });

  const parsed: ParsedCmmRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const line = rows[r];
    const charNo = (line[charColIdx] ?? '').trim();
    if (!charNo) continue;

    const measured: string[] = [];
    for (const mc of normalizedMeasuredCols) {
      const rawCell = (line[mc.colIdx] ?? '').trim();
      if (rawCell !== '') {
        // Normalize European comma-decimal numeric strings (e.g., "12,51" -> "12.51")
        const normalizedVal = /^[+-]?\d+,\d+$/.test(rawCell)
          ? rawCell.replace(',', '.')
          : rawCell;
        while (measured.length <= mc.sampleIdx) measured.push('');
        measured[mc.sampleIdx] = normalizedVal;
      }
    }

    parsed.push({
      charNo,
      measured,
      tooling: toolingIdx >= 0 ? (line[toolingIdx] ?? '').trim() || undefined : undefined,
      ncrNumber: ncrIdx >= 0 ? (line[ncrIdx] ?? '').trim() || undefined : undefined,
      comments: commentsIdx >= 0 ? (line[commentsIdx] ?? '').trim() || undefined : undefined,
    });
  }

  return parsed;
}

function nextSampleTier(depth: number, current: ShopSampleCount): ShopSampleCount {
  const target = Math.max(depth, current);
  if (target <= 1) return 1;
  if (target <= 3) return 3;
  if (target <= 5) return 5;
  return 10;
}

/**
 * Merges parsed CMM/Gage measurement rows into the active balloons list by
 * normalized Characteristic No., aggregating repeated rows for the same
 * characteristic into sequential sample slots (Measured 1, 2, 3...).
 */
export function mergeCmmRowsIntoBalloons(
  balloons: BalloonItem[],
  rows: ParsedCmmRow[],
  currentSampleCount: ShopSampleCount
): CmmImportSummary {
  const grouped = new Map<
    string,
    {
      measured: string[];
      tooling?: string;
      ncrNumber?: string;
      comments?: string;
    }
  >();

  for (const row of rows) {
    const key = normalizeCharNoKey(row.charNo);
    if (!key) continue;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        measured: [...row.measured],
        tooling: row.tooling,
        ncrNumber: row.ncrNumber,
        comments: row.comments,
      });
    } else {
      // If CMM exports multiple rows for the same Char No (1 row per sample piece),
      // append single-value measurements into subsequent sample slots up to N=10
      if (row.measured.length === 1 && row.measured[0]) {
        if (existing.measured.length < 10) {
          existing.measured.push(row.measured[0]);
        }
      } else {
        row.measured.forEach((v, idx) => {
          if (v) {
            while (existing.measured.length <= idx) existing.measured.push('');
            existing.measured[idx] = v;
          }
        });
      }
      if (row.tooling && !existing.tooling) existing.tooling = row.tooling;
      if (row.ncrNumber && !existing.ncrNumber) existing.ncrNumber = row.ncrNumber;
      if (row.comments && !existing.comments) existing.comments = row.comments;
    }
  }

  const matchedKeys = new Set<string>();
  let matchedCharacteristics = 0;
  let importedMeasurements = 0;
  let maxSampleDepth = 0;

  const updatedBalloons = balloons.map((b) => {
    const key = normalizeCharNoKey(b.charNo);
    const incoming = grouped.get(key);
    if (!incoming) return b;

    matchedKeys.add(key);
    matchedCharacteristics++;

    const nextMeasured = [...(b.measuredValues ?? [])];
    incoming.measured.forEach((val, idx) => {
      if (val !== '') {
        while (nextMeasured.length <= idx) nextMeasured.push('');
        nextMeasured[idx] = val;
        importedMeasurements++;
        if (idx + 1 > maxSampleDepth) maxSampleDepth = idx + 1;
      }
    });

    return {
      ...b,
      measuredValues: nextMeasured,
      results: nextMeasured[0] || b.results,
      tooling: incoming.tooling ?? b.tooling,
      ncrNumber: incoming.ncrNumber ?? b.ncrNumber,
      comments: incoming.comments ?? b.comments,
    };
  });

  let skippedRows = 0;
  for (const row of rows) {
    const key = normalizeCharNoKey(row.charNo);
    if (!matchedKeys.has(key)) skippedRows++;
  }

  return {
    matchedCharacteristics,
    importedMeasurements,
    skippedRows,
    maxSampleDepth,
    suggestedSampleCount: nextSampleTier(maxSampleDepth, currentSampleCount),
    updatedBalloons,
  };
}
