import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { NormalizedRect } from '../types';
import { normalizeRotation } from './coordinateMath';

// Bundle-safe relative worker URL (works cleanly on GitHub Pages /<repo>/ subpaths
// and includes Mozilla legacy polyfills for full cross-browser compatibility).
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export type PdfDocumentProxy = pdfjsLib.PDFDocumentProxy;

export interface RenderCancelToken {
  cancelled: boolean;
  cancel?: () => void;
}

export interface RenderedPageMetrics {
  cssWidth: number;
  cssHeight: number;
  pdfWidth: number;
  pdfHeight: number;
  rotation: 0 | 90 | 180 | 270;
  scale: number;
  effectiveDpr: number;
}

const MAX_CANVAS_SIDE = 8192;
const MAX_CANVAS_AREA = 32_000_000;

interface ActiveCanvasRender {
  task: pdfjsLib.RenderTask | null;
  done: Promise<void>;
}

// Tracks the in-flight PDF.js RenderTask per <canvas> so React 19 StrictMode
// double-effects or rapid zoom/page changes never collide on the same canvas.
const activeCanvasRenders = new WeakMap<HTMLCanvasElement, ActiveCanvasRender>();

/**
 * Loads a PDF document from untouched bytes.
 * CRITICAL: Always passes a cloned slice so PDF.js's worker transfer never
 * detaches originalBytes needed for pdf-lib export and revision handling.
 */
export async function loadPdfDocument(originalBytes: Uint8Array): Promise<PdfDocumentProxy> {
  const cloned = originalBytes.slice();
  const loadingTask = pdfjsLib.getDocument({
    data: cloned,
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

/**
 * Safely releases cached pages, operator lists, and worker transport memory
 * when a PDF document is replaced or closed.
 */
export async function disposePdfDocument(doc: PdfDocumentProxy | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    const maybeDestroy = (doc as unknown as { destroy?: () => Promise<void> }).destroy;
    if (typeof maybeDestroy === 'function') {
      await maybeDestroy.call(doc);
    } else {
      await doc.cleanup();
    }
  } catch {
    // Ignore disposal errors on already-terminated workers
  }
}

/**
 * Wraps a raster image file (PNG, JPG, WebP, etc.) into a 1-page PDF via pdf-lib
 * so the entire viewing, zone, and vector PDF export pipeline remains unified.
 */
export async function wrapImageFileAsPdf(file: File): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const mime = file.type.toLowerCase();
  const rawBytes = new Uint8Array(await file.arrayBuffer());

  const rasterizeToPngBytes = async (): Promise<Uint8Array> => {
    const bitmap = await createImageBitmap(file);
    try {
      const offscreen = document.createElement('canvas');
      offscreen.width = bitmap.width;
      offscreen.height = bitmap.height;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Unable to initialize canvas for raster conversion.');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, offscreen.width, offscreen.height);
      ctx.drawImage(bitmap, 0, 0);
      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        offscreen.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode raster image as PNG.'));
        }, 'image/png');
      });
      return new Uint8Array(await pngBlob.arrayBuffer());
    } finally {
      bitmap.close();
    }
  };

  let embeddedImage;
  if (mime === 'image/png') {
    try {
      embeddedImage = await pdfDoc.embedPng(rawBytes);
    } catch {
      embeddedImage = await pdfDoc.embedPng(await rasterizeToPngBytes());
    }
  } else if (mime === 'image/jpeg' || mime === 'image/jpg') {
    try {
      embeddedImage = await pdfDoc.embedJpg(rawBytes);
    } catch {
      embeddedImage = await pdfDoc.embedPng(await rasterizeToPngBytes());
    }
  } else {
    embeddedImage = await pdfDoc.embedPng(await rasterizeToPngBytes());
  }

  // Scale to reasonable PDF points (assume ~150 DPI for typical scans, keeping aspect ratio)
  const scaleFactor = embeddedImage.width > 1600 ? 72 / 150 : 1;
  const pageWidth = Math.max(72, embeddedImage.width * scaleFactor);
  const pageHeight = Math.max(72, embeddedImage.height * scaleFactor);

  const page = pdfDoc.addPage([pageWidth, pageHeight]);
  page.drawImage(embeddedImage, {
    x: 0,
    y: 0,
    width: pageWidth,
    height: pageHeight,
  });

  return pdfDoc.save();
}

/**
 * Rotates a single 1-indexed sheet inside a PDF by +90° (CW) or -90° (CCW) via pdf-lib,
 * updating the page's native /Rotate dictionary so viewing, thumbnails, OCR, and vector
 * PDF exports remain 100% consistent.
 */
