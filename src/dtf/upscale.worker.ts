export type UpscaleWorkerPipeline = 'photo' | 'transparent-raster' | 'wonder3';

export interface UpscaleWorkerRequest {
  id: number;
  rgba: ArrayBuffer;
  width: number;
  height: number;
  targetWidth: number;
  targetHeight: number;
  pipeline: UpscaleWorkerPipeline;
}

export type UpscaleWorkerResponse =
  | { id: number; type: 'progress'; stage: string; pct: number }
  | { id: number; type: 'done'; rgba: ArrayBuffer; width: number; height: number }
  | { id: number; type: 'error'; message: string };

interface WorkerScope {
  onmessage: ((ev: MessageEvent<UpscaleWorkerRequest>) => void) | null;
  postMessage(msg: UpscaleWorkerResponse, transfer?: Transferable[]): void;
}

const workerSelf = self as unknown as WorkerScope;

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Propagates nearest opaque pixel RGB outward into transparent pixels to prevent fringe halos. */
function dilateRgbIntoTransparent(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  radiusPx: number
): void {
  const total = w * h;
  let valid = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] >= 24) valid[i] = 1;
  }

  for (let pass = 0; pass < radiusPx; pass++) {
    const nextValid = new Uint8Array(valid);
    let changed = false;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (valid[idx]) continue;

        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        if (x > 0 && valid[idx - 1]) {
          const o = (idx - 1) * 4;
          sr += rgba[o];
          sg += rgba[o + 1];
          sb += rgba[o + 2];
          count++;
        }
        if (x + 1 < w && valid[idx + 1]) {
          const o = (idx + 1) * 4;
          sr += rgba[o];
          sg += rgba[o + 1];
          sb += rgba[o + 2];
          count++;
        }
        if (y > 0 && valid[idx - w]) {
          const o = (idx - w) * 4;
          sr += rgba[o];
          sg += rgba[o + 1];
          sb += rgba[o + 2];
          count++;
        }
        if (y + 1 < h && valid[idx + w]) {
          const o = (idx + w) * 4;
          sr += rgba[o];
          sg += rgba[o + 1];
          sb += rgba[o + 2];
          count++;
        }

        if (count > 0) {
          const o = idx * 4;
          rgba[o] = Math.round(sr / count);
          rgba[o + 1] = Math.round(sg / count);
          rgba[o + 2] = Math.round(sb / count);
          nextValid[idx] = 1;
          changed = true;
        }
      }
    }
    valid = nextValid;
    if (!changed) break;
  }
}

/** Edge-preserving bilateral filter to strip JPEG blocking/mosquito artifacts while keeping crisp edges. */
function bilateralFilterRgb(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  spatialSigma = 1.4,
  rangeSigma = 22
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const r = 2;
  const twoSpatialSq = 2 * spatialSigma * spatialSigma;
  const twoRangeSq = 2 * rangeSigma * rangeSigma;

  // Precompute 5x5 spatial Gaussian weights
  const spatialW = new Float32Array((r * 2 + 1) * (r * 2 + 1));
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      spatialW[(dy + r) * (r * 2 + 1) + (dx + r)] = Math.exp(
        -(dx * dx + dy * dy) / twoSpatialSq
      );
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ci = (y * w + x) * 4;
      const ca = src[ci + 3];
      out[ci + 3] = ca;
      if (ca === 0) continue;

      const cr = src[ci];
      const cg = src[ci + 1];
      const cb = src[ci + 2];

      let wr = 0;
      let wg = 0;
      let wb = 0;
      let wSum = 0;

      for (let dy = -r; dy <= r; dy++) {
        const ny = y + dy;
        const cy = ny < 0 ? 0 : ny >= h ? h - 1 : ny;
        const rowOff = cy * w;
        const kRow = (dy + r) * (r * 2 + 1);
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          const cx = nx < 0 ? 0 : nx >= w ? w - 1 : nx;
          const ni = (rowOff + cx) * 4;
          if (src[ni + 3] === 0) continue;

          const dr = src[ni] - cr;
          const dg = src[ni + 1] - cg;
          const db = src[ni + 2] - cb;
          const rangeDistSq = 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db;
          const weight = spatialW[kRow + dx + r] * Math.exp(-rangeDistSq / twoRangeSq);
          wr += src[ni] * weight;
          wg += src[ni + 1] * weight;
          wb += src[ni + 2] * weight;
          wSum += weight;
        }
      }

      if (wSum > 0) {
        out[ci] = clampByte(wr / wSum);
        out[ci + 1] = clampByte(wg / wSum);
        out[ci + 2] = clampByte(wb / wSum);
      } else {
        out[ci] = cr;
        out[ci + 1] = cg;
        out[ci + 2] = cb;
      }
    }
  }
  return out;
}

type ResampleKernel = 'mks2013' | 'lanczos3' | 'lanczos2';

