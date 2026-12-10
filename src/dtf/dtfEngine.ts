import type {
  DesignAsset,
  DotShape,
  DtfRenderResult,
  GarmentVariation,
  HalftoneSettings,
  LayerOverride,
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
  data: Uint8ClampedArray;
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
    data: new Uint8ClampedArray(byteLength),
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
  layer.data[offset] = r;
  layer.data[offset + 1] = g;
  layer.data[offset + 2] = b;
  layer.data[offset + 3] = a;
  if (a >= 128) layer.inkPixels++;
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
  layerOverrides?: Record<string, LayerOverride>;
  skipUnderbase?: boolean;
}): Promise<DtfRenderResult> {
  const {
    design,
    variation,
    settings,
    widthInches: rawWidthInches,
    dpi: rawDpi = 300,
    maxWorkingWidth,
    layerOverrides = {},
    skipUnderbase = false,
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
  if (maxWorkingWidth && Math.max(w, h) > maxWorkingWidth) {
    const scale = maxWorkingWidth / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  // Enforce safe browser canvas dimension and pixel-area ceilings
  const MAX_CANVAS_DIM = 8192;
  const MAX_CANVAS_AREA = 33_554_432;
  if (w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM) {
    const dimScale = MAX_CANVAS_DIM / Math.max(w, h);
    w = Math.max(1, Math.round(w * dimScale));
    h = Math.max(1, Math.round(h * dimScale));
  }
  if (w * h > MAX_CANVAS_AREA) {
    const areaScale = Math.sqrt(MAX_CANVAS_AREA / (w * h));
    w = Math.max(1, Math.round(w * areaScale));
    h = Math.max(1, Math.round(h * areaScale));
  }

  // Draw cropped original onto working canvas
  const origCanvas = createCanvas(w, h);
  const octx = origCanvas.getContext('2d', { willReadFrequently: true })!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(cropped.canvas, 0, 0, w, h);

  const srcImageData = octx.getImageData(0, 0, w, h);
  const src = srcImageData.data;
  const totalPixels = w * h;
  const byteLength = totalPixels * 4;

  // Physical scale: pixels per inch at current working resolution
  const workingPpi = w / widthInches;
  const cellPx = Math.max(2.6, workingPpi / Math.max(16, settings.lpi));
  const angleRad = (settings.angle * Math.PI) / 180;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  const layersList: InternalLayerDef[] = [];
  let artworkPixelCount = 0;
  let halftonedDarkPixels = 0;
  let interiorMaskForMetrics: Uint8Array | null = null;

  if (design.kind === 'full-color') {
    // ------------------------------------------------------------------
    // DESIGN TYPE 3: FULL-COLOR DTF ARTWORK (Uploaded color graphics & prep-edited art)
    // Preserves true RGB colors & transparency while applying optional hard 1-bit DTF alpha,
    // soft-hand dark halftone ventilation, and optional black-shirt separation contour.
    // ------------------------------------------------------------------
    const fgMask = new Uint8Array(totalPixels);
    const darkMask = new Uint8Array(totalPixels);
    const darkThreshLum = Math.round(((100 - settings.darkThreshold) / 100) * 120) + 12;

    for (let i = 0; i < totalPixels; i++) {
      const o = i * 4;
      const a = src[o + 3];
      const alphaOut = settings.hardAlphaDTF ? (a >= 128 ? 255 : 0) : a;
      if (alphaOut <= 8) continue;

      fgMask[i] = 1;
      artworkPixelCount++;
      const lum = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
      if (lum < darkThreshLum && alphaOut >= 180) {
        darkMask[i] = 1;
      }
    }

    const edgeProtectPx = Math.max(
      2,
      (settings.protectFineEdges ? 0.08 : 0.025) * workingPpi
    );
    const transitionBandPx = Math.max(2, 0.045 * workingPpi);
    const darkDist = settings.enabled
      ? computeDistanceField(darkMask, w, h, Math.ceil(edgeProtectPx + transitionBandPx + 4))
      : null;
    interiorMaskForMetrics = fgMask;

    const needKeyline = variation === 'black' && settings.blackShirtKeyline;
    let outerDist: Float32Array | null = null;
    const keylinePx = Math.max(2, 0.042 * workingPpi);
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
    const layerDarkHalftone = makeLayerDef(
      'color-dark-halftone',
      'Heavy Dark Fills — Soft-Hand Halftone',
      'Large dark color fills ventilated with angled halftone dots for breathable fabric feel',
      '#1E2430',
      true,
      true,
      byteLength
    );
    const layerColorArtwork = makeLayerDef(
      'color-primary-artwork',
      'Full-Color Artwork & Crisp Edges',
      'True-color DTF graphic with protected sharp edges and transparent knockouts',
      '#3B82F6',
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

        if (settings.enabled && darkDist && darkMask[i] && darkDist[i] > edgeProtectPx) {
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

    if (needKeyline) layersList.push(layerKeyline);
    layersList.push(layerDarkHalftone, layerColorArtwork);
  } else if (design.kind === 'typographic-graphic') {
    // ------------------------------------------------------------------
    // DESIGN TYPE 1: TYPOGRAPHIC / BRAND MARK (Happy Movers Group 2026->2027)
    // ------------------------------------------------------------------
    // Separate pixels cleanly into:
    //  1. Dark Navy Ink (HAPPY MOVERS GROUP, 202, 7, left loading bar fill)
    //     -> split via distance transform into:
    //        (a) Crisp Outlines & Fine Text (razor sharp)
    //        (b) Heavy Dark Fill — Soft-Hand Halftone (breathable angled halftone dots)
    //  2. Secondary Light Grey Elements (6 + right loading bar track)
    //  3. Interior Bar Text Knockout / Highlight ("LOADING......." inside bar)
    //  4. Optional Outer Separation Keyline (for Vivid Royal on Black Shirt)

    const darkMask = new Uint8Array(totalPixels);
    const greyMask = new Uint8Array(totalPixels);
    const foregroundMask = new Uint8Array(totalPixels);
    const alphaStrength = new Float32Array(totalPixels);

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

      if (lum > 240 && distWhite < 22) {
        continue;
      }

      // Smooth ramp out of white background to eliminate JPEG mosquito noise
      let a = Math.min(1, Math.max(0, (distWhite - 18) / 26)) * (srcAlpha / 255);
      if (settings.hardAlphaDTF) {
        a = a >= 0.42 ? 1 : 0;
      }
      if (a <= 0.02) continue;

      alphaStrength[i] = a;
      foregroundMask[i] = 1;
      artworkPixelCount++;

      // Classify dark navy vs cool light grey ("6" & right loading bar track)
      if (lum < 158 || (blueLead > 16 && lum < 210)) {
        darkMask[i] = 1;
      } else {
        greyMask[i] = 1;
      }
    }

    // Distance field inside dark ink to protect thin strokes ("HAPPY MOVERS GROUP",
    // thin borders around "LOADING.......", and crisp perimeter of "202" / "7")
    const edgeProtectInches = settings.protectFineEdges ? 0.095 : 0.025;
    const edgeProtectPx = Math.max(2, edgeProtectInches * workingPpi);
    const transitionBandPx = Math.max(2, 0.055 * workingPpi);
    const darkDist = computeDistanceField(
      darkMask,
      w,
      h,
      Math.ceil(edgeProtectPx + transitionBandPx + 4)
    );

    // Detect enclosed interior white text inside the bottom loading bar ("LOADING.......")
    const exteriorWhite = computeExteriorBackgroundMask(src, w, h, 224);
    const barTextMask = new Uint8Array(totalPixels);
    if (design.id === 'happy-movers') {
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
    const keylineWidthPx = Math.max(2, 0.045 * workingPpi);
    if (needKeyline) {
      const invFg = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) invFg[i] = foregroundMask[i] ? 0 : 1;
      keylineDist = computeDistanceField(invFg, w, h, Math.ceil(keylineWidthPx + 2));
    }

    // Determine exact ink colors for White Shirt vs Black Shirt variation
    let primaryRgb: [number, number, number] = [27, 40, 92]; // Deep brand navy #1B285C
    let primaryHex = '#1B285C';
    let secondaryRgb: [number, number, number] = [206, 211, 218]; // Clean cool grey #CED3DA
    let secondaryHex = '#CED3DA';
    let showBarHighlight = false;
    let barHighlightRgb: [number, number, number] = [255, 255, 255];

    if (variation === 'black') {
      if (settings.blackShirtTypographicStyle === 'inverted-white') {
        primaryRgb = [244, 247, 252]; // Crisp DTF White #F4F7FC
        primaryHex = '#F4F7FC';
        secondaryRgb = [138, 148, 166]; // Cool Metallic Slate #8A94A6
        secondaryHex = '#8A94A6';
        showBarHighlight = false; // Black shirt fabric creates razor-sharp "LOADING......." knockout!
      } else if (settings.blackShirtTypographicStyle === 'vivid-royal') {
        primaryRgb = [59, 114, 246]; // Vibrant Royal Blue #3B72F6
        primaryHex = '#3B72F6';
        secondaryRgb = [214, 220, 230]; // Bright Silver #D6DCE6
        secondaryHex = '#D6DCE6';
        showBarHighlight = true; // White "LOADING......." letters inside blue bar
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
      variation === 'white' ? 'Secondary Cool Grey (6 & Track)' : 'Secondary Silver-Slate (6 & Track)',
      'Separated light numeral "6" and loading bar track',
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
      'Protected razor-sharp lettering (HAPPY MOVERS GROUP) and solid numeral rims',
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
          if (!settings.enabled || d <= edgeProtectPx) {
            // Protected fine text ("HAPPY MOVERS GROUP") and crisp outer rim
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
    // DESIGN TYPE 2: SHADED ILLUSTRATION (Twin Laughing Masks)
    // ------------------------------------------------------------------
    // Exterior white background is 100% transparent via BFS flood-fill from borders.
    // Interior pixels are separated into true independent DTF layers:
    //  1. Outer White Separation Contour (Black Shirt optional)
    //  2. Interior White Mask Highlights (transparent knockout on White Shirt; solid white ink on Black Shirt)
    //  3. Midtone Cheek/Forehead Shading — 45 deg Halftone Dots (zero muddy semi-transparency!)
    //  4. Deep Mouths & Shadow Recesses — Soft-Hand Halftone (breathable dark dots on White Shirt;
    //     fabric-knockout halftone on Black Shirt so black cotton shows through the laughing mouths!)
    //  5. Crisp Ink Linework (eyebrows, eye slits, mask contours)

    const exteriorWhite = computeExteriorBackgroundMask(src, w, h, 232);
    const interiorMask = new Uint8Array(totalPixels);
    const deepDarkMask = new Uint8Array(totalPixels);

    // De-fringe 1px bright anti-aliased halo touching exterior white so Black Shirt has zero white crust
    const darkThreshLum = Math.round(((100 - settings.darkThreshold) / 100) * 145) + 18; // ~55-75 default
    for (let i = 0; i < totalPixels; i++) {
      if (exteriorWhite[i]) continue;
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

    // Compute distance inside deep black areas to distinguish bold thin outlines vs wide mouth fills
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
    const keylinePx = Math.max(2, 0.042 * workingPpi);
    if (needKeyline) {
      const invInterior = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) invInterior[i] = interiorMask[i] ? 0 : 1;
      outerDist = computeDistanceField(invInterior, w, h, Math.ceil(keylinePx + 2));
    }

    // Also compute 1-2px inward distance from exterior to clean outer edge anti-alias fringe
    const inwardDist = computeDistanceField(interiorMask, w, h, 4);

    const isBlackSoftKnockout =
      variation === 'black' && settings.blackShirtIllustrationStyle === 'knockout-soft';

    const layerOuterKeyline = makeLayerDef(
      'mask-outer-keyline',
      'Outer White Silhouette Contour',
      'Subtle bright trim framing the masks cleanly against black fabric',
      '#F8FAFC',
      false,
      needKeyline,
      byteLength
    );
    const layerWhiteHighlights = makeLayerDef(
      'mask-highlights',
      variation === 'white'
        ? 'Interior White Highlights (Optional)'
        : 'Mask White Base & Highlights',
      variation === 'white'
        ? 'Off by default on white shirts so cotton forms the highlights with zero white ink'
        : 'Opaque bright white DTF ink for mask faces and bright specular highlights',
      '#FFFFFF',
      false,
      variation === 'black',
      byteLength
    );
    const layerMidtoneHalftone = makeLayerDef(
      'mask-midtone-halftone',
      isBlackSoftKnockout
        ? 'Shading Transition — Halftoned White'
        : 'Midtone Cheek & Brow Shading — Halftone',
      isBlackSoftKnockout
        ? 'White ink tapers via 45° halftone dots so black cotton naturally creates the shading'
        : 'Smooth tonal shading converted into crisp 45° DTF halftone dots with transparent gaps',
      isBlackSoftKnockout ? '#F4F6FA' : '#181B22',
      true,
      true,
      byteLength
    );
    const layerDarkHalftone = makeLayerDef(
      'mask-dark-halftone',
      isBlackSoftKnockout
        ? 'Mouths & Deep Shadows — Fabric Knockout'
        : 'Deep Shadows & Mouths — Soft-Hand Halftone',
      isBlackSoftKnockout
        ? 'Black shirt fabric shows through deep shadows; light dot edge accent only'
        : 'Heavy black laughing mouths ventilated with soft-hand halftone dots for flexible feel',
      isBlackSoftKnockout ? '#2A2F3A' : '#111318',
      true,
      !isBlackSoftKnockout,
      byteLength
    );
    const layerLinework = makeLayerDef(
      'mask-linework',
      isBlackSoftKnockout
        ? 'Facial Linework (Shirt Knockout)'
        : 'Crisp Ink Linework & Outlines',
      isBlackSoftKnockout
        ? 'Knocked out by default on black shirts so black fabric draws brows, eyes, and rims cleanly'
        : 'Protected crisp black outlines, eyebrows, nose contours, and outer frame',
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

        // De-fringe: pixels right on the outer silhouette boundary that are bright JPEG blur
        if (inwardDist[i] <= 1.2 && lum > 175) {
          continue;
        }

        if (isBlackSoftKnockout) {
          // ----------------------------------------------------------
          // BLACK SHIRT SOFT-KNOCKOUT MODE (Industry-Best DTF Technique)
          // Bright highlights -> solid white ink
          // Midtone shading -> white ink halftone dots shrinking into transparent black-shirt gaps
          // Deep black mouths & outlines -> transparent knockout (black cotton shows through!)
          // ----------------------------------------------------------
          if (lum >= 228) {
            writePixel(layerWhiteHighlights, o, 255, 255, 255, 255);
          } else if (lum >= darkThreshLum) {
            // Map luminance [darkThreshLum .. 228] -> white ink halftone density [0.06 .. 0.96]
            const t = (lum - darkThreshLum) / Math.max(1, 228 - darkThreshLum);
            // Slight S-curve gamma so midtones look rich and sculptural on black cotton
            const whiteDensity = Math.pow(t, 0.88);
            halftonedDarkPixels++;

            if (!settings.enabled) {
              const a = Math.round(whiteDensity * 255);
              writePixel(layerMidtoneHalftone, o, 255, 255, 255, settings.hardAlphaDTF ? (a > 120 ? 255 : 0) : a);
            } else if (sampleHalftoneInk(x, y, whiteDensity, cellPx, cosA, sinA, settings.dotShape)) {
              writePixel(layerMidtoneHalftone, o, 250, 252, 255, 255);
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
            if (!settings.enabled || d <= lineProtectPx) {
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

    if (needKeyline) layersList.push(layerOuterKeyline);
    layersList.push(layerWhiteHighlights, layerMidtoneHalftone, layerDarkHalftone, layerLinework);
  }

  // Convert each internal layer to its own transparent HTMLCanvasElement
  const renderedLayers: RenderedLayer[] = layersList.map((layerDef) => {
    const lc = createCanvas(w, h);
    const lctx = lc.getContext('2d')!;
    const imgData = lctx.createImageData(w, h);
    imgData.data.set(layerDef.data);
    lctx.putImageData(imgData, 0, 0);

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
  const compCtx = compositeCanvas.getContext('2d', { willReadFrequently: true })!;
  compCtx.clearRect(0, 0, w, h);

  for (const layer of renderedLayers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    compCtx.save();
    compCtx.globalAlpha = layer.opacity / 100;
    compCtx.drawImage(layer.canvas, 0, 0);
    compCtx.restore();
  }

  // Measure real final composite pixels & build the DTF White Underbase Inspection Map
  const compData = compCtx.getImageData(0, 0, w, h).data;
  const underbaseCanvas = skipUnderbase ? createCanvas(1, 1) : createCanvas(w, h);
  const ubCtx = skipUnderbase ? null : underbaseCanvas.getContext('2d');
  const ubImg = ubCtx ? ubCtx.createImageData(w, h) : null;
  const ub = ubImg ? ubImg.data : null;

  let opaqueInkCount = 0;
  let interiorOpaqueInkCount = 0;
  let semiTransparentCount = 0;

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
  if (ubCtx && ubImg) {
    ubCtx.putImageData(ubImg, 0, 0);
  }

  const totalInkPercent = (opaqueInkCount / totalPixels) * 100;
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
      hasSemiTransparentPixels: semiTransparentCount > totalPixels * 0.002,
    },
  };
}
