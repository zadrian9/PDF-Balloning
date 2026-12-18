import type { AutoDetectCandidate, NormalizedRect } from '../types';
import { clamp01, suggestBalloonPositionForBox } from './coordinateMath';
import { parseDimensionCallout } from './dimensionParser';
import { recognizeCanvasRegion } from './ocrEngine';
import type { AutoDetectContext, AutoDetectProvider } from './autoBalloon';

export interface DetectedPixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pixels: number;
}

/**
 * O(1)-per-pixel Integral-Image Sauvola Adaptive Binarization.
 * Handles uneven blueprint lighting, gray paper scans, and scanner shadows
 * without losing faint dimension text.
 * Returns a binary ink mask (1 = dark ink, 0 = background).
 */
export function computeSauvolaMask(
  gray: Uint8Array,
  width: number,
  height: number,
  windowRadius = 10,
  k = 0.22,
  dynamicRange = 128
): Uint8Array {
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  const integralSq = new Float64Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    let rowSq = 0;
    const rowOffset = y * width;
    const prevIntOffset = y * stride;
    const curIntOffset = (y + 1) * stride;

    for (let x = 0; x < width; x++) {
      const val = gray[rowOffset + x];
      rowSum += val;
      rowSq += val * val;
      integral[curIntOffset + x + 1] = integral[prevIntOffset + x + 1] + rowSum;
      integralSq[curIntOffset + x + 1] = integralSq[prevIntOffset + x + 1] + rowSq;
    }
  }

  const mask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - windowRadius);
    const y1 = Math.min(height - 1, y + windowRadius);
    const topOff = y0 * stride;
    const botOff = (y1 + 1) * stride;

    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - windowRadius);
      const x1 = Math.min(width - 1, x + windowRadius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);

      const sum =
        integral[botOff + x1 + 1] -
        integral[topOff + x1 + 1] -
        integral[botOff + x0] +
        integral[topOff + x0];
      const sumSq =
        integralSq[botOff + x1 + 1] -
        integralSq[topOff + x1 + 1] -
        integralSq[botOff + x0] +
        integralSq[topOff + x0];

      const mean = sum / area;
      const variance = Math.max(0, sumSq / area - mean * mean);
      const stdDev = Math.sqrt(variance);
      const threshold = mean * (1 + k * (stdDev / dynamicRange - 1));

      const px = gray[y * width + x];
      // Require both local contrast against Sauvola threshold and genuine darkness (< 215)
      mask[y * width + x] = px < threshold && px < 215 ? 1 : 0;
    }
  }

  return mask;
}

/**
 * Morphological run-length CAD line removal.
 * Strips long contiguous horizontal and vertical ink runs (part geometry,
 * border frames, extension lines, long dimension lines) while leaving short
 * alphanumeric character strokes intact.
 */
export function stripLongCadLines(
  mask: Uint8Array,
  width: number,
  height: number,
  minLineRun = 26
): Uint8Array {
  const linePixels = new Uint8Array(width * height);

  // 1. Detect horizontal lines
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let runStart = -1;
    for (let x = 0; x <= width; x++) {
      const isInk = x < width && mask[rowOff + x] === 1;
      if (isInk) {
        if (runStart === -1) runStart = x;
      } else if (runStart !== -1) {
        if (x - runStart >= minLineRun) {
          for (let rx = runStart; rx < x; rx++) {
            linePixels[rowOff + rx] = 1;
          }
        }
        runStart = -1;
      }
    }
  }

  // 2. Detect vertical lines
  for (let x = 0; x < width; x++) {
    let runStart = -1;
    for (let y = 0; y <= height; y++) {
      const isInk = y < height && mask[y * width + x] === 1;
      if (isInk) {
        if (runStart === -1) runStart = y;
      } else if (runStart !== -1) {
        if (y - runStart >= minLineRun) {
          for (let ry = runStart; ry < y; ry++) {
            linePixels[ry * width + x] = 1;
          }
        }
        runStart = -1;
      }
    }
  }

  const cleaned = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    cleaned[i] = mask[i] === 1 && linePixels[i] === 0 ? 1 : 0;
  }
  return cleaned;
}

