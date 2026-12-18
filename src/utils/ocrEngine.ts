import type { Worker } from 'tesseract.js';
import type { NormalizedRect, OcrRotation } from '../types';

let workerPromise: Promise<Worker> | null = null;

/**
 * Lazily initializes a single reusable Tesseract.js Web Worker on-demand.
 * Never invoked when PDF vector text extraction succeeds.
 */
async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_char_whitelist:
          '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-/±°Ø∅⌀()[]×: ',
      });
      return worker;
    })();
  }
  return workerPromise;
}

/**
 * Computes an Otsu binarization threshold on grayscale luminance histogram
 * so faint scanned blueprints become crisp high-contrast black-on-white.
 */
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

/**
 * Crops a normalized region from the rendered drawing canvas, applies 2.5x
 * upscaling, optional 0°/90°/270° rotation, white margin padding, and Otsu
 * binarization to maximize Tesseract accuracy on technical callouts.
 */
function prepareOcrCanvas(
  sourceCanvas: HTMLCanvasElement,
  box: NormalizedRect,
  rotation: OcrRotation
): HTMLCanvasElement {
  const sx = Math.max(0, Math.floor(box.x * sourceCanvas.width));
  const sy = Math.max(0, Math.floor(box.y * sourceCanvas.height));
  const sw = Math.max(2, Math.min(sourceCanvas.width - sx, Math.ceil(box.w * sourceCanvas.width)));
  const sh = Math.max(2, Math.min(sourceCanvas.height - sy, Math.ceil(box.h * sourceCanvas.height)));

  const upscale = 2.5;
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

  // Grayscale + Otsu contrast binarization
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
}

export async function recognizeCanvasRegion(
  sourceCanvas: HTMLCanvasElement,
  box: NormalizedRect,
  rotation: OcrRotation
): Promise<OcrResult> {
  const prepared = prepareOcrCanvas(sourceCanvas, box, rotation);
  const worker = await getOcrWorker();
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
  };
}

export async function terminateOcrWorker(): Promise<void> {
  if (workerPromise) {
    const w = await workerPromise;
    await w.terminate();
    workerPromise = null;
  }
}
