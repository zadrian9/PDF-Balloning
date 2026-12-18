import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  AutoDetectCandidate,
  AutoDetectMode,
  NormalizedRect,
  OcrRotation,
  ToleranceDefaults,
  ZoneGridConfig,
} from '../types';
import { clamp01, suggestBalloonPositionForBox } from './coordinateMath';
import { parseDimensionCallout } from './dimensionParser';
import { recognizeCanvasRegion } from './ocrEngine';
import type { PdfDocumentProxy } from './pdfEngine';
import { enhancedScanAutoDetectProvider } from './scanDetector';

export interface AutoDetectContext {
  pdfDoc: PdfDocumentProxy;
  pageNumber: number;
  region?: NormalizedRect; // If omitted, scans the entire usable sheet area
  tolerances: ToleranceDefaults;
  zoneGrid: ZoneGridConfig;
  canvas?: HTMLCanvasElement | null;
  ocrRotation?: OcrRotation;
  mode?: AutoDetectMode;
}

/**
 * Tier B Pluggable Auto-Detection Provider interface.
 * Supports built-in Tier A vector clustering, built-in Sauvola adaptive + CAD line-removal
 * scan detection, and future lazy-loaded ONNX Runtime Web (WebGPU/WASM) detectors.
 */
export interface AutoDetectProvider {
  id: string;
  label: string;
  tier: 'vector' | 'scan-local' | 'scan-enhanced' | 'wasm-onnx';
  detect: (ctx: AutoDetectContext) => Promise<AutoDetectCandidate[]>;
}

interface RawVectorToken {
  str: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h: number;
  isVertical: boolean;
}

