import type { Worker } from 'tesseract.js';
import type { NormalizedRect, OcrRotation } from '../types';

let workerPromise: Promise<Worker> | null = null;

/**
 * Resolves the self-hosted `./ocr/` directory relative to the current app URL so
 * both root deployments and GitHub Pages `/<repo>/` subpaths load worker, WASM
 * core, and `eng.traineddata.gz` 100% locally with zero external CDN requests.
 */
export function resolveLocalOcrPaths(baseHref?: string): {
  workerPath: string;
  corePath: string;
  langPath: string;
} {
  const originBase =
    baseHref ??
    (typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
  const ocrDirUrl = new URL('./ocr/', originBase).href.replace(/\/$/, '');
  return {
    workerPath: `${ocrDirUrl}/worker.min.js`,
    corePath: ocrDirUrl,
    langPath: ocrDirUrl,
  };
}

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const { workerPath, corePath, langPath } = resolveLocalOcrPaths();
      const worker = await createWorker('eng', 1, {
        workerPath,
        corePath,
        langPath,
        workerBlobURL: false,
        gzip: true,
      });
      await worker.setParameters({
        tessedit_char_whitelist:
          '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-/±°Ø∅⌀()[]×,: ',
      });
      return worker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

function computeOtsuThreshold(gray: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    hist[gray[i]]++;
  }
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 160;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

function prepareOcrCanvas(
  sourceCanvas: HTMLCanvasElement,
  box: NormalizedRect,
  rotation: 0 | 90 | 270
): HTMLCanvasElement {
  const sx = Math.max(0, Math.floor(box.x * sourceCanvas.width));
  const sy = Math.max(0, Math.floor(box.y * sourceCanvas.height));
  const sw = Math.max(2, Math.min(sourceCanvas.width - sx, Math.ceil(box.w * sourceCanvas.width)));
  const sh = Math.max(2, Math.min(sourceCanvas.height - sy, Math.ceil(box.h * sourceCanvas.height)));

  // Keep full 2.5x upscaling for normal callouts while capping huge accidental crops to avoid OOM
  const upscale = Math.min(2.5, 2400 / Math.max(1, sw, sh));
  const pad = 20;
  const scaledW = Math.max(4, Math.round(sw * upscale));
  const scaledH = Math.max(4, Math.round(sh * upscale));

  const rotated90or270 = rotation === 90 || rotation === 270;
  const outW = (rotated90or270 ? scaledH : scaledW) + pad * 2;
  const outH = (rotated90or270 ? scaledW : scaledH) + pad * 2;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to create OCR preprocessing canvas.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  if (rotation === 90) {
    ctx.rotate(Math.PI / 2);
  } else if (rotation === 270) {
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(
    sourceCanvas,
    sx,
    sy,
    sw,
    sh,
    -scaledW / 2,
    -scaledH / 2,
    scaledW,
    scaledH
  );
  ctx.restore();

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;
  const gray = new Uint8ClampedArray(outW * outH);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  const threshold = computeOtsuThreshold(gray);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = gray[p] < threshold ? 0 : 255;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);

  return outCanvas;
}

export interface OcrResult {
  text: string;
  confidence: number;
  usedRotation: 0 | 90 | 270;
}

async function runSingleOcrPass(
  worker: Worker,
  sourceCanvas: HTMLCanvasElement,
  box: NormalizedRect,
  rotation: 0 | 90 | 270
): Promise<OcrResult> {
  const prepared = prepareOcrCanvas(sourceCanvas, box, rotation);
  const { data } = await worker.recognize(prepared);
  const cleaned = (data.text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();

  return {
    text: cleaned,
    confidence: data.confidence ?? 0,
    usedRotation: rotation,
  };
}

/**
 * Recognizes text inside a normalized box on the rendered drawing canvas.
 * In 'auto' mode, tall narrow boxes (h > w * 1.4) automatically evaluate both
 * 270° (standard ASME upward-reading vertical text) and 90°, keeping the
 * higher-confidence result.
 */
export async function recognizeCanvasRegion(
  sourceCanvas: HTMLCanvasElement,
  box: NormalizedRect,
  rotation: OcrRotation
): Promise<OcrResult> {
  const worker = await getOcrWorker();

  if (rotation !== 'auto') {
    return runSingleOcrPass(worker, sourceCanvas, box, rotation);
  }

  const pixelW = Math.max(1, box.w * sourceCanvas.width);
  const pixelH = Math.max(1, box.h * sourceCanvas.height);

  if (pixelH > pixelW * 1.4) {
    // Tall vertical dimension: compare ASME standard 270° vs 90°
    const res270 = await runSingleOcrPass(worker, sourceCanvas, box, 270);
    const res90 = await runSingleOcrPass(worker, sourceCanvas, box, 90);

    // Prefer non-empty text; break ties by confidence (with slight preference for ASME 270°)
    if (res270.text && !res90.text) return res270;
    if (res90.text && !res270.text) return res90;
    return res90.confidence > res270.confidence + 3 ? res90 : res270;
  }

  return runSingleOcrPass(worker, sourceCanvas, box, 0);
}

export async function terminateOcrWorker(): Promise<void> {
  const pending = workerPromise;
  workerPromise = null;
  if (pending) {
    try {
      const w = await pending;
      await w.terminate();
    } catch {
      // Ignore termination errors on already-failed workers
    }
  }
}