/**
 * Dilates remaining character ink strokes horizontally and extracts callout-sized
 * connected-component text boxes, merging stacked tolerances into single regions.
 */
export function extractTextRegionsFromMask(
  mask: Uint8Array,
  width: number,
  height: number
): DetectedPixelBox[] {
  const dilated = new Uint8Array(width * height);

  // Horizontal dilation (radius 4) + subtle vertical dilation (radius 1)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      const yMin = Math.max(0, y - 1);
      const yMax = Math.min(height - 1, y + 1);
      const xMin = Math.max(0, x - 4);
      const xMax = Math.min(width - 1, x + 4);
      for (let ny = yMin; ny <= yMax; ny++) {
        const off = ny * width;
        for (let nx = xMin; nx <= xMax; nx++) {
          dilated[off + nx] = 1;
        }
      }
    }
  }

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const rawBoxes: DetectedPixelBox[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x;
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
        const cx = cur % width;
        const cy = (cur - cx) / width;
        pixels++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0 && dilated[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          queue[tail++] = cur - 1;
        }
        if (cx + 1 < width && dilated[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          queue[tail++] = cur + 1;
        }
        if (cy > 0 && dilated[cur - width] && !visited[cur - width]) {
          visited[cur - width] = 1;
          queue[tail++] = cur - width;
        }
        if (cy + 1 < height && dilated[cur + width] && !visited[cur + width]) {
          visited[cur + width] = 1;
          queue[tail++] = cur + width;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const density = pixels / Math.max(1, bw * bh);
      // Skip tiny noise specks and huge leftover geometry shapes
      if (bw >= 10 && bh >= 5 && bw <= width * 0.5 && bh <= height * 0.22 && density >= 0.16) {
        rawBoxes.push({ x0: minX, y0: minY, x1: maxX, y1: maxY, pixels });
      }
    }
  }

  // Merge vertically stacked adjacent boxes (e.g. stacked +tol / -tol next to nominal)
  const merged = [...rawBoxes];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const a = merged[i];
        const b = merged[j];
        const hGap = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
        const vGap = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));
        const maxH = Math.max(a.y1 - a.y0, b.y1 - b.y0);
        if (hGap <= 10 && vGap <= Math.max(6, maxH * 0.65)) {
          merged[i] = {
            x0: Math.min(a.x0, b.x0),
            y0: Math.min(a.y0, b.y0),
            x1: Math.max(a.x1, b.x1),
            y1: Math.max(a.y1, b.y1),
            pixels: a.pixels + b.pixels,
          };
          merged.splice(j, 1);
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  // Reading order sort (bands of 36px top-to-bottom, left-to-right)
  merged.sort((a, b) => Math.floor(a.y0 / 36) - Math.floor(b.y0 / 36) || a.x0 - b.x0);
  return merged;
}

const SCAN_BOILERPLATE = [
  /UNLESS\s+OTHERWISE/i,
  /DIMENSIONS?\s+ARE\s+IN/i,
  /\bPART\s*NO/i,
  /\bMATERIAL\s*:/i,
  /\bSHEET\s+\d+\s+OF\s+\d+/i,
  /\bDRAWN\s+BY/i,
  /\bPROPRIETARY/i,
];

function isScanCallout(text: string, featureType: string): boolean {
  const s = text.trim();
  if (!s || s.length < 2) return false;
  if (SCAN_BOILERPLATE.some((re) => re.test(s))) return false;
  if (featureType !== 'Note') return true;
  if (/^NOTE\s*\d*\s*[:.-]/i.test(s)) return true;
  return /\d+\.\d+|\.\d+/.test(s);
}