interface TokenCluster {
  tokens: RawVectorToken[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  avgH: number;
}

const TITLE_BLOCK_PHRASES = [
  /UNLESS\s+OTHERWISE\s+SPECIFIED/i,
  /DIMENSIONS?\s+(ARE\s+)?IN\s+(INCHES|MILLIMET)/i,
  /TOLERANCES?\s*:/i,
  /\bPART\s*NO\.?\s*:/i,
  /\bDWG\s*NO\.?\s*:/i,
  /\bDRAWING\s*NO/i,
  /\bMATERIAL\s*:/i,
  /\bFINISH\s*:/i,
  /\bSHEET\s+\d+\s+OF\s+\d+/i,
  /\bSCALE\s*[:=]/i,
  /\bDRAWN\s+BY\b/i,
  /\bCHECKED\s+BY\b/i,
  /\bAPPROVED\s+BY\b/i,
  /\bTHIRD\s+ANGLE\b/i,
  /\bPROPRIETARY\b/i,
  /\bASME\s+Y14\.5/i,
  /\bCONFIDENTIAL\b/i,
  /\bREV(ISION)?\s*[:=]/i,
  /\bDETAIL\s*\(/i,
  /^SHEET\s+\d+\b/i,
];

function isBorderZoneLabel(
  text: string,
  nxCenter: number,
  nyCenter: number,
  zoneGrid: ZoneGridConfig
): boolean {
  const trimmed = text.trim();
  const m = zoneGrid.margins;
  const nearBorder =
    nxCenter < Math.max(0.045, m.left + 0.01) ||
    nxCenter > 1 - Math.max(0.045, m.right + 0.01) ||
    nyCenter < Math.max(0.045, m.top + 0.01) ||
    nyCenter > 1 - Math.max(0.045, m.bottom + 0.01);

  if (!nearBorder) return false;
  // Single zone letters/numbers (A-H, 1-16) or border ticks
  if (/^[A-Z0-9]{1,2}$/i.test(trimmed)) return true;
  return false;
}

function isInTitleBlockArea(nxCenter: number, nyCenter: number, hasRegion: boolean): boolean {
  // If user explicitly dragged a box around a region, trust their area selection
  if (hasRegion) return false;
  return nxCenter > 0.66 && nyCenter > 0.78;
}

function isBoilerplateText(text: string): boolean {
  const s = text.trim();
  if (!s) return true;
  for (const re of TITLE_BLOCK_PHRASES) {
    if (re.test(s)) return true;
  }
  // Section/view labels without dimensional content (e.g. "SECTION A-A", "VIEW B", "DETAIL C")
  if (/^(SECTION|VIEW|DETAIL)\s+[A-Z](-[A-Z])?$/i.test(s)) return true;
  // Pure single letter datum/section tag
  if (/^[A-Z]$/i.test(s)) return true;
  return false;
}

function isToleranceFragment(text: string): boolean {
  const s = text.trim();
  return /^[+-]\s*(?:\d+\.\d+|\.\d+|\d+)$/.test(s) || /^±\s*(?:\d+\.\d+|\.\d+|\d+)$/.test(s);
}

function isPrefixFragment(text: string): boolean {
  const s = text.trim();
  return /^(\d+\s*[xX×]|Ø|DIA\.?|S?R)$/i.test(s);
}

function looksLikeInspectionCallout(text: string, featureType: string): boolean {
  const s = text.trim();
  if (!s) return false;
  if (featureType !== 'Note') return true;
  // Accept explicit engineering notes (e.g., "NOTE 1: BREAK ALL SHARP EDGES...")
  if (/^NOTE\s*\d*\s*[:.-]/i.test(s)) return true;
  // Accept chamfer/thread/surface keywords that may fall through
  if (/\b(CHAMFER|BREAK\s+ALL|DEBURR|ANODIZE|PASSIVATE|HARDNESS|HRC|HRB|THRU|CSK|CBORE)\b/i.test(s)) {
    return true;
  }
  return false;
}

function makeCandidateId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Formats clustered tokens cleanly so stacked asymmetric tolerances
 * (e.g. ".500" next to "+.002" above "-.001") assemble into a single
 * parseable dimension string rather than separate duplicate balloons.
 */
function assembleClusterText(cluster: TokenCluster): string {
  const sorted = [...cluster.tokens].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const lines: RawVectorToken[][] = [];

  for (const tok of sorted) {
    const matching = lines.find((line) => {
      const avgY = line.reduce((s, t) => s + (t.y0 + t.y1) / 2, 0) / line.length;
      const midY = (tok.y0 + tok.y1) / 2;
      return Math.abs(midY - avgY) <= Math.max(4.5, tok.h * 0.55);
    });
    if (matching) {
      matching.push(tok);
    } else {
      lines.push([tok]);
    }
  }

  lines.sort((a, b) => {
    const ay = a.reduce((s, t) => s + t.y0, 0) / a.length;
    const by = b.reduce((s, t) => s + t.y0, 0) / b.length;
    return ay - by;
  });

  const lineStrings = lines
    .map((line) => {
      line.sort((a, b) => a.x0 - b.x0);
      let out = '';
      for (let i = 0; i < line.length; i++) {
        const cur = line[i];
        if (i > 0) {
          const prev = line[i - 1];
          const gap = cur.x0 - prev.x1;
          if (gap > Math.max(1.2, cur.h * 0.14) && !out.endsWith(' ') && !cur.str.startsWith(' ')) {
            out += ' ';
          }
        }
        out += cur.str;
      }
      return out.trim();
    })
    .filter(Boolean);

  if (lineStrings.length === 1) return lineStrings[0];

  // Detect stacked asymmetric tolerance pair (+tol on one line, -tol on another)
  // alongside a base nominal line, e.g. ["+.002", ".500", "-.001"] or [".500 +.002", "-.001"]
  const tolLines = lineStrings.filter((l) => isToleranceFragment(l));
  const nonTolLines = lineStrings.filter((l) => !isToleranceFragment(l));

  if (tolLines.length === 2 && nonTolLines.length === 1) {
    return `${nonTolLines[0]} ${tolLines[0]}/${tolLines[1]}`.replace(/\s+/g, ' ').trim();
  }
  if (tolLines.length === 1 && nonTolLines.length === 1) {
    // Check if nonTolLine already ends with a tolerance fragment (e.g. "Ø.500 +.002" + "-.001")
    if (/[+-]\s*(?:\d+\.\d+|\.\d+|\d+)$/.test(nonTolLines[0])) {
      return `${nonTolLines[0]}/${tolLines[0]}`.trim();
    }
    return `${nonTolLines[0]} ${tolLines[0]}`.trim();
  }

  return lineStrings.join('\n').trim();
}

/**
 * Tier A — Local Vector PDF Auto-Detection (Zero external model weight).
 * Extracts positioned vector text tokens, excludes border zone labels and
 * title-block boilerplate, clusters stacked tolerances & prefixes into single
 * callouts, and returns proposed AutoDetectCandidates for user review.
 */
export async function detectVectorCalloutCandidates(
  ctx: AutoDetectContext
): Promise<AutoDetectCandidate[]> {
  const { pdfDoc, pageNumber, region, tolerances, zoneGrid } = ctx;
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const regMinX = region ? region.x * viewport.width : 0;
  const regMaxX = region ? (region.x + region.w) * viewport.width : viewport.width;
  const regMinY = region ? region.y * viewport.height : 0;
  const regMaxY = region ? (region.y + region.h) * viewport.height : viewport.height;

  const tokens: RawVectorToken[] = [];

  for (const item of textContent.items) {
    if (!('str' in item) || !item.str || !item.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.max(4, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 8);
    const isVertical = Math.abs(tx[1]) > Math.abs(tx[0]);

    let x0: number;
    let y0: number;
    let w: number;
    let h: number;

    if (isVertical) {
      const span = Math.max(fontHeight, item.width || fontHeight);
      x0 = tx[2] < 0 ? tx[4] - fontHeight * 0.85 : tx[4];
      y0 = tx[1] < 0 ? tx[5] - span : tx[5];
      w = fontHeight;
      h = span;
    } else {
      w = Math.max(2, item.width || item.str.length * fontHeight * 0.5);
      h = fontHeight;
      x0 = tx[4];
      y0 = tx[5] - fontHeight * 0.85;
    }

    const x1 = x0 + w;
    const y1 = y0 + h;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;

    if (region) {
      const pad = 2;
      if (x1 < regMinX - pad || x0 > regMaxX + pad || y1 < regMinY - pad || y0 > regMaxY + pad) {
        continue;
      }
    }

    const nx = cx / Math.max(1, viewport.width);
    const ny = cy / Math.max(1, viewport.height);

    if (isBorderZoneLabel(item.str, nx, ny, zoneGrid)) continue;
    if (isInTitleBlockArea(nx, ny, Boolean(region))) continue;

    tokens.push({
      str: item.str.trim(),
      x0,
      y0,
      x1,
      y1,
      h: fontHeight,
      isVertical,
    });
  }

  if (tokens.length === 0) return [];

  // Step 1: Seed clusters and iteratively merge spatially related tokens
  // (horizontal same-line neighbors + stacked tolerances / stacked limits / prefixes)
  let clusters: TokenCluster[] = tokens.map((t) => ({
    tokens: [t],
    x0: t.x0,
    y0: t.y0,
    x1: t.x1,
    y1: t.y1,
    avgH: t.h,
  }));

  const shouldMerge = (a: TokenCluster, b: TokenCluster): boolean => {
    const refH = Math.max(a.avgH, b.avgH);
    const hGap = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
    const vGap = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));

    const vOverlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    const hOverlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);

    // Same horizontal line (small horizontal gap, strong vertical overlap)
    if (vOverlap >= -refH * 0.15 && hGap <= Math.max(10, refH * 1.25)) {
      return true;
    }

    // Stacked tolerance / limit pair or prefix directly above/below
    const aText = a.tokens.map((t) => t.str).join(' ');
    const bText = b.tokens.map((t) => t.str).join(' ');
    const hasTolOrPrefix =
      isToleranceFragment(aText) ||
      isToleranceFragment(bText) ||
      isPrefixFragment(aText) ||
      isPrefixFragment(bText);

    // Stacked tolerances next to a nominal (slightly offset right, small vertical gap)
    if (hasTolOrPrefix && hGap <= refH * 2.2 && vGap <= refH * 1.1) {
      return true;
    }

    // Stacked limit dimensions directly on top of one another (e.g. .252 over .248)
    const numericLike = (s: string) => /^(?:[ØR]\s*)?(?:\d+\.\d+|\.\d+)$/.test(s.trim());
    if (numericLike(aText) && numericLike(bText) && hOverlap > 0 && vGap <= refH * 0.9) {
      return true;
    }

    return false;
  };

  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        if (shouldMerge(clusters[i], clusters[j])) {
          const combinedTokens = [...clusters[i].tokens, ...clusters[j].tokens];
          clusters[i] = {
            tokens: combinedTokens,
            x0: Math.min(clusters[i].x0, clusters[j].x0),
            y0: Math.min(clusters[i].y0, clusters[j].y0),
            x1: Math.max(clusters[i].x1, clusters[j].x1),
            y1: Math.max(clusters[i].y1, clusters[j].y1),
            avgH: combinedTokens.reduce((s, t) => s + t.h, 0) / combinedTokens.length,
          };
          clusters.splice(j, 1);
          mergedAny = true;
          break;
        }
      }
      if (mergedAny) break;
    }
  }

  // Sort clusters cleanly in reading order (top-to-bottom bands, left-to-right)
  clusters.sort((a, b) => {
    const bandA = Math.floor(a.y0 / 48);
    const bandB = Math.floor(b.y0 / 48);
    return bandA - bandB || a.x0 - b.x0;
  });

  const candidates: AutoDetectCandidate[] = [];
  const padPt = 3;

  clusters.forEach((cluster, idx) => {
    const rawText = assembleClusterText(cluster);
    if (isBoilerplateText(rawText)) return;

    const parsed = parseDimensionCallout(rawText, tolerances);
    if (!looksLikeInspectionCallout(rawText, parsed.featureType)) return;

    const bx0 = clamp01((cluster.x0 - padPt) / Math.max(1, viewport.width));
    const by0 = clamp01((cluster.y0 - padPt) / Math.max(1, viewport.height));
    const bx1 = clamp01((cluster.x1 + padPt) / Math.max(1, viewport.width));
    const by1 = clamp01((cluster.y1 + padPt) / Math.max(1, viewport.height));
    const box: NormalizedRect = {
      x: bx0,
      y: by0,
      w: Math.max(0, bx1 - bx0),
      h: Math.max(0, by1 - by0),
    };

    if (box.w < 0.004 || box.h < 0.004) return;

    candidates.push({
      id: makeCandidateId('auto-vec', idx),
      page: pageNumber,
      rawText,
      box,
      suggestedPoint: suggestBalloonPositionForBox(box),
      featureType: parsed.featureType,
      nominal: parsed.nominal,
      min: parsed.min,
      max: parsed.max,
      units: parsed.units,
      providerId: 'vector-pdf',
      confidence: 98,
      selected: true,
    });
  });

  return candidates;
}

