import type {
  DesignAsset,
  DesignKind,
  DotShape,
  DtfRenderResult,
  EraserStroke,
  GarmentVariation,
  HalftoneSettings,
  LayerOverride,
  ManualHalftoneRule,
  NoHalftoneColorRule,
  RenderedLayer,
} from './types';

interface CroppedSourceCache {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  aspectRatio: number;
}

const MAX_SOURCE_CACHE_ENTRIES = 16;
const sourceCache = new Map<string, Promise<CroppedSourceCache>>();

export function evictSourceCacheUrl(url: string): void {
  if (!url) return;
  for (const [key, entryPromise] of Array.from(sourceCache.entries())) {
    if (key === `exact:${url}` || key === `crop:${url}`) {
      sourceCache.delete(key);
      void entryPromise
        .then((res) => {
          res.canvas.width = 0;
          res.canvas.height = 0;
        })
        .catch(() => {
          // ignore rejected entries
        });
    }
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/**
 * Loads the uploaded artwork and tightly crops excess blank white paper margins,
 * keeping a clean 2% safe breathing border around the real artwork bounds.
 */
export function loadCroppedSource(
  url: string,
  preserveExactCanvas = false
): Promise<CroppedSourceCache> {
  const cacheKey = `${preserveExactCanvas ? 'exact:' : 'crop:'}${url}`;
  const existing = sourceCache.get(cacheKey);
  if (existing) {
    // Refresh LRU order
    sourceCache.delete(cacheKey);
    sourceCache.set(cacheKey, existing);
    return existing;
  }

  const promise = new Promise<CroppedSourceCache>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const srcW = img.naturalWidth;
      const srcH = img.naturalHeight;
      if (srcW <= 0 || srcH <= 0) {
        reject(new Error(`Invalid artwork dimensions from ${url}`));
        return;
      }
      const temp = createCanvas(srcW, srcH);
      const tctx = temp.getContext('2d', { willReadFrequently: true });
      if (!tctx) {
        reject(new Error('Could not acquire 2D canvas context'));
        return;
      }
      tctx.drawImage(img, 0, 0);

      if (preserveExactCanvas) {
        resolve({
          canvas: temp,
          width: srcW,
          height: srcH,
          aspectRatio: srcW / Math.max(1, srcH),
        });
        return;
      }

      const data = tctx.getImageData(0, 0, srcW, srcH).data;

      // Detect whether uploaded artwork already carries transparent pixels
      let hasTransparency = false;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 245) {
          hasTransparency = true;
          break;
        }
      }

      if (hasTransparency) {
        let minX = srcW;
        let minY = srcH;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < srcH; y++) {
          const row = y * srcW;
          for (let x = 0; x < srcW; x++) {
            const a = data[(row + x) * 4 + 3];
            if (a > 8) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX >= minX && maxY >= minY) {
          const tx0 = Math.max(0, minX - 2);
          const ty0 = Math.max(0, minY - 2);
          const tx1 = Math.min(srcW - 1, maxX + 2);
          const ty1 = Math.min(srcH - 1, maxY + 2);
          if (tx0 > 0 || ty0 > 0 || tx1 < srcW - 1 || ty1 < srcH - 1) {
            const trimW = tx1 - tx0 + 1;
            const trimH = ty1 - ty0 + 1;
            const trimmed = createCanvas(trimW, trimH);
            trimmed
              .getContext('2d', { willReadFrequently: true })!
              .drawImage(temp, tx0, ty0, trimW, trimH, 0, 0, trimW, trimH);
            resolve({
              canvas: trimmed,
              width: trimW,
              height: trimH,
              aspectRatio: trimW / Math.max(1, trimH),
            });
            return;
          }
        }
        resolve({
          canvas: temp,
          width: srcW,
          height: srcH,
          aspectRatio: srcW / Math.max(1, srcH),
        });
        return;
      }

      // Sample corners to tightly crop blank white paper margins on opaque JPGs
      let minX = srcW;
      let minY = srcH;
      let maxX = -1;
      let maxY = -1;

      for (let y = 0; y < srcH; y++) {
        for (let x = 0; x < srcW; x++) {
          const i = (y * srcW + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 15) continue;
          const distFromWhite = Math.max(255 - r, 255 - g, 255 - b);
          if (distFromWhite > 16) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (minX > maxX || minY > maxY) {
        minX = 0;
        minY = 0;
        maxX = srcW - 1;
        maxY = srcH - 1;
      }

      const contentW = maxX - minX + 1;
      const contentH = maxY - minY + 1;
      const pad = Math.round(Math.max(contentW, contentH) * 0.025);
      const cropW = contentW + pad * 2;
      const cropH = contentH + pad * 2;

      const cropped = createCanvas(cropW, cropH);
      const cctx = cropped.getContext('2d', { willReadFrequently: true })!;
      cctx.fillStyle = '#ffffff';
      cctx.fillRect(0, 0, cropW, cropH);
      cctx.drawImage(temp, minX, minY, contentW, contentH, pad, pad, contentW, contentH);

      resolve({
        canvas: cropped,
        width: cropW,
        height: cropH,
        aspectRatio: cropW / cropH,
      });
    };
    img.onerror = () => reject(new Error(`Failed to load artwork from ${url}`));
    img.src = url;
  }).catch((err) => {
    sourceCache.delete(cacheKey);
    throw err;
  });

  sourceCache.set(cacheKey, promise);
  while (sourceCache.size > MAX_SOURCE_CACHE_ENTRIES) {
    const oldestKey = sourceCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = sourceCache.get(oldestKey);
    sourceCache.delete(oldestKey);
    if (evicted) {
      void evicted
        .then((res) => {
          res.canvas.width = 0;
          res.canvas.height = 0;
        })
        .catch(() => {
          // ignore rejected entries
        });
    }
  }
  return promise;
}

/**
 * Fast 4-connected BFS flood-fill starting from all four outer image borders
 * to mark exterior background pixels (returns Uint8Array where 1 = exterior background).
 */
