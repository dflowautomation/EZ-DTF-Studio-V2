import { flattenImageToColor } from './prepEngine';
import type { UpscaleWorkerPipeline, UpscaleWorkerResponse } from './upscale.worker';
import { rasterizeSvgToCanvas, traceCanvasToSvg } from './vectorEngine';

export type UpscaleMode = 'photo' | 'graphic' | 'transparent' | 'wonder3';

export interface UpscaleProgress {
  stage: string;
  pct: number;
}

export interface UpscalePlan {
  targetWidth: number;
  targetHeight: number;
  scaleFactor: number;
  cappedForDevice: boolean;
}

export interface UpscaleOptions {
  mode: UpscaleMode;
  backgroundHex: string;
  signal?: AbortSignal;
  onProgress?: (p: UpscaleProgress) => void;
}

export interface UpscaleResult {
  canvas: HTMLCanvasElement;
  strategyUsed: 'vector-4k' | 'mks-cas' | 'alpha-vector' | 'alpha-mks' | 'wonder3-restore';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Upscale cancelled.', 'AbortError');
  }
}

function isConstrainedDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  const lowCpu = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const navWithMem = navigator as Navigator & { deviceMemory?: number };
  const lowMem = typeof navWithMem.deviceMemory === 'number' && navWithMem.deviceMemory <= 4;
  return coarse || lowCpu || lowMem;
}

/** Computes exact safe output dimensions for 4K UHD (desktop) or memory-safe mobile caps. */
export function computeUpscalePlan(
  width: number,
  height: number,
  mode: UpscaleMode
): UpscalePlan {
  const sw = Math.max(1, Math.round(width));
  const sh = Math.max(1, Math.round(height));
  const longEdge = Math.max(sw, sh);
  const mobile = isConstrainedDevice();
  const maxDim =
    mode === 'transparent' ? (mobile ? 2048 : 3072) : mobile ? 2560 : 3840;

  if (longEdge >= maxDim) {
    return {
      targetWidth: sw,
      targetHeight: sh,
      scaleFactor: 1,
      cappedForDevice: mobile,
    };
  }

  const rawScale = maxDim / longEdge;
  const scaleFactor = Math.min(4, Math.max(1, rawScale));
  const targetWidth = Math.max(sw, Math.round(sw * scaleFactor));
  const targetHeight = Math.max(sh, Math.round(sh * scaleFactor));
  return {
    targetWidth,
    targetHeight,
    scaleFactor: targetWidth / sw,
    cappedForDevice: mobile,
  };
}

/** Quick heuristic classifying whether a transparent canvas is flat graphic art vs continuous-tone. */
function isGraphicTransparentArtwork(canvas: HTMLCanvasElement): boolean {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const data = ctx.getImageData(0, 0, w, h).data;
  const stride = Math.max(1, Math.floor((w * h) / 14000));
  const buckets = new Set<number>();

  for (let i = 0; i < w * h; i += stride) {
    const o = i * 4;
    if (data[o + 3] < 48) continue;
    const key = ((data[o] >> 3) << 10) | ((data[o + 1] >> 3) << 5) | (data[o + 2] >> 3);
    buckets.add(key);
    if (buckets.size > 48) return false;
  }
  return buckets.size <= 48;
}

