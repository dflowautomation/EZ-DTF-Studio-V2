import { trace, type ProgressPhase, type TraceOptions } from '@pixagram/vtracer';
import { cloneCanvas } from './prepEngine';

export type VectorizerMode = 'basic' | 'premium';
export type VectorTracePreset = VectorizerMode | 'upscale-graphic';

export interface VectorizeProgress {
  phase: 'prepare' | 'trace' | 'rasterize';
  pct: number;
}

export interface VectorizeOptions {
  mode: VectorizerMode;
  mask?: Uint8Array | null;
  replaceBehind: boolean;
  signal?: AbortSignal;
  onProgress?: (p: VectorizeProgress) => void;
}

export interface VectorizeResult {
  canvas: HTMLCanvasElement;
  svgCode: string;
  isPartialSelection: boolean;
  svgByteSize: number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Vectorization cancelled.', 'AbortError');
  }
}

/** Browser-pure SVG sanitizer stripping scripts, event handlers, and external script URIs. */
export function sanitizeSvg(rawSvg: string): string {
  if (!rawSvg) return '';
  let svg = rawSvg.trim();
  const svgStart = svg.indexOf('<svg');
  const svgEnd = svg.lastIndexOf('</svg>');
  if (svgStart !== -1 && svgEnd !== -1) {
    svg = svg.slice(svgStart, svgEnd + 6);
  }
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/data:text\/html/gi, '');

  if (!svg.includes('xmlns="http://www.w3.org/2000/svg"')) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

/** Rasterizes sanitized SVG markup safely via Blob URL onto an exact-size HTMLCanvasElement. */
export async function rasterizeSvgToCanvas(
  svgCode: string,
  width: number,
  height: number,
  signal?: AbortSignal
): Promise<HTMLCanvasElement> {
  throwIfAborted(signal);
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const cleanSvg = sanitizeSvg(svgCode);
  const blob = new Blob([cleanSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const onAbort = () => {
        el.src = '';
        reject(new DOMException('Vectorization cancelled.', 'AbortError'));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      el.onload = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(el);
      };
      el.onerror = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(new Error('Failed to rasterize generated SVG artwork.'));
      };
      el.src = url;
    });
    throwIfAborted(signal);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable for SVG rasterization.');
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Bleeds RGB from nearby opaque pixels into anti-aliased fringe pixels to prevent grey trace outlines. */
function preBleedSemiTransparentEdges(imgData: ImageData): void {
  const { width: w, height: h, data } = imgData;
  const copy = new Uint8ClampedArray(data);

  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? copy : new Uint8ClampedArray(data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const o = i * 4;
        const a = src[o + 3];
        if (a === 0 || a >= 180) continue;

        let sr = 0;
        let sg = 0;
        let sb = 0;
        let weight = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
            const no = (ny * w + nx) * 4;
            const na = src[no + 3];
            if (na >= 180) {
              sr += src[no] * na;
              sg += src[no + 1] * na;
              sb += src[no + 2] * na;
              weight += na;
            }
          }
        }
        if (weight > 0) {
          data[o] = Math.round(sr / weight);
          data[o + 1] = Math.round(sg / weight);
          data[o + 2] = Math.round(sb / weight);
        }
      }
    }
  }
}