export async function rotatePdfPageBytes(
  originalBytes: Uint8Array,
  pageNumber: number,
  deltaDeg: 90 | -90
): Promise<{ bytes: Uint8Array; nextRotation: 0 | 90 | 180 | 270 }> {
  const pdfDoc = await PDFDocument.load(originalBytes.slice());
  const pages = pdfDoc.getPages();
  const idx = Math.max(0, Math.min(pages.length - 1, pageNumber - 1));
  const page = pages[idx];
  const currentRot = normalizeRotation(page.getRotation().angle);
  const nextRotation = normalizeRotation(currentRot + deltaDeg);
  page.setRotation(degrees(nextRotation));
  const bytes = await pdfDoc.save();
  return { bytes, nextRotation };
}

/**
 * Renders a PDF page into a <canvas> with DPR clamping so large-format D/E-size
 * drawings never exceed browser canvas dimension limits, and strictly serializes
 * per-canvas render tasks with proper cancellation.
 */
export async function renderPdfPageToCanvas(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  zoom: number,
  canvas: HTMLCanvasElement,
  cancelToken?: RenderCancelToken
): Promise<RenderedPageMetrics | null> {
  // Cancel and wait for any previous render on this canvas to release PDF.js lock
  const prev = activeCanvasRenders.get(canvas);
  if (prev) {
    prev.task?.cancel();
    await prev.done;
  }

  if (cancelToken?.cancelled) return null;

  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const entry: ActiveCanvasRender = { task: null, done };
  activeCanvasRenders.set(canvas, entry);

  try {
    const page = await pdfDoc.getPage(pageNumber);
    if (cancelToken?.cancelled) return null;

    const baseViewport = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: zoom });
    const rotation = normalizeRotation(page.rotate);

    const cssWidth = viewport.width;
    const cssHeight = viewport.height;

    const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const maxDprBySide = Math.min(
      MAX_CANVAS_SIDE / Math.max(1, cssWidth),
      MAX_CANVAS_SIDE / Math.max(1, cssHeight)
    );
    const maxDprByArea = Math.sqrt(MAX_CANVAS_AREA / Math.max(1, cssWidth * cssHeight));
    const effectiveDpr = Math.max(0.5, Math.min(deviceDpr, maxDprBySide, maxDprByArea));

    const backingWidth = Math.max(1, Math.floor(cssWidth * effectiveDpr));
    const backingHeight = Math.max(1, Math.floor(cssHeight * effectiveDpr));

    canvas.width = backingWidth;
    canvas.height = backingHeight;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    const renderTask = page.render({
      canvas,
      viewport,
      background: '#FFFFFF',
      transform: effectiveDpr !== 1 ? [effectiveDpr, 0, 0, effectiveDpr, 0, 0] : undefined,
    });

    entry.task = renderTask;
    if (cancelToken) {
      cancelToken.cancel = () => renderTask.cancel();
    }

    try {
      await renderTask.promise;
    } catch (err: unknown) {
      const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      if (name === 'RenderingCancelledException' || cancelToken?.cancelled) {
        return null;
      }
      throw err;
    }

    if (cancelToken?.cancelled) return null;

    return {
      cssWidth,
      cssHeight,
      pdfWidth: baseViewport.width,
      pdfHeight: baseViewport.height,
      rotation,
      scale: zoom,
      effectiveDpr,
    };
  } finally {
    if (activeCanvasRenders.get(canvas) === entry) {
      activeCanvasRenders.delete(canvas);
    }
    resolveDone();
  }
}

interface PositionedToken {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Extracts PDF vector text items intersecting a normalized capture box.
 * Groups items into horizontal lines (within ~6pt vertical threshold), sorts
 * top-to-bottom then left-to-right. Returns empty string if no vector text exists.
 */
export async function extractVectorTextInBox(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  box: NormalizedRect
): Promise<string> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const boxMinX = box.x * viewport.width;
  const boxMaxX = (box.x + box.w) * viewport.width;
  const boxMinY = box.y * viewport.height;
  const boxMaxY = (box.y + box.h) * viewport.height;

  const tokens: PositionedToken[] = [];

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
      x0 = tx[4] - fontHeight * 0.85;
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

    // Intersect token bounds with capture box (small 1.5pt generosity for tight selections)
    const pad = 1.5;
    const overlaps =
      x1 >= boxMinX - pad &&
      x0 <= boxMaxX + pad &&
      y1 >= boxMinY - pad &&
      y0 <= boxMaxY + pad;