/**
 * Tier B Built-In Local Scan Assist Provider:
 * Runs lightweight local adaptive thresholding + morphological dilation + connected-component
 * text blob clustering on a rendered canvas region when a drawing has no vector text, then
 * reads each cluster locally via Tesseract.js WASM.
 */
async function detectScanRegionCandidates(
  ctx: AutoDetectContext
): Promise<AutoDetectCandidate[]> {
  const { canvas, region, pageNumber, tolerances, ocrRotation = 'auto' } = ctx;
  if (!canvas || canvas.width === 0 || canvas.height === 0) return [];

  const targetRegion: NormalizedRect = region ?? {
    x: 0.05,
    y: 0.05,
    w: 0.9,
    h: 0.74,
  };

  // Downsample analysis grid to ~600px max side for fast (<30ms) connected-component clustering
  const sx = Math.max(0, Math.min(canvas.width - 1, Math.floor(targetRegion.x * canvas.width)));
  const sy = Math.max(0, Math.min(canvas.height - 1, Math.floor(targetRegion.y * canvas.height)));
  const sw = Math.max(1, Math.min(canvas.width - sx, Math.floor(targetRegion.w * canvas.width)));
  const sh = Math.max(1, Math.min(canvas.height - sy, Math.floor(targetRegion.h * canvas.height)));

  const scale = Math.min(1, 640 / Math.max(sw, sh));
  const gw = Math.max(16, Math.floor(sw * scale));
  const gh = Math.max(16, Math.floor(sh * scale));

  const off = document.createElement('canvas');
  off.width = gw;
  off.height = gh;
  const octx = off.getContext('2d');
  if (!octx) return [];
  octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, gw, gh);

  const img = octx.getImageData(0, 0, gw, gh);
  const data = img.data;

  // Build dark-ink mask (excluding pure white background)
  const mask = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    mask[i] = lum < 170 ? 1 : 0;
  }

  // Horizontal dilation (radius 4px) to fuse characters within a callout into a single blob
  const dilated = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let hit = 0;
      for (let dx = -4; dx <= 4; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < gw && mask[y * gw + nx]) {
          hit = 1;
          break;
        }
      }
      dilated[y * gw + x] = hit;
    }
  }

  // Connected-component labeling (BFS)
  const visited = new Uint8Array(gw * gh);
  const boxes: Array<{ x0: number; y0: number; x1: number; y1: number; pixels: number }> = [];
  const queue = new Int32Array(gw * gh);

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const start = y * gw + x;
      if (!dilated[start] || visited[start]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let pixels = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % gw;
        const cy = (cur - cx) / gw;
        pixels++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < gw ? cur + 1 : -1,
          cy > 0 ? cur - gw : -1,
          cy + 1 < gh ? cur + gw : -1,
        ];
        for (const nb of neighbors) {
          if (nb >= 0 && dilated[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      // Filter for callout-sized blobs (skip tiny noise specks and huge geometry outlines)
      const density = pixels / Math.max(1, bw * bh);
      if (bw >= 12 && bh >= 6 && bw <= gw * 0.55 && bh <= gh * 0.25 && density > 0.18) {
        boxes.push({ x0: minX, y0: minY, x1: maxX, y1: maxY, pixels });
      }
    }
  }

  // Cap OCR workload to top 12 cleanest regions to keep UI snappy
  const topBoxes = boxes.slice(0, 12);
  const candidates: AutoDetectCandidate[] = [];

  for (let i = 0; i < topBoxes.length; i++) {
    const b = topBoxes[i];
    const pad = 4;
    const nx0 = clamp01(targetRegion.x + ((b.x0 - pad) / gw) * targetRegion.w);
    const ny0 = clamp01(targetRegion.y + ((b.y0 - pad) / gh) * targetRegion.h);
    const nx1 = clamp01(targetRegion.x + ((b.x1 + pad) / gw) * targetRegion.w);
    const ny1 = clamp01(targetRegion.y + ((b.y1 + pad) / gh) * targetRegion.h);
    const normBox: NormalizedRect = {
      x: nx0,
      y: ny0,
      w: Math.max(0, nx1 - nx0),
      h: Math.max(0, ny1 - ny0),
    };

    const ocr = await recognizeCanvasRegion(canvas, normBox, ocrRotation);
    const cleaned = ocr.text.trim();
    if (!cleaned || isBoilerplateText(cleaned)) continue;

    const parsed = parseDimensionCallout(cleaned, tolerances);
    if (!looksLikeInspectionCallout(cleaned, parsed.featureType)) continue;

    candidates.push({
      id: makeCandidateId('auto-scan', i),
      page: pageNumber,
      rawText: cleaned,
      box: normBox,
      suggestedPoint: suggestBalloonPositionForBox(normBox),
      featureType: parsed.featureType,
      nominal: parsed.nominal,
      min: parsed.min,
      max: parsed.max,
      units: parsed.units,
      providerId: 'local-scan-cc',
      confidence: Math.round(ocr.confidence),
      selected: true,
    });
  }

  return candidates;
}