function extractSvgInnerAndViewBox(rawSvg: string): {
  inner: string;
  vbW: number;
  vbH: number;
} {
  const clean = sanitizeSvg(rawSvg);
  const openMatch = clean.match(/<svg\b([^>]*)>/i);
  const openTag = openMatch ? openMatch[0] : '<svg>';
  const attrs = openMatch ? openMatch[1] : '';

  const vbMatch = attrs.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  let vbW = 0;
  let vbH = 0;
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
      vbW = parts[2];
      vbH = parts[3];
    }
  }
  if (vbW <= 0 || vbH <= 0) {
    const wMatch = attrs.match(/\bwidth\s*=\s*["']([0-9.]+)/i);
    const hMatch = attrs.match(/\bheight\s*=\s*["']([0-9.]+)/i);
    vbW = wMatch ? Number(wMatch[1]) || 100 : 100;
    vbH = hMatch ? Number(hMatch[1]) || 100 : 100;
  }

  const startIdx = clean.indexOf(openTag) + openTag.length;
  const endIdx = clean.lastIndexOf('</svg>');
  const inner = endIdx > startIdx ? clean.slice(startIdx, endIdx).trim() : '';
  return { inner, vbW, vbH };
}

function buildPresetOptions(preset: VectorTracePreset): TraceOptions {
  if (preset === 'basic') {
    return {
      clustering: 'color',
      hierarchical: 'stacked',
      mode: 'spline',
      colorPrecision: 6,
      layerDifference: 14,
      filterSpeckle: 4,
      cornerThreshold: 60,
      lengthThreshold: 4,
      spliceThreshold: 45,
      maxIterations: 10,
      simplify: 0.6,
      pathPrecision: 2,
      maxColors: 0,
      optimize: 2,
      alpha: 'auto',
      alphaThreshold: 24,
      xmlHeader: false,
      viewBox: true,
      dimensions: true,
    };
  }
  if (preset === 'upscale-graphic') {
    return {
      clustering: 'color',
      hierarchical: 'stacked',
      mode: 'spline',
      colorPrecision: 7,
      layerDifference: 10,
      filterSpeckle: 2,
      cornerThreshold: 55,
      lengthThreshold: 3.5,
      spliceThreshold: 45,
      maxIterations: 16,
      simplify: 0.4,
      pathPrecision: 2,
      maxColors: 0,
      optimize: 1,
      alpha: 'auto',
      alphaThreshold: 24,
      xmlHeader: false,
      viewBox: true,
      dimensions: true,
    };
  }
  // 'premium'
  return {
    clustering: 'color',
    hierarchical: 'stacked',
    mode: 'spline',
    colorPrecision: 7,
    layerDifference: 28,
    filterSpeckle: 8,
    cornerThreshold: 55,
    lengthThreshold: 3.5,
    spliceThreshold: 45,
    maxIterations: 16,
    simplify: 0.8,
    pathPrecision: 2,
    maxColors: 24,
    optimize: 2,
    alpha: 'auto',
    alphaThreshold: 96,
    xmlHeader: false,
    viewBox: true,
    dimensions: true,
  };
}

/**
 * Traces any HTMLCanvasElement into clean, sanitized SVG markup inside @pixagram/vtracer's
 * off-thread Web Worker with progress updates and AbortSignal support.
 */
export async function traceCanvasToSvg(
  src: HTMLCanvasElement,
  preset: VectorTracePreset,
  opts?: { signal?: AbortSignal; onProgress?: (pct: number) => void }
): Promise<string> {
  throwIfAborted(opts?.signal);

  const origW = Math.max(1, src.width);
  const origH = Math.max(1, src.height);
  const maxTraceDim = preset === 'basic' ? 1400 : preset === 'upscale-graphic' ? 1600 : 1800;
  const scale = Math.min(1, maxTraceDim / Math.max(origW, origH));
  const tw = Math.max(1, Math.round(origW * scale));
  const th = Math.max(1, Math.round(origH * scale));

  const traceCanvas = document.createElement('canvas');
  traceCanvas.width = tw;
  traceCanvas.height = th;
  const tctx = traceCanvas.getContext('2d', { willReadFrequently: true });
  if (!tctx) throw new Error('2D canvas unavailable for vector preparation.');
  tctx.clearRect(0, 0, tw, th);
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = 'high';
  tctx.drawImage(src, 0, 0, tw, th);

  const imgData = tctx.getImageData(0, 0, tw, th);
  if (preset === 'premium' || preset === 'upscale-graphic') {
    preBleedSemiTransparentEdges(imgData);
  }

  throwIfAborted(opts?.signal);

  const rawSvg = await trace(imgData, buildPresetOptions(preset), {
    signal: opts?.signal,
    transfer: true,
    onProgress: (value: number, phase: ProgressPhase) => {
      const base = phase === 'segment' ? value * 45 : 45 + value * 55;
      opts?.onProgress?.(Math.min(100, Math.round(base)));
    },
  });

  throwIfAborted(opts?.signal);

  const { inner, vbW, vbH } = extractSvgInnerAndViewBox(rawSvg);
  const sx = origW / Math.max(1, vbW);
  const sy = origH / Math.max(1, vbH);
  const needsScale = Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001;

  const normalized = needsScale
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${origW} ${origH}" width="${origW}" height="${origH}"><g transform="scale(${sx.toFixed(4)} ${sy.toFixed(4)})">${inner}</g></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${origW} ${origH}" width="${origW}" height="${origH}">${inner}</svg>`;

  return sanitizeSvg(normalized);
}

/**
 * Converts either the full artwork or a masked selection region into crisp layered SVG paths
 * and a high-resolution rasterized canvas composite, running 100% locally in the browser.
 */
export async function vectorizeCanvasClientSide(
  src: HTMLCanvasElement,
  opts: VectorizeOptions
): Promise<VectorizeResult> {
  const { mode, mask, replaceBehind, signal, onProgress } = opts;
  throwIfAborted(signal);

  const w = Math.max(1, src.width);
  const h = Math.max(1, src.height);

  if (!mask) {
    onProgress?.({ phase: 'prepare', pct: 10 });
    const svgCode = await traceCanvasToSvg(src, mode, {
      signal,
      onProgress: (pct) => onProgress?.({ phase: 'trace', pct: 15 + Math.round(pct * 0.65) }),
    });
    throwIfAborted(signal);

    onProgress?.({ phase: 'rasterize', pct: 85 });
    const targetMax = Math.min(3072, Math.max(w, h, 2048));
    const scale = targetMax / Math.max(w, h);
    const outW = Math.max(1, Math.round(w * scale));
    const outH = Math.max(1, Math.round(h * scale));
    const canvas = await rasterizeSvgToCanvas(svgCode, outW, outH, signal);
    onProgress?.({ phase: 'rasterize', pct: 100 });

    return {
      canvas,
      svgCode,
      isPartialSelection: false,
      svgByteSize: new Blob([svgCode]).size,
    };
  }

  // Partial selection: compute tight mask bounding box (+2px pad) and isolate alpha
  onProgress?.({ phase: 'prepare', pct: 8 });
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let maskCount = 0;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x]) {
        maskCount++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maskCount === 0 || maxX < minX || maxY < minY) {
    throw new Error('Selected region is empty — draw or click on an artwork area first.');
  }

  minX = Math.max(0, minX - 2);
  minY = Math.max(0, minY - 2);
  maxX = Math.min(w - 1, maxX + 2);
  maxY = Math.min(h - 1, maxY + 2);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  const srcCtx = src.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('2D canvas unavailable for selection extraction.');
  const srcPixels = srcCtx.getImageData(0, 0, w, h).data;

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true })!;
  const cropImg = cropCtx.createImageData(cropW, cropH);
  const cd = cropImg.data;

  for (let cy = 0; cy < cropH; cy++) {
    const sy = minY + cy;
    for (let cx = 0; cx < cropW; cx++) {
      const sx = minX + cx;
      const idx = sy * w + sx;
      if (!mask[idx]) continue;
      const so = idx * 4;
      const co = (cy * cropW + cx) * 4;
      cd[co] = srcPixels[so];
      cd[co + 1] = srcPixels[so + 1];
      cd[co + 2] = srcPixels[so + 2];
      cd[co + 3] = srcPixels[so + 3];
    }
  }
  cropCtx.putImageData(cropImg, 0, 0);

  const cropSvg = await traceCanvasToSvg(cropCanvas, mode, {
    signal,
    onProgress: (pct) => onProgress?.({ phase: 'trace', pct: 15 + Math.round(pct * 0.65) }),
  });
  throwIfAborted(signal);

  const { inner, vbW, vbH } = extractSvgInnerAndViewBox(cropSvg);
  const sx = cropW / Math.max(1, vbW);
  const sy = cropH / Math.max(1, vbH);
  const alignedSvg = sanitizeSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g transform="translate(${minX} ${minY}) scale(${sx.toFixed(4)} ${sy.toFixed(4)})">${inner}</g></svg>`
  );

  onProgress?.({ phase: 'rasterize', pct: 85 });
  const overlayCanvas = await rasterizeSvgToCanvas(alignedSvg, w, h, signal);
  const octx = overlayCanvas.getContext('2d', { willReadFrequently: true })!;
  const oImg = octx.getImageData(0, 0, w, h);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) oImg.data[i * 4 + 3] = 0;
  }
  octx.putImageData(oImg, 0, 0);

  const merged = cloneCanvas(src);
  const mctx = merged.getContext('2d', { willReadFrequently: true })!;
  if (replaceBehind) {
    const baseImg = mctx.getImageData(0, 0, w, h);
    for (let i = 0; i < w * h; i++) {
      if (mask[i]) baseImg.data[i * 4 + 3] = 0;
    }
    mctx.putImageData(baseImg, 0, 0);
  }
  mctx.drawImage(overlayCanvas, 0, 0);
  onProgress?.({ phase: 'rasterize', pct: 100 });

  return {
    canvas: merged,
    svgCode: alignedSvg,
    isPartialSelection: true,
    svgByteSize: new Blob([alignedSvg]).size,
  };
}