/** Magic Kernel Sharp 2013 (radius 2.5) or Lanczos-a weight evaluation. */
function evalKernel(x: number, kernel: ResampleKernel): number {
  const ax = Math.abs(x);
  if (kernel === 'mks2013') {
    if (ax <= 0.5) return 17 / 16 - (7 / 4) * ax * ax;
    if (ax <= 1.5) return (1 / 4) * ax * ax - (11 / 12) * ax + 25 / 24;
    if (ax <= 2.5) return (-1 / 12) * ax * ax + (5 / 12) * ax - 25 / 48;
    return 0;
  }
  const a = kernel === 'lanczos3' ? 3 : 2;
  if (ax < 1e-6) return 1;
  if (ax >= a) return 0;
  const pix = Math.PI * ax;
  return (a * Math.sin(pix) * Math.sin(pix / a)) / (pix * pix);
}

function kernelRadius(kernel: ResampleKernel): number {
  if (kernel === 'mks2013') return 2.5;
  return kernel === 'lanczos3' ? 3 : 2;
}

interface FilterTap {
  start: number;
  count: number;
  weights: Float32Array;
}

function buildFilterPlan(srcLen: number, dstLen: number, kernel: ResampleKernel): FilterTap[] {
  const ratio = srcLen / dstLen;
  const support = kernelRadius(kernel) * Math.max(1, ratio);
  const invScale = ratio > 1 ? 1 / ratio : 1;
  const taps: FilterTap[] = new Array(dstLen);

  for (let i = 0; i < dstLen; i++) {
    const center = (i + 0.5) * ratio - 0.5;
    const left = Math.max(0, Math.floor(center - support));
    const right = Math.min(srcLen - 1, Math.ceil(center + support));
    const count = right - left + 1;
    const weights = new Float32Array(count);
    let sum = 0;

    for (let j = 0; j < count; j++) {
      const w = evalKernel((left + j - center) * invScale, kernel);
      weights[j] = w;
      sum += w;
    }
    if (sum !== 0) {
      for (let j = 0; j < count; j++) weights[j] /= sum;
    } else {
      weights[0] = 1;
    }
    taps[i] = { start: left, count, weights };
  }
  return taps;
}

function resampleSingleStep(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  rgbKernel: 'mks2013' | 'lanczos3',
  alphaKernel: 'lanczos2' | null
): Uint8ClampedArray {
  const horizRgb = buildFilterPlan(sw, dw, rgbKernel);
  const vertRgb = buildFilterPlan(sh, dh, rgbKernel);
  const horizAlpha = alphaKernel ? buildFilterPlan(sw, dw, alphaKernel) : null;
  const vertAlpha = alphaKernel ? buildFilterPlan(sh, dh, alphaKernel) : null;

  // Horizontal pass -> Float32 buffer (dw x sh x 4)
  const temp = new Float32Array(dw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const sRow = y * sw;
    const tRow = y * dw;
    for (let x = 0; x < dw; x++) {
      const tap = horizRgb[x];
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let k = 0; k < tap.count; k++) {
        const w = tap.weights[k];
        const o = (sRow + tap.start + k) * 4;
        sr += src[o] * w;
        sg += src[o + 1] * w;
        sb += src[o + 2] * w;
      }

      let sa = 255;
      if (horizAlpha) {
        const aTap = horizAlpha[x];
        sa = 0;
        for (let k = 0; k < aTap.count; k++) {
          sa += src[(sRow + aTap.start + k) * 4 + 3] * aTap.weights[k];
        }
      }

      const to = (tRow + x) * 4;
      temp[to] = sr;
      temp[to + 1] = sg;
      temp[to + 2] = sb;
      temp[to + 3] = sa;
    }
  }

  // Vertical pass -> Uint8ClampedArray (dw x dh x 4)
  const dst = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const tap = vertRgb[y];
    const aTap = vertAlpha ? vertAlpha[y] : null;
    const dRow = y * dw;
    for (let x = 0; x < dw; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let k = 0; k < tap.count; k++) {
        const w = tap.weights[k];
        const o = ((tap.start + k) * dw + x) * 4;
        sr += temp[o] * w;
        sg += temp[o + 1] * w;
        sb += temp[o + 2] * w;
      }

      let a = 255;
      if (aTap) {
        let sa = 0;
        for (let k = 0; k < aTap.count; k++) {
          sa += temp[((aTap.start + k) * dw + x) * 4 + 3] * aTap.weights[k];
        }
        a = sa < 8 ? 0 : sa > 248 ? 255 : Math.round(sa);
      }

      const doff = (dRow + x) * 4;
      dst[doff] = clampByte(sr);
      dst[doff + 1] = clampByte(sg);
      dst[doff + 2] = clampByte(sb);
      dst[doff + 3] = a;
    }
  }

  return dst;
}