    if (overlaps) {
      tokens.push({
        str: item.str,
        x: x0,
        y: y0,
        w,
        h,
      });
    }
  }

  if (tokens.length === 0) return '';

  // Sort top-to-bottom first, then cluster into lines within ~6pt
  tokens.sort((a, b) => a.y - b.y || a.x - b.x);

  const lines: PositionedToken[][] = [];
  for (const tok of tokens) {
    const line = lines.find((group) => {
      const avgY = group.reduce((sum, item) => sum + item.y, 0) / group.length;
      const threshold = Math.max(6, tok.h * 0.55);
      return Math.abs(tok.y - avgY) <= threshold;
    });
    if (line) {
      line.push(tok);
    } else {
      lines.push([tok]);
    }
  }

  const lineStrings = lines
    .map((line) => {
      line.sort((a, b) => a.x - b.x);
      let out = '';
      for (let i = 0; i < line.length; i++) {
        const cur = line[i];
        if (i > 0) {
          const prev = line[i - 1];
          const gap = cur.x - (prev.x + prev.w);
          const needsSpace = gap > Math.max(1.5, cur.h * 0.16) && !out.endsWith(' ') && !cur.str.startsWith(' ');
          if (needsSpace) out += ' ';
        }
        out += cur.str;
      }
      return out.trim();
    })
    .filter(Boolean);

  return lineStrings.join('\n').trim();
}

/**
 * Extracts all vector text from a page (used for auto-detecting drawing units).
 */
export async function extractFullPageVectorText(
  pdfDoc: PdfDocumentProxy,
  pageNumber = 1
): Promise<string> {
  const page = await pdfDoc.getPage(pageNumber);
  const textContent = await page.getTextContent();
  const parts: string[] = [];
  for (const item of textContent.items) {
    if ('str' in item && item.str.trim()) {
      parts.push(item.str);
    }
  }
  return parts.join(' ');
}

/**
 * Synthesizes a realistic 2-sheet CAD vector technical print locally via pdf-lib
 * so engineers can verify vector text capture, tolerance parsing, multi-page nav,
 * and 0° / 90° rotated PDF export immediately with zero external files.
 */