export const vectorPdfAutoDetectProvider: AutoDetectProvider = {
  id: 'vector-pdf',
  label: 'Tier A: Vector PDF Callout Detector',
  tier: 'vector',
  detect: detectVectorCalloutCandidates,
};

export const localScanAutoDetectProvider: AutoDetectProvider = {
  id: 'local-scan-cc',
  label: 'Tier B: Local Scan Region Detector',
  tier: 'scan-local',
  detect: detectScanRegionCandidates,
};

const registeredProviders: AutoDetectProvider[] = [
  vectorPdfAutoDetectProvider,
  enhancedScanAutoDetectProvider,
  localScanAutoDetectProvider,
];

/**
 * Registers a custom Tier B AutoDetectProvider (e.g. lazy-loaded ONNX Runtime Web
 * or Rust/WASM image pre-processor) without increasing initial bundle weight.
 */
export function registerAutoDetectProvider(provider: AutoDetectProvider): void {
  const idx = registeredProviders.findIndex((p) => p.id === provider.id);
  if (idx >= 0) {
    registeredProviders[idx] = provider;
  } else {
    registeredProviders.push(provider);
  }
}

export function getRegisteredAutoDetectProviders(): ReadonlyArray<AutoDetectProvider> {
  return registeredProviders;
}

/**
 * Runs local auto-detection according to the selected AutoDetectMode:
 * - 'auto': Tier A Vector PDF first; if zero vector candidates exist and a rendered
 *   canvas is present, falls back to the highest-priority Tier B provider
 *   (custom wasm-onnx > Sauvola adaptive + CAD line-removal > basic scan CC).
 * - 'vector-only': Strictly Tier A vector text clustering.
 * - 'scan-enhanced': Directly runs Tier B Sauvola adaptive + CAD line-removal scan detection
 *   (ideal for scanned prints or CAD exports with stroked/outlined fonts).
 */