/** Progressive multi-step separable resampling (max 2x per step) for crisp texture preservation. */
function resampleSeparable(
  rgba: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  rgbKernel: 'mks2013' | 'lanczos3',
  preserveAlpha: boolean,
  onStepProgress?: (frac: number) => void
): Uint8ClampedArray {
  if (sw === dw && sh === dh) {
    return new Uint8ClampedArray(rgba);
  }

  const steps: Array<{ w: number; h: number }> = [];
  let cw = sw;
  let ch = sh;
  while (cw * 2 < dw || ch * 2 < dh) {
    cw = cw * 2 < dw ? cw * 2 : dw;
    ch = ch * 2 < dh ? ch * 2 : dh;
    steps.push({ w: cw, h: ch });
  }
  if (steps.length === 0 || steps[steps.length - 1].w !== dw || steps[steps.length - 1].h !== dh) {
    steps.push({ w: dw, h: dh });
  }

  let current = rgba;
  let curW = sw;
  let curH = sh;
  for (let i = 0; i < steps.length; i++) {
    const next = steps[i];
    current = resampleSingleStep(
      current,
      curW,
      curH,
      next.w,
      next.h,
      rgbKernel,
      preserveAlpha ? 'lanczos2' : null
    );
    curW = next.w;
    curH = next.h;
    onStepProgress?.((i + 1) / steps.length);
  }
  return current;
}

/**
 * Luminance-only Contrast-Adaptive Sharpening (CAS-style) with subtle local micro-contrast
 * clarity boost, avoiding chroma fringe or halo overshoot.
 */
function applyContrastAdaptiveSharpen(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  strength: number,
  clarityBoost: number
): void {
  const total = w * h;
  const lum = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    lum[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  }

  const maxPeak = -0.18 * strength;
  const orig = new Uint8ClampedArray(rgba);

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const o = idx * 4;
      if (orig[o + 3] === 0) continue;

      const c = lum[idx];
      const n = lum[idx - w];
      const s = lum[idx + w];
      const l = lum[idx - 1];
      const r = lum[idx + 1];

      const minL = Math.min(c, n, s, l, r);
      const maxL = Math.max(c, n, s, l, r);
      const dMin = minL;
      const dMax = 255 - maxL;
      const amp = Math.sqrt(Math.max(0, Math.min(dMin, dMax) / Math.max(1, maxL)));
      const weight = amp * maxPeak;

      const avg = (n + s + l + r) * 0.25;
      const localDiff = c - avg;
      // Preserve ultra-high contrast edges while sharpening mid-detail
      const casDelta = ((n + s + l + r) * weight) / (1 + 4 * weight);
      const targetLum =
        (c + (n + s + l + r - 4 * c) * (-weight) * 1.15) + localDiff * clarityBoost + casDelta * 0;
      const deltaLum = Math.max(-28, Math.min(28, targetLum - c));

      rgba[o] = clampByte(orig[o] + deltaLum);
      rgba[o + 1] = clampByte(orig[o + 1] + deltaLum);
      rgba[o + 2] = clampByte(orig[o + 2] + deltaLum);
    }
  }
}

workerSelf.onmessage = (ev: MessageEvent<UpscaleWorkerRequest>) => {
  const { id, rgba, width, height, targetWidth, targetHeight, pipeline } = ev.data;
  try {
    let working: Uint8ClampedArray = new Uint8ClampedArray(rgba);
    const preserveAlpha = pipeline === 'transparent-raster';

    if (pipeline === 'transparent-raster') {
      workerSelf.postMessage({ id, type: 'progress', stage: 'Protecting edges...', pct: 12 });
      dilateRgbIntoTransparent(working, width, height, 4);
    } else if (pipeline === 'wonder3') {
      workerSelf.postMessage({ id, type: 'progress', stage: 'Cleaning compression noise...', pct: 18 });
      working = bilateralFilterRgb(working, width, height, 1.4, 22);
    }

    workerSelf.postMessage({ id, type: 'progress', stage: 'Upscaling artwork...', pct: 35 });
    const upscaled = resampleSeparable(
      working,
      width,
      height,
      targetWidth,
      targetHeight,
      'mks2013',
      preserveAlpha,
      (frac) => {
        workerSelf.postMessage({
          id,
          type: 'progress',
          stage: 'Upscaling artwork...',
          pct: 35 + Math.round(frac * 45),
        });
      }
    );

    workerSelf.postMessage({ id, type: 'progress', stage: 'Sharpening detail...', pct: 85 });
    if (pipeline === 'wonder3') {
      applyContrastAdaptiveSharpen(upscaled, targetWidth, targetHeight, 0.65, 0.12);
    } else if (pipeline === 'photo') {
      applyContrastAdaptiveSharpen(upscaled, targetWidth, targetHeight, 0.45, 0.05);
    } else {
      applyContrastAdaptiveSharpen(upscaled, targetWidth, targetHeight, 0.3, 0.02);
    }

    const upscaledBuf = upscaled.buffer as ArrayBuffer;
    workerSelf.postMessage({ id, type: 'progress', stage: 'Finalizing 4K canvas...', pct: 98 });
    workerSelf.postMessage(
      {
        id,
        type: 'done',
        rgba: upscaledBuf,
        width: targetWidth,
        height: targetHeight,
      },
      [upscaledBuf]
    );
  } catch (err) {
    workerSelf.postMessage({
      id,
      type: 'error',
      message: err instanceof Error ? err.message : 'Local upscaling failed.',
    });
  }
};