function runUpscaleWorker(params: {
  source: HTMLCanvasElement;
  targetWidth: number;
  targetHeight: number;
  pipeline: UpscaleWorkerPipeline;
  signal?: AbortSignal;
  onProgress?: (p: UpscaleProgress) => void;
}): Promise<HTMLCanvasElement> {
  const { source, targetWidth, targetHeight, pipeline, signal, onProgress } = params;
  throwIfAborted(signal);

  const srcCtx = source.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('2D canvas unavailable for upscaling.');
  const imgData = srcCtx.getImageData(0, 0, source.width, source.height);
  const rgbaCopy = new Uint8ClampedArray(imgData.data);

  return new Promise<HTMLCanvasElement>((resolve, reject) => {
    const worker = new Worker(new URL('./upscale.worker.ts', import.meta.url), {
      type: 'module',
    });
    const jobId = Date.now() + Math.floor(Math.random() * 10000);
    let settled = false;

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Upscale cancelled.', 'AbortError'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    worker.onmessage = (ev: MessageEvent<UpscaleWorkerResponse>) => {
      if (settled) return;
      const msg = ev.data;
      if (msg.id !== jobId) return;

      if (msg.type === 'progress') {
        onProgress?.({ stage: msg.stage, pct: msg.pct });
        return;
      }

      if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.message));
        return;
      }

      if (msg.type === 'done') {
        settled = true;
        cleanup();
        const outCanvas = document.createElement('canvas');
        outCanvas.width = msg.width;
        outCanvas.height = msg.height;
        const octx = outCanvas.getContext('2d', { willReadFrequently: true });
        if (!octx) {
          reject(new Error('2D canvas unavailable for output rendering.'));
          return;
        }
        const outImg = new ImageData(new Uint8ClampedArray(msg.rgba), msg.width, msg.height);
        octx.putImageData(outImg, 0, 0);
        resolve(outCanvas);
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(err.message || 'Upscale worker failed unexpectedly.'));
    };

    worker.postMessage(
      {
        id: jobId,
        rgba: rgbaCopy.buffer,
        width: source.width,
        height: source.height,
        targetWidth,
        targetHeight,
        pipeline,
      },
      [rgbaCopy.buffer]
    );
  });
}

/**
 * Upscales artwork 100% locally inside the browser using vector tracing for crisp graphics/logos
 * and Web Worker MKS-2013 + Bilateral + CAS sharpening for photos and restored prints.
 */
export async function upscaleCanvasClientSide(
  src: HTMLCanvasElement,
  opts: UpscaleOptions
): Promise<UpscaleResult> {
  const { mode, backgroundHex, signal, onProgress } = opts;
  throwIfAborted(signal);

  const plan = computeUpscalePlan(src.width, src.height, mode);

  if (mode === 'graphic') {
    onProgress?.({ stage: 'Preparing graphic artwork...', pct: 8 });
    const prepared = flattenImageToColor(src, backgroundHex);
    const svg = await traceCanvasToSvg(prepared, 'upscale-graphic', {
      signal,
      onProgress: (pct) =>
        onProgress?.({ stage: 'Tracing crisp graphic paths...', pct: 12 + Math.round(pct * 0.68) }),
    });
    onProgress?.({ stage: 'Rasterizing 4K print output...', pct: 85 });
    const canvas = await rasterizeSvgToCanvas(svg, plan.targetWidth, plan.targetHeight, signal);
    onProgress?.({ stage: 'Done', pct: 100 });
    return { canvas, strategyUsed: 'vector-4k' };
  }

  if (mode === 'transparent') {
    onProgress?.({ stage: 'Analyzing transparent artwork...', pct: 8 });
    if (isGraphicTransparentArtwork(src)) {
      const svg = await traceCanvasToSvg(src, 'upscale-graphic', {
        signal,
        onProgress: (pct) =>
          onProgress?.({ stage: 'Tracing transparent paths...', pct: 12 + Math.round(pct * 0.68) }),
      });
      onProgress?.({ stage: 'Rasterizing crisp transparent output...', pct: 85 });
      const canvas = await rasterizeSvgToCanvas(svg, plan.targetWidth, plan.targetHeight, signal);
      onProgress?.({ stage: 'Done', pct: 100 });
      return { canvas, strategyUsed: 'alpha-vector' };
    }

    const canvas = await runUpscaleWorker({
      source: src,
      targetWidth: plan.targetWidth,
      targetHeight: plan.targetHeight,
      pipeline: 'transparent-raster',
      signal,
      onProgress,
    });
    return { canvas, strategyUsed: 'alpha-mks' };
  }

  const prepared = flattenImageToColor(src, backgroundHex);
  const pipeline: UpscaleWorkerPipeline = mode === 'wonder3' ? 'wonder3' : 'photo';
  const canvas = await runUpscaleWorker({
    source: prepared,
    targetWidth: plan.targetWidth,
    targetHeight: plan.targetHeight,
    pipeline,
    signal,
    onProgress,
  });
  return {
    canvas,
    strategyUsed: mode === 'wonder3' ? 'wonder3-restore' : 'mks-cas',
  };
}