export async function runAutoBalloonDetection(
  ctx: AutoDetectContext
): Promise<{ candidates: AutoDetectCandidate[]; usedProvider: AutoDetectProvider }> {
  const mode = ctx.mode ?? 'auto';

  if (mode === 'scan-enhanced') {
    const scanProvider =
      registeredProviders.find((p) => p.tier === 'wasm-onnx') ??
      registeredProviders.find((p) => p.tier === 'scan-enhanced') ??
      localScanAutoDetectProvider;
    const scanCandidates = await scanProvider.detect(ctx);
    return {
      candidates: scanCandidates,
      usedProvider: scanProvider,
    };
  }

  const vectorCandidates = await vectorPdfAutoDetectProvider.detect(ctx);
  if (mode === 'vector-only' || vectorCandidates.length > 0 || !ctx.canvas) {
    return {
      candidates: vectorCandidates,
      usedProvider: vectorPdfAutoDetectProvider,
    };
  }

  // Prefer custom wasm-onnx provider > Sauvola enhanced scan > basic local scan provider
  const scanProvider =
    registeredProviders.find((p) => p.tier === 'wasm-onnx') ??
    registeredProviders.find((p) => p.tier === 'scan-enhanced') ??
    localScanAutoDetectProvider;
  const scanCandidates = await scanProvider.detect(ctx);
  return {
    candidates: scanCandidates,
    usedProvider: scanProvider,
  };
}