export async function generateSampleEngineeringPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Sheet 1: Standard ANSI B Landscape (11x17 ratio -> 1224 x 792 pts, 0° rotation)
  const w1 = 1224;
  const h1 = 792;
  const p1 = pdfDoc.addPage([w1, h1]);

  const drawBorderAndZones = (
    page: typeof p1,
    pw: number,
    ph: number,
    sheetLabel: string,
    unitsNote: string
  ) => {
    const m = 28;
    page.drawRectangle({
      x: m,
      y: m,
      width: pw - m * 2,
      height: ph - m * 2,
      borderColor: rgb(0.15, 0.18, 0.22),
      borderWidth: 1.5,
    });
    const cols = ['8', '7', '6', '5', '4', '3', '2', '1'];
    const rows = ['D', 'C', 'B', 'A'];
    const cw = (pw - m * 2) / cols.length;
    const rh = (ph - m * 2) / rows.length;
    cols.forEach((c, idx) => {
      const cx = m + idx * cw + cw / 2 - 3;
      page.drawText(c, { x: cx, y: ph - 19, size: 9, font: fontBold, color: rgb(0.25, 0.28, 0.32) });
      page.drawText(c, { x: cx, y: 11, size: 9, font: fontBold, color: rgb(0.25, 0.28, 0.32) });
    });
    rows.forEach((r, idx) => {
      const cy = ph - m - idx * rh - rh / 2 - 3;
      page.drawText(r, { x: 11, y: cy, size: 9, font: fontBold, color: rgb(0.25, 0.28, 0.32) });
      page.drawText(r, { x: pw - 19, y: cy, size: 9, font: fontBold, color: rgb(0.25, 0.28, 0.32) });
    });

    // Title block (bottom right)
    const tbW = 350;
    const tbH = 120;
    const tbX = pw - m - tbW;
    const tbY = m;
    page.drawRectangle({
      x: tbX,
      y: tbY,
      width: tbW,
      height: tbH,
      borderColor: rgb(0.15, 0.18, 0.22),
      borderWidth: 1.2,
      color: rgb(0.985, 0.99, 0.995),
    });
    page.drawLine({
      start: { x: tbX, y: tbY + 62 },
      end: { x: tbX + tbW, y: tbY + 62 },
      thickness: 0.8,
      color: rgb(0.2, 0.22, 0.26),
    });
    page.drawText('UNLESS OTHERWISE SPECIFIED:', {
      x: tbX + 10,
      y: tbY + 102,
      size: 7.5,
      font: fontBold,
      color: rgb(0.15, 0.18, 0.22),
    });
    page.drawText(unitsNote, {
      x: tbX + 10,
      y: tbY + 90,
      size: 7.5,
      font,
      color: rgb(0.15, 0.18, 0.22),
    });
    page.drawText('TOLERANCES: .XX +/-.01   .XXX +/-.005   ANGLES +/-0.5 DEG', {
      x: tbX + 10,
      y: tbY + 76,
      size: 7.5,
      font,
      color: rgb(0.15, 0.18, 0.22),
    });
    page.drawText('PART NO: PB-4420-REV-C   ACTUATOR MOUNTING BRACKET', {
      x: tbX + 10,
      y: tbY + 42,
      size: 9.5,
      font: fontBold,
      color: rgb(0.1, 0.12, 0.16),
    });
    page.drawText(`MATERIAL: 7075-T651 AL  |  ASME Y14.5-2018  |  ${sheetLabel}`, {
      x: tbX + 10,
      y: tbY + 20,
      size: 8,
      font,
      color: rgb(0.25, 0.28, 0.34),
    });
  };

  drawBorderAndZones(p1, w1, h1, 'SHEET 1 OF 2', 'DIMENSIONS ARE IN INCHES');

  // Front view machined plate geometry
  const partX = 190;
  const partY = 260;
  const partW = 460;
  const partH = 260;
  p1.drawRectangle({
    x: partX,
    y: partY,
    width: partW,
    height: partH,
    borderColor: rgb(0.08, 0.1, 0.14),
    borderWidth: 2,
  });

  // Center bore
  p1.drawCircle({
    x: partX + partW / 2,
    y: partY + partH / 2,
    size: 56,
    borderColor: rgb(0.08, 0.1, 0.14),
    borderWidth: 1.8,
  });

  // 4 mounting holes
  const holeOffsets = [
    [55, 50],
    [partW - 55, 50],
    [55, partH - 50],
    [partW - 55, partH - 50],
  ];
  for (const [hx, hy] of holeOffsets) {
    p1.drawCircle({
      x: partX + hx,
      y: partY + hy,
      size: 14,
      borderColor: rgb(0.08, 0.1, 0.14),
      borderWidth: 1.4,
    });
  }

  // Side view
  p1.drawRectangle({
    x: 780,
    y: 260,
    width: 110,
    height: 260,
    borderColor: rgb(0.08, 0.1, 0.14),
    borderWidth: 2,
  });

  // Clean vector dimension callouts on Sheet 1
  const calloutColor = rgb(0.05, 0.08, 0.12);
  p1.drawText('4.500 +/-.005', { x: 375, y: 560, size: 15, font, color: calloutColor });
  p1.drawText('2.250', { x: 88, y: 390, size: 15, font, color: calloutColor });
  p1.drawText('4X DIA .250 +.002/-.001', { x: 165, y: 635, size: 14, font, color: calloutColor });
  p1.drawText('DIA 1.124 - 1.128', { x: 430, y: 195, size: 14, font, color: calloutColor });
  p1.drawText('.750 +/-.002', { x: 785, y: 560, size: 14, font, color: calloutColor });
  p1.drawText('45 DEG +/- 0.5 DEG', { x: 790, y: 195, size: 14, font, color: calloutColor });
  p1.drawText('R.125', { x: 675, y: 505, size: 14, font, color: calloutColor });
  p1.drawText('2X 1/4-20 UNC-2B THRU', { x: 920, y: 390, size: 13, font, color: calloutColor });
  p1.drawText('NOTE 1: BREAK ALL SHARP EDGES .005-.015 MAX', {
    x: 68,
    y: 95,
    size: 11,
    font,
    color: calloutColor,
  });

  // Sheet 2: Intentionally 90°-rotated page to test rotation-aware export!
  const p2 = pdfDoc.addPage([792, 1224]);
  p2.setRotation(degrees(90));
  p2.drawRectangle({
    x: 36,
    y: 36,
    width: 720,
    height: 1152,
    borderColor: rgb(0.15, 0.18, 0.22),
    borderWidth: 1.5,
  });
  p2.drawRectangle({
    x: 220,
    y: 340,
    width: 320,
    height: 480,
    borderColor: rgb(0.08, 0.1, 0.14),
    borderWidth: 2,
  });
  p2.drawText('SHEET 2 DETAIL (90 DEG ROTATED PAGE)', {
    x: 110,
    y: 260,
    size: 15,
    font: fontBold,
    color: calloutColor,
    rotate: degrees(90),
  });
  p2.drawText('1.875 +/-.003', {
    x: 185,
    y: 520,
    size: 15,
    font,
    color: calloutColor,
    rotate: degrees(90),
  });
  p2.drawText('DIA .500 +.001/-.000', {
    x: 590,
    y: 500,
    size: 15,
    font,
    color: calloutColor,
    rotate: degrees(90),
  });

  return pdfDoc.save();
}