/**
 * Tier B Enhanced Local Scan Detector:
 * Runs O(1) integral-image Sauvola adaptive thresholding + morphological CAD line removal
 * + connected-component text clustering, then recognizes each clean text island locally
 * via Tesseract.js WASM (with automatic 0°/90°/270° orientation).
 */
export async function detectSauvolaScanCandidates(
  ctx: AutoDetectContext
): Promise<AutoDetectCandidate[]> {
  const { canvas, region, pageNumber, tolerances, ocrRotation = 'auto' } = ctx;
  if (!canvas || canvas.width === 0 || canvas.height === 0) return [];

  const targetRegion: NormalizedRect = region ?? {
    x: 0.045,
    y: 0.045,
    w: 0.91,
    h: 0.74,
  };

  const sx = Math.max(0, Math.min(canvas.width - 1, Math.floor(targetRegion.x * canvas.width)));
  const sy = Math.max(0, Math.min(canvas.height - 1, Math.floor(targetRegion.y * canvas.height)));
  const sw = Math.max(1, Math.min(canvas.width - sx, Math.floor(targetRegion.w * canvas.width)));
  const sh = Math.max(1, Math.min(canvas.height - sy, Math.floor(targetRegion.h * canvas.height)));

  const scale = Math.min(1, 800 / Math.max(sw, sh));
  const gw = Math.max(24, Math.floor(sw * scale));
  const gh = Math.max(24, Math.floor(sh * scale));

  const off = document.createElement('canvas');
  off.width = gw;
  off.height = gh;
  const octx = off.getContext('2d');
  if (!octx) return [];
  octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, gw, gh);

  const img = octx.getImageData(0, 0, gw, gh);
  const rgba = img.data;
  const gray = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    gray[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
  }

  const sauvolaMask = computeSauvolaMask(gray, gw, gh, 10, 0.22);
  const textOnlyMask = stripLongCadLines(sauvolaMask, gw, gh, Math.max(22, Math.round(Math.min(gw, gh) * 0.045)));
  const regions = extractTextRegionsFromMask(textOnlyMask, gw, gh).slice(0, 16);

  const candidates: AutoDetectCandidate[] = [];
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    const pad = 4;
    const nx0 = clamp01(targetRegion.x + ((r.x0 - pad) / gw) * targetRegion.w);
    const ny0 = clamp01(targetRegion.y + ((r.y0 - pad) / gh) * targetRegion.h);
    const nx1 = clamp01(targetRegion.x + ((r.x1 + pad) / gw) * targetRegion.w);
    const ny1 = clamp01(targetRegion.y + ((r.y1 + pad) / gh) * targetRegion.h);
    const normBox: NormalizedRect = {
      x: nx0,
      y: ny0,
      w: Math.max(0, nx1 - nx0),
      h: Math.max(0, ny1 - ny0),
    };

    const ocr = await recognizeCanvasRegion(canvas, normBox, ocrRotation);
    const cleaned = ocr.text.trim();
    if (!cleaned) continue;

    const parsed = parseDimensionCallout(cleaned, tolerances);
    if (!isScanCallout(cleaned, parsed.featureType)) continue;

    candidates.push({
      id: `auto-sauvola-${Date.now()}-${i}`,
      page: pageNumber,
      rawText: cleaned,
      box: normBox,
      suggestedPoint: suggestBalloonPositionForBox(normBox),
      featureType: parsed.featureType,
      nominal: parsed.nominal,
      min: parsed.min,
      max: parsed.max,
      units: parsed.units,
      providerId: 'sauvola-scan',
      confidence: Math.round(ocr.confidence),
      selected: true,
    });
  }

  return candidates;
}

export const enhancedScanAutoDetectProvider: AutoDetectProvider = {
  id: 'sauvola-scan',
  label: 'Tier B: Sauvola Adaptive + Line-Removal Scan Detector',
  tier: 'scan-enhanced',
  detect: detectSauvolaScanCandidates,
};