function computeExteriorBackgroundMask(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  whiteLumThreshold: number
): Uint8Array {
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isPaperWhite = (idx: number): boolean => {
    const o = idx * 4;
    if (data[o + 3] < 24) return true;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return lum >= whiteLumThreshold && chroma < 24;
  };

  const enqueue = (idx: number) => {
    if (!visited[idx] && isPaperWhite(idx)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueue(y * w);
    enqueue(y * w + (w - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0) enqueue(idx - 1);
    if (x + 1 < w) enqueue(idx + 1);
    if (y > 0) enqueue(idx - w);
    if (y + 1 < h) enqueue(idx + w);
  }

  return visited;
}

export interface ArtworkClassification {
  kind: DesignKind;
  hasTransparency: boolean;
  hasWhiteBackground: boolean;
}

/**
 * Classifies an uploaded artwork image into the best matching DTF separation profile
 * ('full-color', 'shaded-illustration', or 'typographic-graphic') while preserving
 * white-on-transparent logos as full-color with exact alpha bounds.
 */
export function classifyUploadedArtwork(img: HTMLImageElement): ArtworkClassification {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (w <= 0 || h <= 0) {
    return { kind: 'full-color', hasTransparency: false, hasWhiteBackground: false };
  }
  const scale = Math.min(1, 200 / Math.max(w, h));
  const pw = Math.max(1, Math.round(w * scale));
  const ph = Math.max(1, Math.round(h * scale));
  const probe = createCanvas(pw, ph);
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { kind: 'full-color', hasTransparency: false, hasWhiteBackground: false };
  }
  ctx.drawImage(img, 0, 0, pw, ph);
  const data = ctx.getImageData(0, 0, pw, ph).data;
  const total = pw * ph;

  let alphaBelow245 = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 245) alphaBelow245++;
  }
  const hasTransparency = alphaBelow245 > total * 0.005;

  const exteriorWhite = hasTransparency ? null : computeExteriorBackgroundMask(data, pw, ph, 234);
  let exteriorWhiteCount = 0;
  if (exteriorWhite) {
    for (let i = 0; i < total; i++) {
      if (exteriorWhite[i]) exteriorWhiteCount++;
    }
  }
  const hasWhiteBackground = exteriorWhiteCount > total * 0.1;

  let fgCount = 0;
  let brightWhiteFg = 0;
  let interiorWhitePixels = 0;
  let vividPixels = 0;
  let midtonePixels = 0;
  let chromaSum = 0;
  const hueBins = new Int32Array(12);

  for (let i = 0; i < total; i++) {
    if (exteriorWhite && exteriorWhite[i]) continue;
    const o = i * 4;
    if (data[o + 3] < 24) continue;

    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    fgCount++;
    chromaSum += chroma;

    if (lum > 235 && chroma < 20) brightWhiteFg++;
    if (lum >= 224 && chroma < 24) interiorWhitePixels++;
    if (lum >= 75 && lum <= 210) midtonePixels++;
    if (chroma >= 42) vividPixels++;

    if (chroma >= 40) {
      let hue = 0;
      if (max === r) {
        hue = ((g - b) / chroma) % 6;
      } else if (max === g) {
        hue = (b - r) / chroma + 2;
      } else {
        hue = (r - g) / chroma + 4;
      }
      if (hue < 0) hue += 6;
      const bin = Math.min(11, Math.floor(hue * 2));
      hueBins[bin]++;
    }
  }

  if (fgCount === 0) {
    return { kind: 'full-color', hasTransparency, hasWhiteBackground };
  }

  // Keep white-on-transparent designs in full-color so exact alpha and bright white inks stay intact
  if (hasTransparency && brightWhiteFg / fgCount > 0.45) {
    return { kind: 'full-color', hasTransparency, hasWhiteBackground };
  }

  let activeHueBins = 0;
  for (let b = 0; b < 12; b++) {
    if (hueBins[b] / fgCount >= 0.035) activeHueBins++;
  }
  const meanChroma = chromaSum / fgCount;

  if (
    activeHueBins >= 2 ||
    (vividPixels / fgCount > 0.28 && activeHueBins >= 1 && meanChroma > 36) ||
    meanChroma > 52
  ) {
    return { kind: 'full-color', hasTransparency, hasWhiteBackground };
  }

  if (interiorWhitePixels / fgCount >= 0.1 || midtonePixels / fgCount >= 0.16) {
    return { kind: 'shaded-illustration', hasTransparency, hasWhiteBackground };
  }

  return { kind: 'typographic-graphic', hasTransparency, hasWhiteBackground };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`.toUpperCase();
}

/**
 * Lifts dark chromatic colors and converts dark neutral blacks into crisp bright silver-white
 * so dark-ink artwork reads vividly on dark garments.
 */
function liftColorForDarkGarment(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;

  if (chroma < 22 && lum < 95) {
    return [232, 238, 248];
  }

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const maxN = max / 255;
  const minN = min / 255;
  const d = maxN - minN;

  let h = 0;
  let l = (maxN + minN) / 2;
  let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (d > 0) {
    if (maxN === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (maxN === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    if (h < 0) h += 6;
  }

  l = Math.min(0.88, Math.max(l, 0.46 + l * 0.25));
  s = Math.min(1, s * 1.22);

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = l - c / 2;

  let rOut = 0;
  let gOut = 0;
  let bOut = 0;
  if (h < 1) {
    rOut = c;
    gOut = x;
  } else if (h < 2) {
    rOut = x;
    gOut = c;
  } else if (h < 3) {
    gOut = c;
    bOut = x;
  } else if (h < 4) {
    gOut = x;
    bOut = c;
  } else if (h < 5) {
    rOut = x;
    bOut = c;
  } else {
    rOut = c;
    bOut = x;
  }

  return [
    Math.max(0, Math.min(255, Math.round((rOut + m) * 255))),
    Math.max(0, Math.min(255, Math.round((gOut + m) * 255))),
    Math.max(0, Math.min(255, Math.round((bOut + m) * 255))),
  ];
}

/**
 * Fast 2-pass Chamfer 3-4 distance transform computing approximate Euclidean
 * pixel distance from any 0-value pixel into a binary mask (1 = inside).
 * Used to keep thin typography & crisp linework 100% solid while halftoning
 * thick heavy dark fills, and to generate clean outer keylines for black shirts.
 */
function computeDistanceField(mask: Uint8Array, w: number, h: number, maxDist: number): Float32Array {
  const total = w * h;
  const dist = new Float32Array(total);
  const inf = maxDist + 4;

  for (let i = 0; i < total; i++) {
    dist[i] = mask[i] ? inf : 0;
  }

  // Forward pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[idx - w] + 1);
        if (x > 0) d = Math.min(d, dist[idx - w - 1] + 1.414);
        if (x + 1 < w) d = Math.min(d, dist[idx - w + 1] + 1.414);
      }
      dist[idx] = d;
    }
  }

  // Backward pass
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x + 1 < w) d = Math.min(d, dist[idx + 1] + 1);
      if (y + 1 < h) {
        d = Math.min(d, dist[idx + w] + 1);
        if (x + 1 < w) d = Math.min(d, dist[idx + w + 1] + 1.414);
        if (x > 0) d = Math.min(d, dist[idx + w - 1] + 1.414);
      }
      dist[idx] = d > maxDist ? maxDist : d;
    }
  }

  return dist;
}

/**
 * Exact rotated area-proportional halftone screen test.
 * Returns true if ink should be deposited at pixel (x, y) for target inkDensity in [0, 1].
 * - Below 50% density: crisp positive dots centered in each rotated cell.
 * - Above 50% density: crisp circular/elliptical/diamond breathing holes centered at cell corners
 *   so heavy dark areas turn into a soft, breathable, wash-durable DTF ink mesh.
 */
function sampleHalftoneInk(
  x: number,
  y: number,
  inkDensity: number,
  cellPx: number,
  cosA: number,
  sinA: number,
  dotShape: DotShape
): boolean {
  if (inkDensity <= 0.025) return false;
  if (inkDensity >= 0.975) return true;

  const rx = (x * cosA + y * sinA) / cellPx;
  const ry = (-x * sinA + y * cosA) / cellPx;

  if (inkDensity <= 0.5) {
    const fx = (rx - Math.floor(rx)) * 2 - 1;
    const fy = (ry - Math.floor(ry)) * 2 - 1;
    if (dotShape === 'circle') {
      const r = Math.sqrt((inkDensity * 4) / Math.PI);
      return fx * fx + fy * fy <= r * r;
    }
    if (dotShape === 'ellipse') {
      const r = Math.sqrt((inkDensity * 4) / Math.PI);
      const ex = fx * 0.82;
      const ey = fy * 1.22;
      return ex * ex + ey * ey <= r * r;
    }
    // Diamond
    const r = Math.sqrt(inkDensity * 2);
    return Math.abs(fx) + Math.abs(fy) <= r;
  } else {
    // Corner-centered knockout holes for > 50% density
    const openFraction = 1 - inkDensity;
    const srx = rx + 0.5;
    const sry = ry + 0.5;
    const fx = (srx - Math.floor(srx)) * 2 - 1;
    const fy = (sry - Math.floor(sry)) * 2 - 1;

    if (dotShape === 'circle') {
      const holeR = Math.sqrt((openFraction * 4) / Math.PI);
      return fx * fx + fy * fy >= holeR * holeR;
    }
    if (dotShape === 'ellipse') {
      const holeR = Math.sqrt((openFraction * 4) / Math.PI);
      const ex = fx * 0.82;
      const ey = fy * 1.22;
      return ex * ex + ey * ey >= holeR * holeR;
    }
    const holeR = Math.sqrt(openFraction * 2);
    return Math.abs(fx) + Math.abs(fy) >= holeR;
  }
}

interface InternalLayerDef {
  id: string;
  name: string;
  role: string;
  swatchHex: string;
  hasHalftone: boolean;
  defaultVisible: boolean;
  data: Uint8ClampedArray<ArrayBuffer> | null;
  byteLength: number;
  inkPixels: number;
}

function makeLayerDef(
  id: string,
  name: string,
  role: string,
  swatchHex: string,
  hasHalftone: boolean,
  defaultVisible: boolean,
  byteLength: number
): InternalLayerDef {
  return {
    id,
    name,
    role,
    swatchHex,
    hasHalftone,
    defaultVisible,
    data: null,
    byteLength,
    inkPixels: 0,
  };
}

function writePixel(
  layer: InternalLayerDef,
  offset: number,
  r: number,
  g: number,
  b: number,
  a: number
): void {
  if (a <= 0) return;
  let data = layer.data;
  if (!data) {
    data = new Uint8ClampedArray(layer.byteLength);
    layer.data = data;
  }
  data[offset] = r;
  data[offset + 1] = g;
  data[offset + 2] = b;
  data[offset + 3] = a;
  if (a >= 128) layer.inkPixels++;
}

function rasterizeNoHalftoneMask(
  strokes: EraserStroke[] | undefined,
  w: number,
  h: number
): Uint8Array | null {
  if (!strokes || strokes.length === 0) return null;
  const maskCanvas = createCanvas(w, h);
  const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const radius = Math.max(2, (stroke.sizePx / 600) * Math.max(w, h) * 0.5);
    if (stroke.brushType === 'square') {
      const stepPx = Math.max(1, radius * 0.4);
      for (let i = 0; i < stroke.points.length; i++) {
        const x0 = stroke.points[i].x * w;
        const y0 = stroke.points[i].y * h;
        if (i === 0) {
          ctx.fillRect(x0 - radius, y0 - radius, radius * 2, radius * 2);
          continue;
        }
        const pxPrev = stroke.points[i - 1].x * w;
        const pyPrev = stroke.points[i - 1].y * h;
        const dist = Math.hypot(x0 - pxPrev, y0 - pyPrev);
        const steps = Math.max(1, Math.ceil(dist / stepPx));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const sx = pxPrev + (x0 - pxPrev) * t;
          const sy = pyPrev + (y0 - pyPrev) * t;
          ctx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
        }
      }
      continue;
    }

    ctx.lineWidth = radius * 2;
    ctx.beginPath();
    stroke.points.forEach((pt, idx) => {
      const px = pt.x * w;
      const py = pt.y * h;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (stroke.points.length === 1) {
      ctx.arc(stroke.points[0].x * w, stroke.points[0].y * h, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.stroke();
    }
  }

  const data = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4] >= 128) mask[i] = 1;
  }
  return mask;
}

function floodFillContiguousMask(
  w: number,
  h: number,
  seedNorm: { x: number; y: number },
  matches: (idx: number) => boolean
): Uint8Array {
  const total = w * h;
  const mask = new Uint8Array(total);
  const sx = Math.max(0, Math.min(w - 1, Math.round(seedNorm.x * w)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(seedNorm.y * h)));
  const startIdx = sy * w + sx;
  if (!matches(startIdx)) return mask;

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const idx = queue[head++];
    if (!matches(idx)) continue;
    mask[idx] = 1;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !visited[idx - 1]) {
      visited[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (x + 1 < w && !visited[idx + 1]) {
      visited[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && !visited[idx - w]) {
      visited[idx - w] = 1;
      queue[tail++] = idx - w;
    }
    if (y + 1 < h && !visited[idx + w]) {
      visited[idx + w] = 1;
      queue[tail++] = idx + w;
    }
  }
  return mask;
}

function applyNoHalftoneColorsToMask(
  existingMask: Uint8Array | null,
  colors: NoHalftoneColorRule[],
  src: Uint8ClampedArray,
  w: number,
  h: number
): Uint8Array | null {
  if (colors.length === 0) return existingMask;
  const totalPixels = w * h;
  const mask = existingMask ?? new Uint8Array(totalPixels);
  for (const rule of colors) {
    const [cr, cg, cb] = rule.rgb;
    const tol = rule.tolerance;
    if (rule.seed) {
      const areaMask = floodFillContiguousMask(w, h, rule.seed, (idx) => {
        const o = idx * 4;
        if (src[o + 3] <= 10) return false;
        return Math.hypot(src[o] - cr, src[o + 1] - cg, src[o + 2] - cb) <= tol;
      });
      for (let i = 0; i < totalPixels; i++) {
        if (areaMask[i] === 1) mask[i] = 1;
      }
    } else {
      for (let i = 0; i < totalPixels; i++) {
        if (mask[i] === 1) continue;
        const o = i * 4;
        if (src[o + 3] <= 10) continue;
        if (Math.hypot(src[o] - cr, src[o + 1] - cg, src[o + 2] - cb) <= tol) {
          mask[i] = 1;
        }
      }
    }
  }
  return mask;
}

function rasterizeBrushStrengthMask(
  strokes: EraserStroke[],
  w: number,
  h: number
): Float32Array {
  const strength = new Float32Array(w * h);
  if (strokes.length === 0) return strength;

  const maskCanvas = createCanvas(w, h);
  const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return strength;

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const radius = Math.max(2, (stroke.sizePx / 600) * Math.max(w, h) * 0.5);
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.brushType === 'soft') {
      ctx.filter = `blur(${Math.max(2, Math.round(radius * 0.45))}px)`;
    }

    if (stroke.brushType === 'square') {
      const stepPx = Math.max(1, radius * 0.4);
      for (let i = 0; i < stroke.points.length; i++) {
        const x0 = stroke.points[i].x * w;
        const y0 = stroke.points[i].y * h;
        if (i === 0) {
          ctx.fillRect(x0 - radius, y0 - radius, radius * 2, radius * 2);
          continue;
        }
        const pxPrev = stroke.points[i - 1].x * w;
        const pyPrev = stroke.points[i - 1].y * h;
        const dist = Math.hypot(x0 - pxPrev, y0 - pyPrev);
        const steps = Math.max(1, Math.ceil(dist / stepPx));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const sx = pxPrev + (x0 - pxPrev) * t;
          const sy = pyPrev + (y0 - pyPrev) * t;
          ctx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
        }
      }
      ctx.restore();
      continue;
    }

    ctx.lineWidth = radius * 2;
    ctx.beginPath();
    stroke.points.forEach((pt, idx) => {
      const px = pt.x * w;
      const py = pt.y * h;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (stroke.points.length === 1) {
      ctx.arc(stroke.points[0].x * w, stroke.points[0].y * h, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.stroke();
    }
    ctx.restore();
  }

  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i++) {
    strength[i] = data[i * 4 + 3] / 255;
  }
  return strength;
}

/** Closes 1-2 px interior pinholes/halftone gaps in a binary region mask without growing outer boundaries. */
function closeSmallMaskHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const total = w * h;
  const dilated = new Uint8Array(total);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (mask[idx] === 1) {
        dilated[idx] = 1;
        continue;
      }
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);
      let hit = false;
      for (let ny = y0; ny <= y1 && !hit; ny++) {
        const nrow = ny * w;
        for (let nx = x0; nx <= x1; nx++) {
          if (mask[nrow + nx] === 1) {
            hit = true;
            break;
          }
        }
      }
      if (hit) dilated[idx] = 1;
    }
  }

  const closed = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (dilated[idx] === 0) continue;
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);
      let allSet = true;
      for (let ny = y0; ny <= y1 && allSet; ny++) {
        const nrow = ny * w;
        for (let nx = x0; nx <= x1; nx++) {
          if (dilated[nrow + nx] === 0) {
            allSet = false;
            break;
          }
        }
      }
      if (allSet) closed[idx] = 1;
    }
  }

  return closed;
}

/**
 * Applies user-authored manual halftone rules (by picked color or brushed region) across
 * all separated layers using the active Right Sidebar Halftone & Ink controls.
 */
function applyManualHalftoneRulesToLayers(params: {
  layersList: InternalLayerDef[];
  src: Uint8ClampedArray;
  w: number;
  h: number;
  rules: ManualHalftoneRule[];
  noHalftoneMask: Uint8Array | null;
  settings: HalftoneSettings;
  cellPx: number;
  cosA: number;
  sinA: number;
}): number {
  const { layersList, src, w, h, rules, noHalftoneMask, settings, cellPx, cosA, sinA } = params;
  if (rules.length === 0 || layersList.length === 0) return 0;

  const totalPixels = w * h;
  const visR = new Uint8Array(totalPixels);
  const visG = new Uint8Array(totalPixels);
  const visB = new Uint8Array(totalPixels);
  const visA = new Uint8Array(totalPixels);
  const artworkMask = new Uint8Array(totalPixels);

  // Build effective composited RGBA across layers bottom-to-top
  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let li = 0; li < layersList.length; li++) {
      const ld = layersList[li].data;
      if (!ld) continue;
      const la = ld[o + 3] / 255;
      if (la <= 0) continue;
      const lr = ld[o];
      const lg = ld[o + 1];
      const lb = ld[o + 2];
      const outA = la + a * (1 - la);
      if (outA > 0) {
        r = (lr * la + r * a * (1 - la)) / outA;
        g = (lg * la + g * a * (1 - la)) / outA;
        b = (lb * la + b * a * (1 - la)) / outA;
        a = outA;
      }
    }
    const ai = Math.round(Math.max(0, Math.min(255, a * 255)));
    visR[i] = Math.round(r);
    visG[i] = Math.round(g);
    visB[i] = Math.round(b);
    visA[i] = ai;
    if (ai > 12) artworkMask[i] = 1;
  }

  // Tie strength & fade slope cleanly to Right Sidebar Halftone & Ink sliders
  const ventFrac = settings.softnessVentilation / 100; // 0.12 .. 0.55
  const threshShift = (settings.darkThreshold - 58) / 100; // -0.23 .. +0.27
  const openAmount = Math.max(0.12, Math.min(0.82, ventFrac * 1.15 + threshShift * 0.45));
  const entireInkDensity = 1 - openAmount;
  const edgeMinDensity = Math.max(0.12, Math.min(0.45, 0.36 - ventFrac * 0.35 - threshShift * 0.15));
  const edgeGamma = Math.max(0.6, Math.min(1.45, 0.8 + ventFrac * 0.5 + threshShift * 0.25));

  let maxNeededEdgePx = settings.protectFineEdges ? 4 : 0;
  let needsArtworkEdgeDist = settings.protectFineEdges;
  for (const rule of rules) {
    if (rule.coverage === 'faded-edges') {
      needsArtworkEdgeDist = true;
      const px = Math.max(2, Math.round((rule.edgeWidthPct / 100) * Math.min(w, h) * 0.22));
      if (px > maxNeededEdgePx) maxNeededEdgePx = px;
    }
  }
  const artworkEdgeDist = needsArtworkEdgeDist
    ? computeDistanceField(artworkMask, w, h, maxNeededEdgePx)
    : null;

  const targetDensity = new Float32Array(totalPixels).fill(2);

  for (const rule of rules) {
    const maxEdgePx = Math.max(2, Math.round((rule.edgeWidthPct / 100) * Math.min(w, h) * 0.22));

    if (rule.kind === 'color') {
      const [tr, tg, tb] = rule.rgb;
      const tol = rule.tolerance;
      const matchesPixel = (i: number): boolean => {
        const o = i * 4;
        const matchVis =
          visA[i] > 12 && Math.hypot(visR[i] - tr, visG[i] - tg, visB[i] - tb) <= tol;
        const matchSrc =
          src[o + 3] > 12 && Math.hypot(src[o] - tr, src[o + 1] - tg, src[o + 2] - tb) <= tol;
        return matchVis || matchSrc;
      };

      let colorMask: Uint8Array;
      if (rule.seed) {
        colorMask = floodFillContiguousMask(w, h, rule.seed, matchesPixel);
      } else {
        colorMask = new Uint8Array(totalPixels);
        for (let i = 0; i < totalPixels; i++) {
          if (matchesPixel(i)) colorMask[i] = 1;
        }
      }

      if (rule.coverage === 'entire') {
        for (let i = 0; i < totalPixels; i++) {
          if (colorMask[i] === 0 || visA[i] <= 12) continue;
          if (settings.protectFineEdges && artworkEdgeDist && artworkEdgeDist[i] < 1.2 && visA[i] > 200) {
            continue;
          }
          if (entireInkDensity < targetDensity[i]) {
            targetDensity[i] = entireInkDensity;
          }
        }
      } else {
        const closedColorMask = closeSmallMaskHoles(colorMask, w, h);
        const dist = computeDistanceField(closedColorMask, w, h, maxEdgePx);
        for (let i = 0; i < totalPixels; i++) {
          if (colorMask[i] === 0 || visA[i] <= 12) continue;
          const edgeT = Math.min(1, dist[i] / maxEdgePx);
          if (edgeT < 0.98) {
            const d = edgeMinDensity + (1 - edgeMinDensity) * Math.pow(edgeT, edgeGamma);
            if (d < targetDensity[i]) targetDensity[i] = d;
          }
        }
      }
    } else {
      const brushStrength = rasterizeBrushStrengthMask(rule.strokes, w, h);

      if (rule.coverage === 'entire') {
        for (let i = 0; i < totalPixels; i++) {
          if (visA[i] <= 12 || brushStrength[i] <= 0.04) continue;
          if (settings.protectFineEdges && artworkEdgeDist && artworkEdgeDist[i] < 1.2 && visA[i] > 200) {
            continue;
          }
          const effectiveOpen = openAmount * brushStrength[i];
          const d = 1 - effectiveOpen;
          if (d < 0.985 && d < targetDensity[i]) {
            targetDensity[i] = d;
          }
        }
      } else {
        const brushedMask = new Uint8Array(totalPixels);
        let touchesOuterEdge = false;
        for (let i = 0; i < totalPixels; i++) {
          if (brushStrength[i] >= 0.25 && visA[i] > 12) {
            brushedMask[i] = 1;
            if ((artworkEdgeDist && artworkEdgeDist[i] < maxEdgePx * 0.92) || visA[i] < 240) {
              touchesOuterEdge = true;
            }
          }
        }
        const brushDist = !touchesOuterEdge
          ? computeDistanceField(brushedMask, w, h, maxEdgePx)
          : null;
        for (let i = 0; i < totalPixels; i++) {
          if (brushedMask[i] === 0) continue;
          const edgeT = touchesOuterEdge
            ? Math.min(
                artworkEdgeDist ? artworkEdgeDist[i] / maxEdgePx : 1,
                visA[i] / 255
              )
            : Math.min(1, (brushDist ? brushDist[i] : maxEdgePx) / maxEdgePx);
          if (edgeT < 0.98) {
            const d = edgeMinDensity + (1 - edgeMinDensity) * Math.pow(edgeT, edgeGamma);
            if (d < targetDensity[i]) targetDensity[i] = d;
          }
        }
      }
    }
  }

  let manualHalftonedPixels = 0;
  for (let i = 0; i < totalPixels; i++) {
    const td = targetDensity[i];
    if (td > 1.0) continue;
    if (noHalftoneMask && noHalftoneMask[i] === 1) continue;

    const x = i % w;
    const y = (i - x) / w;
    const keepDot = sampleHalftoneInk(x, y, td, cellPx, cosA, sinA, settings.dotShape);
    manualHalftonedPixels++;

    const o = i * 4;
    for (let li = 0; li < layersList.length; li++) {
      const layerDef = layersList[li];
      const layerData = layerDef.data;
      if (!layerData) continue;
      const prevA = layerData[o + 3];
      if (prevA === 0) continue;

      if (!keepDot) {
        if (prevA >= 128) layerDef.inkPixels = Math.max(0, layerDef.inkPixels - 1);
        layerData[o + 3] = 0;
        layerDef.hasHalftone = true;
      } else if (settings.hardAlphaDTF || prevA < 245) {
        if (prevA < 128) layerDef.inkPixels++;
        layerData[o + 3] = 255;
      }
    }
  }

  return manualHalftonedPixels;
}

/**
 * Core DTF Transfer Renderer.
 * Runs cleanly at interactive preview resolution (~1400px wide) OR at full 300 DPI
 * actual print pixel resolution (e.g., 3300 x 2040 px) with identical physical halftone LPI!
 */
export async function renderDtfTransfer(params: {
  design: DesignAsset;
  variation: GarmentVariation;
  settings: HalftoneSettings;
  widthInches: number;
  dpi?: number;
  maxWorkingWidth?: number; // omit for full 300 DPI export!
  retainSourceResolution?: boolean;
  layerOverrides?: Record<string, LayerOverride>;
  skipUnderbase?: boolean;
  extraNoHalftoneStrokes?: EraserStroke[];
  extraNoHalftoneColors?: NoHalftoneColorRule[];
  extraManualHalftoneRules?: ManualHalftoneRule[];
}): Promise<DtfRenderResult> {
  const {
    design,
    variation,
    settings,
    widthInches: rawWidthInches,
    dpi: rawDpi = 300,
    maxWorkingWidth,
    retainSourceResolution = false,
    layerOverrides = {},
    skipUnderbase = false,
    extraNoHalftoneStrokes,
    extraNoHalftoneColors,
    extraManualHalftoneRules,
  } = params;

  const widthInches =
    Number.isFinite(rawWidthInches) && rawWidthInches > 0 ? rawWidthInches : design.defaultWidthInches || 10;
  const dpi = Number.isFinite(rawDpi) && rawDpi > 0 ? rawDpi : 300;

  const cropped = await loadCroppedSource(design.sourceUrl, Boolean(design.preserveExactCanvas));
  const safeAspect = Number.isFinite(cropped.aspectRatio) && cropped.aspectRatio > 0 ? cropped.aspectRatio : 1;
  const heightInches = widthInches / safeAspect;
  const exportWidthPx = Math.max(100, Math.round(widthInches * dpi));
  const exportHeightPx = Math.max(100, Math.round(heightInches * dpi));

  let w = exportWidthPx;
  let h = exportHeightPx;
  if (retainSourceResolution) {
    w = cropped.width;
    h = cropped.height;
    if (settings.enabled && Math.max(w, h) < 1120) {
      const targetMax = Math.min(Math.max(exportWidthPx, exportHeightPx), 1120);
      if (targetMax > Math.max(w, h)) {
        const upScale = targetMax / Math.max(w, h);
        w = Math.max(1, Math.round(w * upScale));
        h = Math.max(1, Math.round(h * upScale));
      }
    }
  } else if (maxWorkingWidth && Math.max(w, h) > maxWorkingWidth) {
    const scale = maxWorkingWidth / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  // Enforce safe browser canvas dimension and pixel-area ceilings
  const needsOuterRim =
    variation === 'black' &&
    (settings.blackShirtKeyline ||
      (design.kind === 'full-color' && settings.blackShirtColorStyle === 'vivid-lift') ||
      (design.kind === 'typographic-graphic' &&
        settings.blackShirtTypographicStyle === 'vivid-royal'));

  let drawW = w;
  let drawH = h;
  let rimPadPx = 0;
  if (needsOuterRim) {
    const keylineMm = Math.max(0.2, Math.min(8, settings.blackShirtKeylineWidthMm ?? 1.1));
    const baseWorkingPpi = drawW / widthInches;
    rimPadPx = Math.ceil((keylineMm / 25.4) * baseWorkingPpi) + 4;
    w = drawW + rimPadPx * 2;
    h = drawH + rimPadPx * 2;
  }

  const MAX_CANVAS_DIM = 8192;
  const MAX_CANVAS_AREA = 33_554_432;
  if (w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM) {
    const dimScale = MAX_CANVAS_DIM / Math.max(w, h);
    w = Math.max(1, Math.round(w * dimScale));
    h = Math.max(1, Math.round(h * dimScale));
    if (rimPadPx > 0) rimPadPx = Math.round(rimPadPx * dimScale);
  }
  if (w * h > MAX_CANVAS_AREA) {
    const areaScale = Math.sqrt(MAX_CANVAS_AREA / (w * h));
    w = Math.max(1, Math.round(w * areaScale));
    h = Math.max(1, Math.round(h * areaScale));
    if (rimPadPx > 0) rimPadPx = Math.round(rimPadPx * areaScale);
  }
  if (rimPadPx > 0) {
    rimPadPx = Math.min(rimPadPx, Math.floor(Math.min(w, h) / 3));
    drawW = Math.max(1, w - rimPadPx * 2);
    drawH = Math.max(1, h - rimPadPx * 2);
  } else {
    drawW = w;
    drawH = h;
  }

  let hasSrcAlpha = false;
  if (rimPadPx > 0) {
    const cctx = cropped.canvas.getContext('2d', { willReadFrequently: true });
    if (cctx) {
      const cData = cctx.getImageData(0, 0, cropped.width, cropped.height).data;
      for (let i = 3; i < cData.length; i += 4) {
        if (cData[i] < 245) {
          hasSrcAlpha = true;
          break;
        }
      }
    }
  }

  // Draw cropped original onto working canvas (with optional bleed margin for outer separation rim)
  const origCanvas = createCanvas(w, h);
  const octx = origCanvas.getContext('2d', { willReadFrequently: true })!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  if (rimPadPx > 0 && !hasSrcAlpha && !design.preserveOpaqueBackground) {
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, w, h);
  }
  octx.drawImage(cropped.canvas, rimPadPx, rimPadPx, drawW, drawH);

  const srcImageData = octx.getImageData(0, 0, w, h);
  const src = srcImageData.data;
  const totalPixels = w * h;
  const byteLength = totalPixels * 4;

  // Physical scale: pixels per inch at current working resolution
  const workingPpi = drawW / widthInches;
  const cellPx = Math.max(2.6, workingPpi / Math.max(16, settings.lpi));
  const angleRad = (settings.angle * Math.PI) / 180;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  if (rimPadPx === 0) {
    for (let i = 3; i < src.length; i += 4) {
      if (src[i] < 245) {
        hasSrcAlpha = true;
        break;
      }
    }
  }

  const combinedNoHalftone = [
    ...(design.noHalftoneStrokes ?? []),
    ...(extraNoHalftoneStrokes ?? []),
  ];
  const combinedNoHalftoneColors = [
    ...(design.noHalftoneColors ?? []),
    ...(extraNoHalftoneColors ?? []),
  ];
  const strokeNoHalftoneMask = rasterizeNoHalftoneMask(combinedNoHalftone, w, h);
  const noHalftoneMask = applyNoHalftoneColorsToMask(
    strokeNoHalftoneMask,
    combinedNoHalftoneColors,
    src,
    w,
    h
  );

  const layersList: InternalLayerDef[] = [];
  let artworkPixelCount = 0;
  let halftonedDarkPixels = 0;
  let interiorMaskForMetrics: Uint8Array | null = null;

  if (design.kind === 'full-color') {
    // ------------------------------------------------------------------
    // DESIGN TYPE 3: FULL-COLOR DTF ARTWORK (Uploaded color graphics & prep-edited art)
    // Automatically knocks out opaque white backgrounds, protects sharp edges, applies soft-hand
    // dark halftone ventilation, and adapts across 3 dark-shirt ink modes.
    // ------------------------------------------------------------------
    const exteriorWhite =
      !hasSrcAlpha && !design.preserveOpaqueBackground
        ? computeExteriorBackgroundMask(src, w, h, 234)
        : null;
    const fgMask = new Uint8Array(totalPixels);
    const darkMask = new Uint8Array(totalPixels);
    const darkThreshLum = Math.round(((100 - settings.darkThreshold) / 100) * 145) + 18;

    for (let i = 0; i < totalPixels; i++) {
      if (exteriorWhite && exteriorWhite[i]) continue;
      const o = i * 4;
      const a = src[o + 3];
      const alphaOut = settings.hardAlphaDTF ? (a >= 128 ? 255 : 0) : a;
      if (alphaOut <= 8) continue;
      fgMask[i] = 1;
    }

    if (exteriorWhite) {
      const inwardDist = computeDistanceField(fgMask, w, h, 3);
      for (let i = 0; i < totalPixels; i++) {
        if (!fgMask[i] || inwardDist[i] > 1.2) continue;
        const o = i * 4;
        const r = src[o];
        const g = src[o + 1];
        const b = src[o + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (lum > 195 && chroma < 24) {
          fgMask[i] = 0;
        }
      }
    }

    let lumSum = 0;
    for (let i = 0; i < totalPixels; i++) {
      if (!fgMask[i]) continue;
      const o = i * 4;
      const a = src[o + 3];
      const alphaOut = settings.hardAlphaDTF ? (a >= 128 ? 255 : 0) : a;
      artworkPixelCount++;
      const lum = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
      lumSum += lum;
      if (lum < darkThreshLum && alphaOut >= 180) {
        darkMask[i] = 1;
      }
    }
    const meanFgLum = artworkPixelCount > 0 ? lumSum / artworkPixelCount : 128;

    const edgeProtectPx = Math.max(
      2,
      (settings.protectFineEdges ? 0.08 : 0.025) * workingPpi
    );
    const transitionBandPx = Math.max(2, 0.045 * workingPpi);
    const maxInteriorDist = Math.ceil(edgeProtectPx + transitionBandPx + 4);
    const darkDist = settings.enabled ? computeDistanceField(darkMask, w, h, maxInteriorDist) : null;
    const fgDist =
      variation === 'black' &&
        (settings.blackShirtColorStyle === 'vivid-lift' ||
          settings.blackShirtColorStyle === 'crisp-white-silver')
        ? computeDistanceField(fgMask, w, h, maxInteriorDist)
        : null;
    interiorMaskForMetrics = fgMask;

    const colorStyle = variation === 'black' ? settings.blackShirtColorStyle : null;
    const isKnockout = colorStyle === 'knockout-halftone';
    const isVividLift = colorStyle === 'vivid-lift';
    const isWhiteSilver = colorStyle === 'crisp-white-silver';
    const needKeyline = variation === 'black' && (settings.blackShirtKeyline || isVividLift);

    let outerDist: Float32Array | null = null;
    const keylineMm = Math.max(0.2, Math.min(8, settings.blackShirtKeylineWidthMm ?? 1.1));
    const keylinePx = Math.max(1, (keylineMm / 25.4) * workingPpi);
    if (needKeyline) {
      const invFg = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) invFg[i] = fgMask[i] ? 0 : 1;
      outerDist = computeDistanceField(invFg, w, h, Math.ceil(keylinePx + 2));
    }

    const layerKeyline = makeLayerDef(
      'color-outer-keyline',
      'Black-Shirt Separation Contour',
      'Crisp outer white trim helping dark edges separate cleanly on dark fabric',
      '#FFFFFF',
      false,
      needKeyline,
      byteLength
    );
    const layerBlackKnockout = makeLayerDef(
      'color-black-knockout',
      'Deep Black Knockout (Shirt Fabric)',
      'Off by default on black shirts so black cotton forms deep dark fills cleanly',
      '#14171F',
      true,
      false,
      byteLength
    );
    const layerWhiteKnockout = makeLayerDef(
      'color-white-knockout',
      'White Highlights (Shirt Knockout)',
      'Off by default on white shirts so white cotton forms highlights with zero white ink',
      '#FFFFFF',
      false,
      false,
      byteLength
    );
    const layerWhiteHighlights = makeLayerDef(
      'color-white-highlights',
      'White Base & Highlights',
      'Opaque bright white DTF ink for white artwork highlights on dark fabric',
      '#FFFFFF',
      false,
      true,
      byteLength
    );
    const layerLightHalftone = makeLayerDef(
      'color-light-halftone',
      'Neutral Shading — 45° Halftone',
      'Midtone neutral grays converted into crisp 45° halftone dots tapering into white cotton',
      '#181B22',
      true,
      true,
      byteLength
    );
    const layerMidtoneHalftone = makeLayerDef(
      'color-midtone-halftone',
      'Midtone Silver-Slate — 45° Halftone',
      'Tonal highlights and shadows converted into crisp 45° silver-slate halftone dots',
      '#94A3B8',
      true,
      true,
      byteLength
    );
    const layerDarkHalftone = makeLayerDef(
      'color-dark-halftone',
      isKnockout
        ? 'Midtone & Shadow Transition — 45° Halftone'
        : isVividLift
          ? 'Lifted Heavy Fills — Soft-Hand Halftone'
          : isWhiteSilver
            ? 'Heavy White Fill — Soft-Hand Halftone'
            : 'Heavy Dark Fills — Soft-Hand Halftone',
      isKnockout
        ? 'Midtone highlights & transition shadows tapered via 45° halftone dots onto dark cotton'
        : isVividLift
          ? 'Color-lifted heavy fills ventilated with angled halftone dots for breathable fabric feel'
          : isWhiteSilver
            ? 'Large white fills ventilated with angled halftone dots for soft dark-garment hand'
            : 'Large dark color fills ventilated with angled halftone dots for breathable fabric feel',
      isKnockout ? '#E2E8F0' : isVividLift ? '#3B82F6' : isWhiteSilver ? '#F4F7FC' : '#1E2430',
      true,
      true,
      byteLength
    );
    const layerColorArtwork = makeLayerDef(
      'color-primary-artwork',
      isKnockout
        ? 'Vibrant Color Artwork & Crisp Edges'
        : isVividLift
          ? 'Vivid Lifted Artwork & Edges'
          : isWhiteSilver
            ? 'Crisp White Detail & Edges'
            : 'Full-Color Artwork & Crisp Edges',
      isKnockout
        ? 'Vibrant true-color DTF ink with protected crisp edges over dark-shirt halftone knockouts'
        : isVividLift
          ? 'Dark-garment lifted RGB colors with sharp typography and linework protection'
          : isWhiteSilver
            ? 'Crisp DTF white ink details and fine outlines adapted for black fabric'
            : 'True-color DTF graphic with protected sharp edges and transparent knockouts',
      isVividLift ? '#60A5FA' : isWhiteSilver ? '#F4F7FC' : '#3B82F6',
      false,
      true,
      byteLength
    );

    const ventFraction = settings.enabled ? settings.softnessVentilation / 100 : 0;
    const interiorInkDensity = Math.max(0.35, Math.min(0.96, 1 - ventFraction));

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const o = i * 4;

        if (outerDist && !fgMask[i] && outerDist[i] > 0 && outerDist[i] <= keylinePx) {
          writePixel(layerKeyline, o, 255, 255, 255, 255);
        }

        if (!fgMask[i]) continue;

        const r = src[o];
        const g = src[o + 1];
        const b = src[o + 2];
        const a = settings.hardAlphaDTF ? (src[o + 3] >= 128 ? 255 : 0) : src[o + 3];
        if (a <= 8) continue;

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        const isSolidOverride = Boolean(noHalftoneMask && noHalftoneMask[i]);

        if (isKnockout) {
          if (chroma < 28 && lum >= 226) {
            writePixel(layerWhiteHighlights, o, 255, 255, 255, a);
          } else if (chroma < 32 && lum >= darkThreshLum) {
            if (isSolidOverride) {
              writePixel(layerColorArtwork, o, r, g, b, a);
            } else {
              const t = (lum - darkThreshLum) / Math.max(1, 226 - darkThreshLum);
              const whiteDensity = Math.pow(t, 0.88);
              halftonedDarkPixels++;
              if (!settings.enabled) {
                const alphaWhite = Math.round(whiteDensity * a);
                writePixel(
                  layerDarkHalftone,
                  o,
                  250,
                  252,
                  255,
                  settings.hardAlphaDTF ? (alphaWhite > 120 ? 255 : 0) : alphaWhite
                );
              } else if (sampleHalftoneInk(x, y, whiteDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerDarkHalftone, o, 250, 252, 255, settings.hardAlphaDTF ? 255 : a);
              }
            }
          } else if (chroma < 38 && lum < darkThreshLum) {
            halftonedDarkPixels++;
            if (
              !settings.enabled ||
              !darkDist ||
              darkDist[i] <= edgeProtectPx ||
              sampleHalftoneInk(x, y, interiorInkDensity, cellPx, cosA, sinA, settings.dotShape)
            ) {
              writePixel(layerBlackKnockout, o, r, g, b, a);
            }
          } else if (lum < darkThreshLum + 55) {
            if (isSolidOverride) {
              writePixel(layerColorArtwork, o, r, g, b, a);
            } else {
              halftonedDarkPixels++;
              const t = Math.max(
                0,
                Math.min(1, (lum - darkThreshLum * 0.4) / Math.max(1, darkThreshLum * 0.6 + 55))
              );
              const colorDensity = 0.1 + Math.pow(t, 0.85) * (0.94 - 0.1);
              const [lr, lg, lb] = liftColorForDarkGarment(r, g, b);
              const cr = Math.round(r * 0.6 + lr * 0.4);
              const cg = Math.round(g * 0.6 + lg * 0.4);
              const cb = Math.round(b * 0.6 + lb * 0.4);
              if (!settings.enabled) {
                const alphaShadow = Math.round(colorDensity * a);
                writePixel(
                  layerDarkHalftone,
                  o,
                  cr,
                  cg,
                  cb,
                  settings.hardAlphaDTF ? (alphaShadow >= 128 ? 255 : 0) : alphaShadow
                );
              } else if (sampleHalftoneInk(x, y, colorDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerDarkHalftone, o, cr, cg, cb, settings.hardAlphaDTF ? 255 : a);
              }
            }
          } else if (
            !isSolidOverride &&
            settings.enabled &&
            darkDist &&
            darkMask[i] &&
            darkDist[i] > edgeProtectPx
          ) {
            halftonedDarkPixels++;
            const ramp = Math.min(1, (darkDist[i] - edgeProtectPx) / transitionBandPx);
            const targetDensity = 0.92 - ramp * (0.92 - interiorInkDensity);
            if (sampleHalftoneInk(x, y, targetDensity, cellPx, cosA, sinA, settings.dotShape)) {
              writePixel(layerDarkHalftone, o, r, g, b, a);
            }
          } else {
            writePixel(layerColorArtwork, o, r, g, b, a);
          }
        } else if (isVividLift) {
          const [lr, lg, lb] = liftColorForDarkGarment(r, g, b);
          const inHeavyFill = Boolean(
            !isSolidOverride &&
            settings.enabled &&
            fgDist &&
            fgDist[i] > edgeProtectPx &&
            (darkMask[i] || lum < 165)
          );
          if (inHeavyFill && fgDist) {
            halftonedDarkPixels++;
            const ramp = Math.min(1, (fgDist[i] - edgeProtectPx) / transitionBandPx);
            const targetDensity = 0.92 - ramp * (0.92 - interiorInkDensity);
            if (sampleHalftoneInk(x, y, targetDensity, cellPx, cosA, sinA, settings.dotShape)) {
              writePixel(layerDarkHalftone, o, lr, lg, lb, a);
            }
          } else {
            writePixel(layerColorArtwork, o, lr, lg, lb, a);
          }
        } else if (isWhiteSilver) {
          const useWhiteInk = meanFgLum < 175 ? lum < 145 : lum >= 185;
          if (isSolidOverride) {
            if (useWhiteInk) {
              writePixel(layerColorArtwork, o, 244, 247, 252, a);
            } else {
              writePixel(layerColorArtwork, o, 148, 163, 184, a);
            }
          } else if (useWhiteInk) {
            if (settings.enabled && fgDist && fgDist[i] > edgeProtectPx) {
              halftonedDarkPixels++;
              const ramp = Math.min(1, (fgDist[i] - edgeProtectPx) / transitionBandPx);
              const targetDensity = 0.9 - ramp * (0.9 - interiorInkDensity);
              if (sampleHalftoneInk(x, y, targetDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerDarkHalftone, o, 244, 247, 252, settings.hardAlphaDTF ? 255 : a);
              }
            } else {
              writePixel(layerColorArtwork, o, 244, 247, 252, a);
            }
          } else {
            halftonedDarkPixels++;
            const density =
              meanFgLum < 175
                ? 0.18 + Math.min(1, Math.max(0, (255 - lum) / 110)) * (0.85 - 0.18)
                : 0.14 + Math.min(1, Math.max(0, lum / 185)) * (0.86 - 0.14);
            if (!settings.enabled) {
              const alphaSilver = Math.round(density * a);
              writePixel(
                layerMidtoneHalftone,
                o,
                148,
                163,
                184,
                settings.hardAlphaDTF ? (alphaSilver >= 120 ? 255 : 0) : alphaSilver
              );
            } else if (sampleHalftoneInk(x, y, density, cellPx, cosA, sinA, settings.dotShape)) {
              writePixel(layerMidtoneHalftone, o, 148, 163, 184, settings.hardAlphaDTF ? 255 : a);
            }
          }
        } else {
          // White Shirt: knock out interior white highlights cleanly to cotton, halftone neutral shading,
          // ventilate heavy dark fills, and keep chromatic ink & crisp edges sharp.
          if (chroma < 28 && lum >= 228) {
            writePixel(layerWhiteKnockout, o, 255, 255, 255, a);
            if (lum < 236 && !isSolidOverride) {
              const darkness = (236 - lum) / Math.max(1, 236 - darkThreshLum);
              const inkDensity = Math.min(0.94, Math.pow(darkness, 0.92) * 0.92);
              halftonedDarkPixels++;
              if (!settings.enabled) {
                const alphaShade = Math.round(inkDensity * a);
                writePixel(
                  layerLightHalftone,
                  o,
                  22,
                  25,
                  31,
                  settings.hardAlphaDTF ? (alphaShade > 100 ? 255 : 0) : alphaShade
                );
              } else if (sampleHalftoneInk(x, y, inkDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerLightHalftone, o, 22, 25, 31, settings.hardAlphaDTF ? 255 : a);
              }
            }
          } else if (chroma < 28 && lum >= darkThreshLum && lum < 236) {
            if (isSolidOverride) {
              writePixel(layerColorArtwork, o, r, g, b, a);
            } else {
              const darkness = (236 - lum) / Math.max(1, 236 - darkThreshLum);
              const inkDensity = Math.min(0.94, Math.pow(darkness, 0.92) * 0.92);
              halftonedDarkPixels++;
              if (!settings.enabled) {
                const alphaShade = Math.round(inkDensity * a);
                writePixel(
                  layerLightHalftone,
                  o,
                  22,
                  25,
                  31,
                  settings.hardAlphaDTF ? (alphaShade > 100 ? 255 : 0) : alphaShade
                );
              } else if (sampleHalftoneInk(x, y, inkDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerLightHalftone, o, 22, 25, 31, settings.hardAlphaDTF ? 255 : a);
              }
            }
          } else if (
            !isSolidOverride &&
            settings.enabled &&
            darkDist &&
            darkMask[i] &&
            darkDist[i] > edgeProtectPx
          ) {
            halftonedDarkPixels++;
            const ramp = Math.min(1, (darkDist[i] - edgeProtectPx) / transitionBandPx);
            const targetDensity = 0.92 - ramp * (0.92 - interiorInkDensity);
            if (sampleHalftoneInk(x, y, targetDensity, cellPx, cosA, sinA, settings.dotShape)) {
              writePixel(layerDarkHalftone, o, r, g, b, a);
            }
          } else {
            writePixel(layerColorArtwork, o, r, g, b, a);
          }
        }
      }
    }

    if (needKeyline) layersList.push(layerKeyline);
    if (isKnockout) {
      layersList.push(layerWhiteHighlights, layerDarkHalftone, layerColorArtwork, layerBlackKnockout);
    } else if (isWhiteSilver) {
      layersList.push(layerMidtoneHalftone, layerDarkHalftone, layerColorArtwork);
    } else if (variation === 'white') {
      layersList.push(layerWhiteKnockout, layerLightHalftone, layerDarkHalftone, layerColorArtwork);
    } else {
      layersList.push(layerDarkHalftone, layerColorArtwork);
    }
  } else if (design.kind === 'typographic-graphic') {
    // ------------------------------------------------------------------
    // DESIGN TYPE 1: TYPOGRAPHIC / BRAND MARK (Happy Movers Group + Uploaded Graphic Marks)
    // ------------------------------------------------------------------
    const darkMask = new Uint8Array(totalPixels);
    const greyMask = new Uint8Array(totalPixels);
    const foregroundMask = new Uint8Array(totalPixels);
    const alphaStrength = new Float32Array(totalPixels);

    let darkR = 0;
    let darkG = 0;
    let darkB = 0;
    let darkCount = 0;
    let greyR = 0;
    let greyG = 0;
    let greyB = 0;
    let greyCount = 0;

    for (let i = 0; i < totalPixels; i++) {
      const o = i * 4;
      const srcAlpha = src[o + 3];
      if (srcAlpha < 16) continue;
      const r = src[o];
      const g = src[o + 1];
      const b = src[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const blueLead = b - (r + g) * 0.5;
      const distWhite = Math.hypot(255 - r, 255 - g, 255 - b);

      let a: number;
      if (hasSrcAlpha) {
        a = settings.hardAlphaDTF ? (srcAlpha >= 128 ? 1 : 0) : srcAlpha / 255;
      } else {
        if (lum > 240 && distWhite < 22) {
          continue;
        }
        // Smooth ramp out of white background to eliminate JPEG mosquito noise
        a = Math.min(1, Math.max(0, (distWhite - 18) / 26)) * (srcAlpha / 255);
        if (settings.hardAlphaDTF) {
          a = a >= 0.42 ? 1 : 0;
        }
      }
      if (a <= 0.02) continue;

      alphaStrength[i] = a;
      foregroundMask[i] = 1;
      artworkPixelCount++;

      // Classify dark primary ink vs lighter secondary elements
      if (lum < 158 || (blueLead > 16 && lum < 210)) {
        darkMask[i] = 1;
        darkR += r;
        darkG += g;
        darkB += b;
        darkCount++;
      } else {
        greyMask[i] = 1;
        greyR += r;
        greyG += g;
        greyB += b;
        greyCount++;
      }
    }

    // Distance field inside dark ink to protect thin strokes and crisp perimeters
    const edgeProtectInches = settings.protectFineEdges ? 0.095 : 0.025;
    const edgeProtectPx = Math.max(2, edgeProtectInches * workingPpi);
    const transitionBandPx = Math.max(2, 0.055 * workingPpi);
    const darkDist = computeDistanceField(
      darkMask,
      w,
      h,
      Math.ceil(edgeProtectPx + transitionBandPx + 4)
    );

    const isBuiltinMovers = design.id === 'happy-movers';
    // Detect enclosed interior white text inside the bottom loading bar ("LOADING.......")
    const barTextMask = new Uint8Array(totalPixels);
    if (isBuiltinMovers) {
      const exteriorWhite = computeExteriorBackgroundMask(src, w, h, 224);
      const barMinY = Math.floor(h * 0.76);
      const barMaxY = Math.floor(h * 0.96);
      const barMaxX = Math.floor(w * 0.65);
      for (let y = barMinY; y < barMaxY; y++) {
        const row = y * w;
        for (let x = 0; x < barMaxX; x++) {
          const idx = row + x;
          if (!exteriorWhite[idx] && !foregroundMask[idx] && src[idx * 4 + 3] >= 16) {
            barTextMask[idx] = 1;
          }
        }
      }
    }
    interiorMaskForMetrics = foregroundMask;

    // Optional outer keyline for Black Shirt Vivid Royal or when user toggles keyline
    const needKeyline =
      variation === 'black' &&
      (settings.blackShirtKeyline || settings.blackShirtTypographicStyle === 'vivid-royal');
    let keylineDist: Float32Array | null = null;
    const keylineMm = Math.max(0.2, Math.min(8, settings.blackShirtKeylineWidthMm ?? 1.1));
    const keylineWidthPx = Math.max(1, (keylineMm / 25.4) * workingPpi);
    if (needKeyline) {
      const invFg = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) invFg[i] = foregroundMask[i] ? 0 : 1;
      keylineDist = computeDistanceField(invFg, w, h, Math.ceil(keylineWidthPx + 2));
    }

    const sampledPrimary: [number, number, number] =
      !isBuiltinMovers && darkCount > 0
        ? [Math.round(darkR / darkCount), Math.round(darkG / darkCount), Math.round(darkB / darkCount)]
        : isBuiltinMovers
          ? [27, 40, 92]
          : [24, 28, 36];
    const sampledSecondary: [number, number, number] =
      !isBuiltinMovers && greyCount > 0
        ? [Math.round(greyR / greyCount), Math.round(greyG / greyCount), Math.round(greyB / greyCount)]
        : isBuiltinMovers
          ? [206, 211, 218]
          : [176, 184, 196];

    // Determine exact ink colors for White Shirt vs Black Shirt variation
    let primaryRgb: [number, number, number] = sampledPrimary;
    let primaryHex = rgbToHex(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    let secondaryRgb: [number, number, number] = sampledSecondary;
    let secondaryHex = rgbToHex(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]);
    let showBarHighlight = false;
    let barHighlightRgb: [number, number, number] = [255, 255, 255];

    if (variation === 'black') {
      if (settings.blackShirtTypographicStyle === 'inverted-white') {
        primaryRgb = [244, 247, 252]; // Crisp DTF White #F4F7FC
        primaryHex = '#F4F7FC';
        secondaryRgb = [138, 148, 166]; // Cool Metallic Slate #8A94A6
        secondaryHex = '#8A94A6';
        showBarHighlight = false;
      } else if (settings.blackShirtTypographicStyle === 'vivid-royal') {
        const primaryChroma =
          Math.max(sampledPrimary[0], sampledPrimary[1], sampledPrimary[2]) -
          Math.min(sampledPrimary[0], sampledPrimary[1], sampledPrimary[2]);
        primaryRgb =
          !isBuiltinMovers && primaryChroma >= 28
            ? liftColorForDarkGarment(sampledPrimary[0], sampledPrimary[1], sampledPrimary[2])
            : [59, 114, 246]; // Vibrant Royal Blue #3B72F6
        primaryHex = rgbToHex(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        secondaryRgb = [214, 220, 230]; // Bright Silver #D6DCE6
        secondaryHex = '#D6DCE6';
        showBarHighlight = isBuiltinMovers;
        barHighlightRgb = [255, 255, 255];
      } else {
        // athletic-silver
        primaryRgb = [226, 232, 240];
        primaryHex = '#E2E8F0';
        secondaryRgb = [116, 126, 144];
        secondaryHex = '#747E90';
        showBarHighlight = false;
      }
    }

    const layerKeyline = makeLayerDef(
      'keyline-halo',
      'Black-Shirt Separation Contour',
      'Crisp outer ink boundary so dark/colored fills pop off black fabric',
      '#FFFFFF',
      false,
      needKeyline,
      byteLength
    );
    const layerSecondary = makeLayerDef(
      'secondary-grey',
      isBuiltinMovers
        ? variation === 'white'
          ? 'Secondary Cool Grey (6 & Track)'
          : 'Secondary Silver-Slate (6 & Track)'
        : variation === 'white'
          ? 'Secondary Light Highlights & Accents'
          : 'Secondary Silver-Slate Accents',
      isBuiltinMovers
        ? 'Separated light numeral "6" and loading bar track'
        : 'Separated lighter ink accents and midtone elements',
      secondaryHex,
      false,
      true,
      byteLength
    );
    const layerDarkHalftone = makeLayerDef(
      'dark-halftone-fill',
      'Heavy Fill — Soft-Hand Halftone',
      'Interior of large dark shapes broken into breathable halftone dots for soft fabric feel',
      primaryHex,
      true,
      true,
      byteLength
    );
    const layerFineDetail = makeLayerDef(
      'crisp-typography',
      'Crisp Typography & Outer Edges',
      isBuiltinMovers
        ? 'Protected razor-sharp lettering (HAPPY MOVERS GROUP) and solid numeral rims'
        : 'Protected razor-sharp lettering and solid stroke rims',
      primaryHex,
      false,
      true,
      byteLength
    );
    const layerBarText = makeLayerDef(
      'bar-text-accent',
      'Loading Bar Text Fill',
      'Isolated interior "LOADING......." letters (knocked out by default on soft transfers)',
      '#FFFFFF',
      false,
      showBarHighlight,
      byteLength
    );

    // Target halftone density in heavy dark interior (1 - ventilation%)
    const ventFraction = settings.enabled ? settings.softnessVentilation / 100 : 0;
    const interiorInkDensity = Math.max(0.32, Math.min(0.95, 1 - ventFraction));

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const o = i * 4;

        // Keyline layer (underneath main artwork)
        if (keylineDist && !foregroundMask[i] && keylineDist[i] > 0 && keylineDist[i] <= keylineWidthPx) {
          writePixel(layerKeyline, o, 255, 255, 255, 255);
        }

        // Interior bar text ("LOADING.......")
        if (barTextMask[i]) {
          writePixel(layerBarText, o, barHighlightRgb[0], barHighlightRgb[1], barHighlightRgb[2], 255);
          continue;
        }

        const a = alphaStrength[i];
        if (a <= 0) continue;
        const alphaByte = Math.round(a * 255);

        if (greyMask[i]) {
          writePixel(layerSecondary, o, secondaryRgb[0], secondaryRgb[1], secondaryRgb[2], alphaByte);
          continue;
        }

        if (darkMask[i]) {
          const d = darkDist[i];
          const isSolidOverride = Boolean(noHalftoneMask && noHalftoneMask[i]);
          if (!settings.enabled || isSolidOverride || d <= edgeProtectPx) {
            // Protected fine text ("HAPPY MOVERS GROUP") and crisp outer rim (or solid override)
            writePixel(layerFineDetail, o, primaryRgb[0], primaryRgb[1], primaryRgb[2], alphaByte);
          } else {
            // Heavy interior dark area -> apply soft-hand halftone ventilation
            // Smoothly ramp from 0.88 at edge into target interiorInkDensity so edge joins feel organic
            const t = Math.min(1, (d - edgeProtectPx) / transitionBandPx);
            const targetDensity = 0.9 - t * (0.9 - interiorInkDensity);
            halftonedDarkPixels++;

            if (sampleHalftoneInk(x, y, targetDensity, cellPx, cosA, sinA, settings.dotShape)) {
              writePixel(
                layerDarkHalftone,
                o,
                primaryRgb[0],
                primaryRgb[1],
                primaryRgb[2],
                settings.hardAlphaDTF ? 255 : alphaByte
              );
            }
          }
        }
      }
    }

    // Order layers bottom-to-top for compositing & PSD stack
    if (needKeyline) layersList.push(layerKeyline);
    layersList.push(layerSecondary, layerDarkHalftone, layerFineDetail);
    if (layerBarText.inkPixels > 0) layersList.push(layerBarText);
  } else {
    // ------------------------------------------------------------------
    // DESIGN TYPE 2: SHADED ILLUSTRATION (Twin Laughing Masks + Uploaded Shaded Art)
    // ------------------------------------------------------------------
    const isBuiltinMasks = design.id === 'twin-masks';
    const exteriorWhite = hasSrcAlpha ? null : computeExteriorBackgroundMask(src, w, h, 232);
    const interiorMask = new Uint8Array(totalPixels);
    const deepDarkMask = new Uint8Array(totalPixels);

    // De-fringe 1px bright anti-aliased halo touching exterior white so Black Shirt has zero white crust
    const darkThreshLum = Math.round(((100 - settings.darkThreshold) / 100) * 145) + 18; // ~55-75 default
    for (let i = 0; i < totalPixels; i++) {
      if (exteriorWhite && exteriorWhite[i]) continue;
      const o = i * 4;
      if (src[o + 3] < 16) continue;
      const lum = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
      interiorMask[i] = 1;
      artworkPixelCount++;
      if (lum < darkThreshLum) {
        deepDarkMask[i] = 1;
      }
    }
    interiorMaskForMetrics = interiorMask;

    // Compute distance inside deep black areas to distinguish bold thin outlines vs wide fills
    const lineProtectPx = Math.max(
      1.8,
      (settings.protectFineEdges ? 0.068 : 0.022) * workingPpi
    );
    const lineTransitionPx = Math.max(2, 0.04 * workingPpi);
    const darkInteriorDist = computeDistanceField(
      deepDarkMask,
      w,
      h,
      Math.ceil(lineProtectPx + lineTransitionPx + 4)
    );

    // Compute outer distance from interiorMask for clean optional white contour on Black Shirt
    const needKeyline = variation === 'black' && settings.blackShirtKeyline;
    let outerDist: Float32Array | null = null;
    const keylineMm = Math.max(0.2, Math.min(8, settings.blackShirtKeylineWidthMm ?? 1.1));
    const keylinePx = Math.max(1, (keylineMm / 25.4) * workingPpi);
    if (needKeyline) {
      const invInterior = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) invInterior[i] = interiorMask[i] ? 0 : 1;
      outerDist = computeDistanceField(invInterior, w, h, Math.ceil(keylinePx + 2));
    }

    // Also compute 1-2px inward distance from exterior to clean outer edge anti-alias fringe
    const inwardDist = exteriorWhite ? computeDistanceField(interiorMask, w, h, 4) : null;

    const isBlackSilverKnockout =
      variation === 'black' && settings.blackShirtIllustrationStyle === 'silver-tint-knockout';
    const isBlackSoftKnockout =
      variation === 'black' &&
      (settings.blackShirtIllustrationStyle === 'knockout-soft' || isBlackSilverKnockout);

    const knockoutHighlightRgb: [number, number, number] = isBlackSilverKnockout
      ? [214, 222, 234]
      : [255, 255, 255];
    const knockoutHalftoneRgb: [number, number, number] = isBlackSilverKnockout
      ? [176, 186, 202]
      : [250, 252, 255];

    const layerOuterKeyline = makeLayerDef(
      'mask-outer-keyline',
      'Outer White Silhouette Contour',
      isBuiltinMasks
        ? 'Subtle bright trim framing the masks cleanly against black fabric'
        : 'Subtle bright trim framing the illustration cleanly against black fabric',
      '#F8FAFC',
      false,
      needKeyline,
      byteLength
    );
    const layerWhiteHighlights = makeLayerDef(
      'mask-highlights',
      variation === 'white'
        ? 'Interior White Highlights (Optional)'
        : isBlackSilverKnockout
          ? 'Silver-White Base & Highlights'
          : isBuiltinMasks
            ? 'Mask White Base & Highlights'
            : 'White Ink Base & Highlights',
      variation === 'white'
        ? 'Off by default on white shirts so cotton forms the highlights with zero white ink'
        : isBlackSilverKnockout
          ? 'Athletic metallic silver-white highlights for soft dark-garment transfers'
          : isBuiltinMasks
            ? 'Opaque bright white DTF ink for mask faces and bright specular highlights'
            : 'Opaque bright white DTF ink for bright highlights and solid fills',
      isBlackSilverKnockout ? '#D6DEE8' : '#FFFFFF',
      false,
      variation === 'black',
      byteLength
    );
    const layerMidtoneHalftone = makeLayerDef(
      'mask-midtone-halftone',
      isBlackSilverKnockout
        ? 'Shading Transition — Silver Halftone'
        : isBlackSoftKnockout
          ? 'Shading Transition — Halftoned White'
          : isBuiltinMasks
            ? 'Midtone Cheek & Brow Shading — Halftone'
            : 'Midtone Shading — 45° Halftone',
      isBlackSoftKnockout
        ? 'Ink tapers via 45° halftone dots so black cotton naturally creates the shading'
        : 'Smooth tonal shading converted into crisp 45° DTF halftone dots with transparent gaps',
      isBlackSilverKnockout ? '#B0BAC9' : isBlackSoftKnockout ? '#F4F6FA' : '#181B22',
      true,
      true,
      byteLength
    );
    const layerDarkHalftone = makeLayerDef(
      'mask-dark-halftone',
      isBlackSoftKnockout
        ? isBuiltinMasks
          ? 'Mouths & Deep Shadows — Fabric Knockout'
          : 'Deep Shadows — Fabric Knockout'
        : isBuiltinMasks
          ? 'Deep Shadows & Mouths — Soft-Hand Halftone'
          : 'Deep Shadows — Soft-Hand Halftone',
      isBlackSoftKnockout
        ? 'Black shirt fabric shows through deep shadows; light dot edge accent only'
        : 'Heavy dark areas ventilated with soft-hand halftone dots for flexible feel',
      isBlackSoftKnockout ? '#2A2F3A' : '#111318',
      true,
      !isBlackSoftKnockout,
      byteLength
    );
    const layerLinework = makeLayerDef(
      'mask-linework',
      isBlackSoftKnockout
        ? isBuiltinMasks
          ? 'Facial Linework (Shirt Knockout)'
          : 'Deep Linework (Shirt Knockout)'
        : 'Crisp Ink Linework & Outlines',
      isBlackSoftKnockout
        ? 'Knocked out by default on black shirts so black fabric draws dark lines and rims cleanly'
        : 'Protected crisp black outlines and fine dark contours',
      '#0E1015',
      false,
      !isBlackSoftKnockout,
      byteLength
    );

    const ventFraction = settings.enabled ? settings.softnessVentilation / 100 : 0;
    const darkVentDensity = Math.max(0.35, Math.min(0.95, 1 - ventFraction));

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const o = i * 4;

        // Outer white silhouette keyline on black shirts
        if (outerDist && !interiorMask[i] && outerDist[i] > 0 && outerDist[i] <= keylinePx) {
          writePixel(layerOuterKeyline, o, 248, 250, 252, 255);
        }

        if (!interiorMask[i]) continue;

        const r = src[o];
        const g = src[o + 1];
        const b = src[o + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const isSolidOverride = Boolean(noHalftoneMask && noHalftoneMask[i]);

        // De-fringe: pixels right on the outer silhouette boundary that are bright JPEG blur
        if (inwardDist && inwardDist[i] <= 1.2 && lum > 175) {
          continue;
        }

        if (isBlackSoftKnockout) {
          // ----------------------------------------------------------
          // BLACK SHIRT SOFT-KNOCKOUT MODE (Industry-Best DTF Technique)
          // Bright highlights -> solid white or silver-white ink
          // Midtone shading -> halftone dots shrinking into transparent black-shirt gaps
          // Deep black mouths & outlines -> transparent knockout (black cotton shows through!)
          // ----------------------------------------------------------
          if (lum >= 228) {
            writePixel(
              layerWhiteHighlights,
              o,
              knockoutHighlightRgb[0],
              knockoutHighlightRgb[1],
              knockoutHighlightRgb[2],
              255
            );
          } else if (lum >= darkThreshLum) {
            if (isSolidOverride) {
              const solidTone: [number, number, number] = isBlackSilverKnockout
                ? [Math.round(r * 0.84), Math.round(g * 0.87), Math.round(b * 0.92)]
                : [r, g, b];
              writePixel(layerMidtoneHalftone, o, solidTone[0], solidTone[1], solidTone[2], 255);
            } else {
              // Map luminance [darkThreshLum .. 228] -> halftone density [0.06 .. 0.96]
              const t = (lum - darkThreshLum) / Math.max(1, 228 - darkThreshLum);
              // Slight S-curve gamma so midtones look rich and sculptural on black cotton
              const whiteDensity = Math.pow(t, 0.88);
              halftonedDarkPixels++;

              if (!settings.enabled) {
                const a = Math.round(whiteDensity * 255);
                writePixel(
                  layerMidtoneHalftone,
                  o,
                  knockoutHalftoneRgb[0],
                  knockoutHalftoneRgb[1],
                  knockoutHalftoneRgb[2],
                  settings.hardAlphaDTF ? (a > 120 ? 255 : 0) : a
                );
              } else if (sampleHalftoneInk(x, y, whiteDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(
                  layerMidtoneHalftone,
                  o,
                  knockoutHalftoneRgb[0],
                  knockoutHalftoneRgb[1],
                  knockoutHalftoneRgb[2],
                  255
                );
              }
            }
          } else {
            // Deep dark regions: store in optional dark/linework layers (hidden by default in knockout mode
            // so the black cotton itself forms the deep black mouths & lines with zero heavy ink!)
            if (darkInteriorDist[i] <= lineProtectPx) {
              writePixel(layerLinework, o, 14, 16, 21, 255);
            } else {
              halftonedDarkPixels++;
              if (
                !settings.enabled ||
                isSolidOverride ||
                sampleHalftoneInk(x, y, 0.25, cellPx, cosA, sinA, settings.dotShape)
              ) {
                writePixel(layerDarkHalftone, o, 26, 30, 38, 255);
              }
            }
          }
        } else {
          // ----------------------------------------------------------
          // WHITE SHIRT VARIATION (or Black Shirt Full-Ink Halftone Mode)
          // ----------------------------------------------------------
          // On Black Shirt Full-Ink mode, paint a full opaque white mask base underneath
          if (variation === 'black') {
            writePixel(layerWhiteHighlights, o, 255, 255, 255, 255);
          } else if (lum >= 228) {
            // Store pure interior white highlights in their own toggleable layer (off by default on white shirts!)
            writePixel(layerWhiteHighlights, o, 255, 255, 255, 255);
          }

          if (lum < darkThreshLum) {
            // Deep dark ink: protect crisp outlines, halftone heavy mouth fills for soft hand-feel
            const d = darkInteriorDist[i];
            if (!settings.enabled || isSolidOverride || d <= lineProtectPx) {
              writePixel(layerLinework, o, 15, 17, 22, 255);
            } else {
              halftonedDarkPixels++;
              const ramp = Math.min(1, (d - lineProtectPx) / lineTransitionPx);
              const targetDensity = 0.92 - ramp * (0.92 - darkVentDensity);
              if (sampleHalftoneInk(x, y, targetDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerDarkHalftone, o, 17, 19, 24, 255);
              }
            }
          } else if (lum < 236) {
            if (isSolidOverride) {
              writePixel(layerMidtoneHalftone, o, r, g, b, 255);
            } else {
              // Smooth grey shading -> 45 deg crisp black halftone dots!
              const darkness = (236 - lum) / Math.max(1, 236 - darkThreshLum);
              // Boost subtle highlight shading slightly so delicate cheek gradients print cleanly on DTF
              const inkDensity = Math.min(0.94, Math.pow(darkness, 0.92) * 0.92);
              halftonedDarkPixels++;

              if (!settings.enabled) {
                const a = Math.round(inkDensity * 255);
                writePixel(layerMidtoneHalftone, o, 22, 24, 30, settings.hardAlphaDTF ? (a > 100 ? 255 : 0) : a);
              } else if (sampleHalftoneInk(x, y, inkDensity, cellPx, cosA, sinA, settings.dotShape)) {
                writePixel(layerMidtoneHalftone, o, 22, 25, 31, 255);
              }
            }
          }
        }
      }
    }

    if (needKeyline) layersList.push(layerOuterKeyline);
    layersList.push(layerWhiteHighlights, layerMidtoneHalftone, layerDarkHalftone, layerLinework);
  }

  // Apply user-authored Add Halftone rules (color pick or brushed region) on top of separated layers
  const combinedManualHalftones = [
    ...(design.manualHalftoneRules ?? []),
    ...(extraManualHalftoneRules ?? []),
  ];
  if (combinedManualHalftones.length > 0) {
    halftonedDarkPixels += applyManualHalftoneRulesToLayers({
      layersList,
      src,
      w,
      h,
      rules: combinedManualHalftones,
      noHalftoneMask,
      settings,
      cellPx,
      cosA,
      sinA,
    });
  }

  // Convert each internal layer to its own transparent HTMLCanvasElement
  const renderedLayers: RenderedLayer[] = layersList.map((layerDef) => {
    const lc = layerDef.data
      ? createCanvas(w, h)
      : retainSourceResolution
        ? createCanvas(1, 1)
        : createCanvas(w, h);
    if (layerDef.data) {
      const lctx = lc.getContext('2d')!;
      lctx.putImageData(new ImageData(layerDef.data, w, h), 0, 0);
    }

    const override = layerOverrides[layerDef.id];
    const visible = override !== undefined ? override.visible : layerDef.defaultVisible;
    const opacity = override !== undefined ? override.opacity : 100;

    return {
      id: layerDef.id,
      name: layerDef.name,
      role: layerDef.role,
      swatchHex: layerDef.swatchHex,
      hasHalftone: layerDef.hasHalftone,
      defaultVisible: layerDef.defaultVisible,
      visible,
      opacity,
      canvas: lc,
      inkPixels: layerDef.inkPixels,
      coveragePercent: artworkPixelCount > 0 ? (layerDef.inkPixels / totalPixels) * 100 : 0,
    };
  });

  // Composite all visible layers preserving true alpha transparency
  const compositeCanvas = createCanvas(w, h);
  const compCtx = compositeCanvas.getContext('2d', { willReadFrequently: !skipUnderbase })!;
  compCtx.clearRect(0, 0, w, h);

  const visibleNonEmptyDefs: Array<{ def: InternalLayerDef; opacity: number }> = [];
  for (let idx = 0; idx < renderedLayers.length; idx++) {
    const layer = renderedLayers[idx];
    const def = layersList[idx];
    if (!layer.visible || layer.opacity <= 0 || !def.data) continue;
    visibleNonEmptyDefs.push({ def, opacity: layer.opacity });
    compCtx.save();
    compCtx.globalAlpha = layer.opacity / 100;
    compCtx.drawImage(layer.canvas, 0, 0);
    compCtx.restore();
  }

  // Measure real final composite pixels & build the DTF White Underbase Inspection Map
  const canReadDirectLayer =
    skipUnderbase &&
    visibleNonEmptyDefs.length <= 1 &&
    (visibleNonEmptyDefs.length === 0 || visibleNonEmptyDefs[0].opacity === 100);
  const compData = canReadDirectLayer
    ? visibleNonEmptyDefs[0]?.def.data ?? null
    : compCtx.getImageData(0, 0, w, h).data;
  const underbaseCanvas = skipUnderbase ? createCanvas(1, 1) : createCanvas(w, h);
  const ubCtx = skipUnderbase ? null : underbaseCanvas.getContext('2d');
  const ubImg = ubCtx ? ubCtx.createImageData(w, h) : null;
  const ub = ubImg ? ubImg.data : null;

  let opaqueInkCount = 0;
  let interiorOpaqueInkCount = 0;
  let semiTransparentCount = 0;
  let sampledPixels = totalPixels;

  if (compData) {
    if (skipUnderbase && totalPixels > 2_000_000) {
      const step = 2;
      const weight = step * step;
      sampledPixels = 0;
      for (let y = 0; y < h; y += step) {
        const row = y * w;
        for (let x = 0; x < w; x += step) {
          const i = row + x;
          sampledPixels += weight;
          const a = compData[i * 4 + 3];
          if (a >= 128) {
            opaqueInkCount += weight;
            if (!interiorMaskForMetrics || interiorMaskForMetrics[i]) {
              interiorOpaqueInkCount += weight;
            }
          } else if (a > 12) {
            semiTransparentCount += weight;
          }
        }
      }
    } else {
      for (let i = 0; i < totalPixels; i++) {
        const o = i * 4;
        const a = compData[o + 3];
        if (a >= 128) {
          opaqueInkCount++;
          if (!interiorMaskForMetrics || interiorMaskForMetrics[i]) {
            interiorOpaqueInkCount++;
          }
          if (ub) {
            // Show white underbase deposit in crisp cyan-white highlight so user can inspect ink breathability
            ub[o] = 224;
            ub[o + 1] = 242;
            ub[o + 2] = 254;
            ub[o + 3] = 255;
          }
        } else if (a > 12) {
          semiTransparentCount++;
          if (ub) {
            // Flag any semi-transparent pixels in amber warning tint on the underbase map
            ub[o] = 245;
            ub[o + 1] = 158;
            ub[o + 2] = 11;
            ub[o + 3] = 210;
          }
        }
      }
    }
  }
  if (ubCtx && ubImg) {
    ubCtx.putImageData(ubImg, 0, 0);
  }

  const metricDenom = Math.max(1, sampledPixels);
  const totalInkPercent = (opaqueInkCount / metricDenom) * 100;
  const artworkAreaPercent = (artworkPixelCount / totalPixels) * 100;
  const openFabricPercent =
    artworkPixelCount > 0
      ? Math.max(0, Math.min(100, ((artworkPixelCount - interiorOpaqueInkCount) / artworkPixelCount) * 100))
      : 100;
  const halftonedDarkPercent =
    artworkPixelCount > 0 ? Math.min(100, (halftonedDarkPixels / artworkPixelCount) * 100) : 0;

  return {
    compositeCanvas,
    underbaseCanvas,
    croppedOriginalCanvas: origCanvas,
    layers: renderedLayers,
    aspectRatio: cropped.aspectRatio,
    metrics: {
      canvasWidth: w,
      canvasHeight: h,
      exportWidthPx,
      exportHeightPx,
      widthInches,
      heightInches,
      dpi,
      totalInkPercent,
      openFabricPercent,
      halftonedDarkPercent,
      artworkAreaPercent,
      hasSemiTransparentPixels: semiTransparentCount > metricDenom * 0.002,
    },
  };
}
