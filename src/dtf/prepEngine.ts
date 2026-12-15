import type {
  DesignMark,
  EraserStroke,
  RecolorBrushStroke,
  SelectionMode,
  SelectionRegion,
  StrayIsland,
  VisualEffectId,
} from './types';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = makeCanvas(src.width, src.height);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  return out;
}

export function loadExactCanvas(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = makeCanvas(img.naturalWidth, img.naturalHeight);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('2D canvas unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = () => reject(new Error('Failed to load artwork image'));
    img.src = url;
  });
}

export function canvasToPngBlobUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode edited artwork'));
        return;
      }
      resolve(URL.createObjectURL(blob));
    }, 'image/png');
  });
}

export function canvasToPngDataUrl(canvas: HTMLCanvasElement, maxDim = 1536): string {
  const { width, height } = canvas;
  if (width <= maxDim && height <= maxDim) {
    return canvas.toDataURL('image/png');
  }
  const scale = maxDim / Math.max(width, height);
  const scaled = makeCanvas(width * scale, height * scale);
  const ctx = scaled.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
  return scaled.toDataURL('image/png');
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r || 0, g || 0, b || 0];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function pointInPolygon(x: number, y: number, pts: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Builds a pixel selection mask (1 = selected, 0 = excluded) for any of the 6 selection modes:
 * Entire design, Rectangle, Circle, Custom lasso, Polygon, or By click (color flood-fill).
 */
export function buildSelectionMask(
  canvas: HTMLCanvasElement,
  mode: SelectionMode,
  region: SelectionRegion | null
): Uint8Array {
  const w = canvas.width;
  const h = canvas.height;
  const total = w * h;
  const mask = new Uint8Array(total);

  if (mode === 'entire' || !region) {
    mask.fill(1);
    return mask;
  }

  if (region.mode === 'rectangle' && region.rect) {
    const x0 = Math.max(0, Math.floor(region.rect.x * w));
    const y0 = Math.max(0, Math.floor(region.rect.y * h));
    const x1 = Math.min(w - 1, Math.ceil((region.rect.x + region.rect.w) * w));
    const y1 = Math.min(h - 1, Math.ceil((region.rect.y + region.rect.h) * h));
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        mask[row + x] = 1;
      }
    }
    return mask;
  }

  if (region.mode === 'circle' && region.rect) {
    const cx = (region.rect.x + region.rect.w / 2) * w;
    const cy = (region.rect.y + region.rect.h / 2) * h;
    const rx = Math.max(1, (region.rect.w / 2) * w);
    const ry = Math.max(1, (region.rect.h / 2) * h);
    for (let y = 0; y < h; y++) {
      const dy = (y - cy) / ry;
      const dy2 = dy * dy;
      if (dy2 > 1) continue;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / rx;
        if (dx * dx + dy2 <= 1) mask[row + x] = 1;
      }
    }
    return mask;
  }

  if ((region.mode === 'custom' || region.mode === 'polygon') && region.points && region.points.length >= 3) {
    const scaledPts = region.points.map((p) => ({ x: p.x * w, y: p.y * h }));
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    for (const p of scaledPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const x0 = Math.max(0, Math.floor(minX));
    const y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(w - 1, Math.ceil(maxX));
    const y1 = Math.min(h - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        if (pointInPolygon(x, y, scaledPts)) mask[row + x] = 1;
      }
    }
    return mask;
  }

  if (region.mode === 'click' && region.clickSeed) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const data = ctx.getImageData(0, 0, w, h).data;
    const sx = Math.max(0, Math.min(w - 1, Math.round(region.clickSeed.x * w)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(region.clickSeed.y * h)));
    const sIdx = sy * w + sx;
    const so = sIdx * 4;
    const sr = data[so];
    const sg = data[so + 1];
    const sb = data[so + 2];
    const sa = data[so + 3];
    const tol = Math.max(8, region.clickSeed.tolerance ?? 38);
    const tolSq = tol * tol * 3;

    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    mask[sIdx] = 1;
    queue[tail++] = sIdx;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x + 1 < w ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y + 1 < h ? idx + w : -1,
      ];
      for (const n of neighbors) {
        if (n < 0 || mask[n]) continue;
        const no = n * 4;
        const da = Math.abs(data[no + 3] - sa);
        if (da > tol * 2.2) continue;
        const dr = data[no] - sr;
        const dg = data[no + 1] - sg;
        const db = data[no + 2] - sb;
        if (dr * dr + dg * dg + db * db <= tolSq) {
          mask[n] = 1;
          queue[tail++] = n;
        }
      }
    }
    return mask;
  }

  mask.fill(1);
  return mask;
}

/** Converts a binary mask into a same-size PNG data URL (white = edit, black = preserve) for Gemini hard mask edit */
export function selectionMaskToBinaryPngDataUrl(
  mask: Uint8Array,
  w: number,
  h: number,
  maxDim = 1536
): string {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ? 255 : 0;
    const o = i * 4;
    d[o] = v;
    d[o + 1] = v;
    d[o + 2] = v;
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvasToPngDataUrl(c, maxDim);
}

/** 1. Remove Semi-Transparent Pixels (Hard 1-bit DTF Alpha) */
export function removeSemiTransparentPixels(
  src: HTMLCanvasElement,
  threshold = 128
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = d[i + 3] >= threshold ? 255 : 0;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 2. Flatten Image to Color */
export function flattenImageToColor(
  src: HTMLCanvasElement,
  hexColor: string | null
): HTMLCanvasElement {
  const out = makeCanvas(src.width, src.height);
  const ctx = out.getContext('2d')!;
  if (hexColor) {
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.drawImage(src, 0, 0);
  return out;
}

/** Shared 4-connected BFS flood-fill starting from normalized seed within matching enclosed pixels */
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

/** 3a. Background Remove — By Color (contiguous flood-fill or global) */
export function removeBgByColor(
  src: HTMLCanvasElement,
  targetRgb: [number, number, number],
  tolerance: number,
  contiguous = false,
  seedNorm?: { x: number; y: number }
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const [tr, tg, tb] = targetRgb;
  const tolDist = Math.max(4, tolerance * 2.5);
  const tolSq = tolDist * tolDist;

  if (contiguous && seedNorm) {
    const areaMask = floodFillContiguousMask(w, h, seedNorm, (idx) => {
      const o = idx * 4;
      if (d[o + 3] <= 10) return false;
      const dr = d[o] - tr;
      const dg = d[o + 1] - tg;
      const db = d[o + 2] - tb;
      return dr * dr + dg * dg + db * db <= tolSq;
    });
    for (let i = 0; i < areaMask.length; i++) {
      if (areaMask[i] === 1) {
        d[i * 4 + 3] = 0;
      }
    }
  } else {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const dr = d[i] - tr;
      const dg = d[i + 1] - tg;
      const db = d[i + 2] - tb;
      if (dr * dr + dg * dg + db * db <= tolSq) {
        d[i + 3] = 0;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

/** 3b. Auto Background Remove (Corner-sampled multi-seed BFS from image perimeter) */
export function autoRemoveBackground(
  src: HTMLCanvasElement,
  tolerance = 32
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  // Sample average border background color from 4 corners
  const cornerCoords = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  for (const [cx, cy] of cornerCoords) {
    const o = (cy * w + cx) * 4;
    if (d[o + 3] > 20) {
      rSum += d[o];
      gSum += d[o + 1];
      bSum += d[o + 2];
      count++;
    }
  }
  if (count === 0) return out;
  const bgR = rSum / count;
  const bgG = gSum / count;
  const bgB = bSum / count;

  const tolDist = Math.max(8, tolerance * 2.2);
  const tolSq = tolDist * tolDist;

  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const matchesBg = (idx: number) => {
    const o = idx * 4;
    if (d[o + 3] < 20) return true;
    const dr = d[o] - bgR;
    const dg = d[o + 1] - bgG;
    const db = d[o + 2] - bgB;
    return dr * dr + dg * dg + db * db <= tolSq;
  };

  const enqueue = (idx: number) => {
    if (!visited[idx] && matchesBg(idx)) {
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
    d[idx * 4 + 3] = 0;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) enqueue(idx - 1);
    if (x + 1 < w) enqueue(idx + 1);
    if (y > 0) enqueue(idx - w);
    if (y + 1 < h) enqueue(idx + w);
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

/** 3c. Remove Outer Pixels (1..6 px alpha perimeter choke to kill fringe halos) */
export function removeOuterPixels(src: HTMLCanvasElement, chokePx = 1): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const passes = Math.max(1, Math.min(8, Math.round(chokePx)));

  for (let p = 0; p < passes; p++) {
    const alphaCopy = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) alphaCopy[i] = d[i * 4 + 3];

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (alphaCopy[idx] === 0) continue;
        const onBorder =
          x === 0 ||
          y === 0 ||
          x === w - 1 ||
          y === h - 1 ||
          alphaCopy[idx - 1] < 20 ||
          alphaCopy[idx + 1] < 20 ||
          alphaCopy[idx - w] < 20 ||
          alphaCopy[idx + w] < 20;
        if (onBorder) {
          d[idx * 4 + 3] = 0;
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

function paintBrushStroke(
  ctx: CanvasRenderingContext2D,
  stroke: EraserStroke,
  w: number,
  h: number,
  color: string,
  allowSoft: boolean
): void {
  if (stroke.points.length === 0) return;
  const radius = Math.max(2, (stroke.sizePx / 600) * Math.max(w, h) * 0.5);

  if (allowSoft && stroke.brushType === 'soft') {
    const stepPx = Math.max(1, radius * 0.35);
    const stampSoft = (px: number, py: number) => {
      const grad = ctx.createRadialGradient(px, py, radius * 0.2, px, py, radius);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    for (let i = 0; i < stroke.points.length; i++) {
      const x0 = stroke.points[i].x * w;
      const y0 = stroke.points[i].y * h;
      if (i === 0) {
        stampSoft(x0, y0);
        continue;
      }
      const pxPrev = stroke.points[i - 1].x * w;
      const pyPrev = stroke.points[i - 1].y * h;
      const dist = Math.hypot(x0 - pxPrev, y0 - pyPrev);
      const steps = Math.max(1, Math.ceil(dist / stepPx));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        stampSoft(pxPrev + (x0 - pxPrev) * t, pyPrev + (y0 - pyPrev) * t);
      }
    }
    return;
  }

  if (stroke.brushType === 'square') {
    ctx.fillStyle = color;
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
    return;
  }

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = radius * 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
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

function closeHalftoneHolesInRegion(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  canUseSourcePixel: (idx: number, no: number) => boolean,
  canCheckTargetPixel: (idx: number) => boolean
): void {
  for (let pass = 0; pass < 2; pass++) {
    const snap = new Uint8ClampedArray(d);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (!canCheckTargetPixel(idx)) continue;
        const o = idx * 4;
        if (snap[o + 3] > 20) continue;

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let opaqueCount = 0;
        let hasLeft = false;
        let hasRight = false;
        let hasTop = false;
        let hasBottom = false;

        const y0 = Math.max(0, y - 4);
        const y1 = Math.min(h - 1, y + 4);
        const x0 = Math.max(0, x - 4);
        const x1 = Math.min(w - 1, x + 4);
        for (let ny = y0; ny <= y1; ny++) {
          const nrow = ny * w;
          const dy = ny - y;
          for (let nx = x0; nx <= x1; nx++) {
            if (nx === x && ny === y) continue;
            const nIdx = nrow + nx;
            const no = nIdx * 4;
            if (snap[no + 3] < 128) continue;
            if (!canUseSourcePixel(nIdx, no)) continue;
            const dx = nx - x;
            rSum += snap[no];
            gSum += snap[no + 1];
            bSum += snap[no + 2];
            opaqueCount++;
            if (dx < 0) hasLeft = true;
            else if (dx > 0) hasRight = true;
            if (dy < 0) hasTop = true;
            else if (dy > 0) hasBottom = true;
          }
        }

        if (opaqueCount >= 2 && ((hasLeft && hasRight) || (hasTop && hasBottom))) {
          d[o] = Math.round(rSum / opaqueCount);
          d[o + 1] = Math.round(gSum / opaqueCount);
          d[o + 2] = Math.round(bSum / opaqueCount);
          d[o + 3] = 255;
        }
      }
    }
  }
}

function distressMaskedEdges(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  isTargetPixel: (idx: number) => boolean
): void {
  const alphaOrig = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alphaOrig[i] = d[i * 4 + 3];

  const alphaAt = (cx: number, cy: number): number => {
    const x = Math.max(0, Math.min(w - 1, cx));
    const y = Math.max(0, Math.min(h - 1, cy));
    return alphaOrig[y * w + x];
  };

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (!isTargetPixel(idx) || alphaOrig[idx] === 0) continue;

      const nearEdge =
        alphaAt(x - 1, y) < 20 ||
        alphaAt(x + 1, y) < 20 ||
        alphaAt(x, y - 1) < 20 ||
        alphaAt(x, y + 1) < 20 ||
        alphaAt(x - 2, y) < 20 ||
        alphaAt(x + 2, y) < 20 ||
        alphaAt(x, y - 2) < 20 ||
        alphaAt(x, y + 2) < 20;
      if (nearEdge) {
        d[idx * 4 + 3] = 0;
      }
    }
  }
}

/** 4. Eraser (Delete Design | Delete Halftones | Delete Border/Distress) */
export function applyEraserStrokes(
  src: HTMLCanvasElement,
  strokes: EraserStroke[],
  mode: 'design' | 'halftones' | 'border'
): HTMLCanvasElement {
  if (strokes.length === 0) return cloneCanvas(src);
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;

  if (mode === 'design') {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (const stroke of strokes) {
      paintBrushStroke(ctx, stroke, w, h, 'rgba(0,0,0,1)', true);
    }
    ctx.restore();
    return out;
  }

  // Selective edit: paint stroke mask first, then restore solid color for 'halftones' or distress edges for 'border'
  const maskCanvas = makeCanvas(w, h);
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true })!;
  for (const stroke of strokes) {
    paintBrushStroke(mctx, stroke, w, h, '#ffffff', false);
  }

  const maskData = mctx.getImageData(0, 0, w, h).data;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  if (mode === 'halftones') {
    for (let i = 0; i < w * h; i++) {
      if (maskData[i * 4] < 128) continue;
      const o = i * 4;
      if (d[o + 3] > 20 && d[o + 3] < 255) {
        d[o + 3] = 255;
      }
    }
    closeHalftoneHolesInRegion(
      d,
      w,
      h,
      () => true,
      (idx) => maskData[idx * 4] >= 128
    );
    ctx.putImageData(img, 0, 0);
    return out;
  }

  distressMaskedEdges(d, w, h, (idx) => maskData[idx * 4] >= 128);
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 4b. Color-Targeted Eraser (Delete Design | Delete Halftones | Delete Border/Distress across entire artwork or enclosed area) */
export function applyEraserByColor(
  src: HTMLCanvasElement,
  targetRgb: [number, number, number],
  tolerance: number,
  mode: 'design' | 'halftones' | 'border',
  seedNorm?: { x: number; y: number }
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const totalPixels = w * h;
  const [tr, tg, tb] = targetRgb;

  let colorMask: Uint8Array;
  if (seedNorm) {
    colorMask = floodFillContiguousMask(w, h, seedNorm, (idx) => {
      const o = idx * 4;
      if (d[o + 3] <= 10) return false;
      return Math.hypot(d[o] - tr, d[o + 1] - tg, d[o + 2] - tb) <= tolerance;
    });
  } else {
    colorMask = new Uint8Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) {
      const o = i * 4;
      if (d[o + 3] <= 10) continue;
      if (Math.hypot(d[o] - tr, d[o + 1] - tg, d[o + 2] - tb) <= tolerance) {
        colorMask[i] = 1;
      }
    }
  }

  if (mode === 'design') {
    for (let i = 0; i < totalPixels; i++) {
      if (colorMask[i] === 1) {
        d[i * 4 + 3] = 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (mode === 'halftones') {
    for (let i = 0; i < totalPixels; i++) {
      if (colorMask[i] !== 1) continue;
      const o = i * 4;
      if (d[o + 3] > 20 && d[o + 3] < 255) {
        d[o + 3] = 255;
      }
    }
    closeHalftoneHolesInRegion(
      d,
      w,
      h,
      seedNorm
        ? (nIdx) => colorMask[nIdx] === 1
        : (nIdx) =>
            colorMask[nIdx] === 1 ||
            Math.hypot(d[nIdx * 4] - tr, d[nIdx * 4 + 1] - tg, d[nIdx * 4 + 2] - tb) <= tolerance,
      () => true
    );
    ctx.putImageData(img, 0, 0);
    return out;
  }

  distressMaskedEdges(d, w, h, (idx) => colorMask[idx] === 1);
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 5a. Auto Crop */
export function autoCropCanvas(src: HTMLCanvasElement, tolerance = 24): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const ctx = src.getContext('2d', { willReadFrequently: true })!;
  const d = ctx.getImageData(0, 0, w, h).data;

  // Check if corners are transparent or solid
  const cornerAlpha = d[3];
  const bgR = d[0];
  const bgG = d[1];
  const bgB = d[2];
  const bgTransparent = cornerAlpha < 20;
  const tol = Math.max(0, tolerance);

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const o = (row + x) * 4;
      const a = d[o + 3];
      let isContent = false;
      if (bgTransparent) {
        isContent = a > Math.max(10, tol);
      } else if (a > 10) {
        const diff = Math.max(
          Math.abs(d[o] - bgR),
          Math.abs(d[o + 1] - bgG),
          Math.abs(d[o + 2] - bgB)
        );
        isContent = diff > tol;
      }
      if (isContent) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return cloneCanvas(src);
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = makeCanvas(cw, ch);
  out.getContext('2d')!.drawImage(src, minX, minY, cw, ch, 0, 0, cw, ch);
  return out;
}

/** 5b. Manual Crop */
export function manualCropCanvas(
  src: HTMLCanvasElement,
  rect: { x: number; y: number; w: number; h: number }
): HTMLCanvasElement {
  const sx = Math.max(0, Math.min(Math.max(0, src.width - 1), Math.round(rect.x * src.width)));
  const sy = Math.max(0, Math.min(Math.max(0, src.height - 1), Math.round(rect.y * src.height)));
  const sw = Math.max(1, Math.min(src.width - sx, Math.round(rect.w * src.width)));
  const sh = Math.max(1, Math.min(src.height - sy, Math.round(rect.h * src.height)));
  const out = makeCanvas(sw, sh);
  out.getContext('2d')!.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

/** 5c. Add Margin (adds clean transparent breathing room around artwork) */
export function addMarginCanvas(src: HTMLCanvasElement, marginPct = 8): HTMLCanvasElement {
  const pad = Math.max(8, Math.round((Math.max(src.width, src.height) * marginPct) / 100));
  const out = makeCanvas(src.width + pad * 2, src.height + pad * 2);
  out.getContext('2d')!.drawImage(src, pad, pad);
  return out;
}

/** 6. Brighten Design (White-point levels shift 255 -> 255 - amount) */
export function applyBrighten(src: HTMLCanvasElement, amount: number): HTMLCanvasElement {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  if (safeAmount <= 0) return cloneCanvas(src);
  const out = cloneCanvas(src);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const whitePoint = Math.max(120, 255 - safeAmount);
  const scale = 255 / whitePoint;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    d[i] = Math.min(255, Math.round(d[i] * scale));
    d[i + 1] = Math.min(255, Math.round(d[i + 1] * scale));
    d[i + 2] = Math.min(255, Math.round(d[i + 2] * scale));
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 7. Saturation / Contrast / Black & White */
export function applySaturationContrast(
  src: HTMLCanvasElement,
  saturationPct: number,
  contrast: number,
  blackAndWhite: boolean
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const safeSat = Number.isFinite(saturationPct) ? saturationPct : 100;
  const safeContrast = Number.isFinite(contrast) ? contrast : 0;
  const sat = blackAndWhite ? 0 : Math.max(0, safeSat) / 100;
  const cVal = Math.max(-100, Math.min(100, safeContrast)) * 2.55;
  const factor = (259 * (cVal + 255)) / (255 * (259 - cVal));

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    // Saturation
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    r = lum + (r - lum) * sat;
    g = lum + (g - lum) * sat;
    b = lum + (b - lum) * sat;

    // Contrast
    r = factor * (r - 128) + 128;
    g = factor * (g - 128) + 128;
    b = factor * (b - 128) + 128;

    d[i] = Math.max(0, Math.min(255, Math.round(r)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    d[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

/** 8a. Levels Histogram */
export function computeLuminanceHistogram(src: HTMLCanvasElement): Uint32Array {
  const hist = new Uint32Array(256);
  const ctx = src.getContext('2d', { willReadFrequently: true })!;
  const d = ctx.getImageData(0, 0, src.width, src.height).data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 20) continue;
    const lum = Math.min(255, Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]));
    hist[lum]++;
  }
  return hist;
}

/** 8b. Auto Levels Calculation (clips bottom 0.5% and top 0.5% luminance percentiles) */
export function computeAutoLevelsParams(src: HTMLCanvasElement): {
  inBlack: number;
  inGamma: number;
  inWhite: number;
  outBlack: number;
  outWhite: number;
} {
  const hist = computeLuminanceHistogram(src);
  let total = 0;
  for (let i = 0; i < 256; i++) total += hist[i];
  if (total === 0) return { inBlack: 0, inGamma: 1, inWhite: 255, outBlack: 0, outWhite: 255 };

  const clip = Math.max(1, Math.floor(total * 0.005));
  let acc = 0;
  let inBlack = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= clip) {
      inBlack = i;
      break;
    }
  }
  acc = 0;
  let inWhite = 255;
  for (let i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc >= clip) {
      inWhite = i;
      break;
    }
  }
  if (inWhite <= inBlack + 4) {
    inBlack = 0;
    inWhite = 255;
  }
  return { inBlack, inGamma: 1.0, inWhite, outBlack: 0, outWhite: 255 };
}

/** 8c. Apply Levels (Input Shadow/Gamma/Highlight + Output Min/Max) */
export function applyLevels(
  src: HTMLCanvasElement,
  inBlack: number,
  inGamma: number,
  inWhite: number,
  outBlack: number,
  outWhite: number
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;

  const lut = new Uint8Array(256);
  const sInBlack = Number.isFinite(inBlack) ? Math.max(0, Math.min(253, inBlack)) : 0;
  const sInWhite = Number.isFinite(inWhite) ? Math.max(sInBlack + 1, Math.min(255, inWhite)) : 255;
  const sInGamma = Number.isFinite(inGamma) ? Math.max(0.1, Math.min(9.99, inGamma)) : 1;
  const sOutBlack = Number.isFinite(outBlack) ? Math.max(0, Math.min(254, outBlack)) : 0;
  const sOutWhite = Number.isFinite(outWhite) ? Math.max(sOutBlack + 1, Math.min(255, outWhite)) : 255;
  const span = Math.max(1, sInWhite - sInBlack);
  const invGamma = 1 / sInGamma;
  const outSpan = sOutWhite - sOutBlack;

  for (let i = 0; i < 256; i++) {
    const norm = Math.max(0, Math.min(1, (i - sInBlack) / span));
    const gammaMapped = Math.pow(norm, invGamma);
    lut[i] = Math.max(0, Math.min(255, Math.round(sOutBlack + gammaMapped * outSpan)));
  }

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 9. Recolor (Anything | Pixels | Layer Behind | By Click + Brush strokes) */
export function applyRecolor(
  src: HTMLCanvasElement,
  options: {
    mode: 'anything' | 'pixels' | 'layer-behind' | 'click';
    colorHex: string;
    tolerance: number;
    clickSeed?: { x: number; y: number } | null;
    strokes?: RecolorBrushStroke[];
  }
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const [tr, tg, tb] = hexToRgb(options.colorHex);

  // Paint brush strokes first if present
  if (options.strokes && options.strokes.length > 0) {
    for (const stroke of options.strokes) {
      const radius = Math.max(2, (stroke.sizePx / 600) * Math.max(w, h) * 0.5);
      ctx.save();
      if (stroke.mode === 'pixels') {
        ctx.globalCompositeOperation = 'source-atop';
      } else if (stroke.mode === 'layer-behind') {
        ctx.globalCompositeOperation = 'destination-over';
      } else {
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = radius * 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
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
  }

  // Flood-fill / global by-click recolor
  if (options.mode === 'click' && options.clickSeed) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const sx = Math.max(0, Math.min(w - 1, Math.round(options.clickSeed.x * w)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(options.clickSeed.y * h)));
    const so = (sy * w + sx) * 4;
    if (d[so + 3] > 15) {
      const sr = d[so];
      const sg = d[so + 1];
      const sb = d[so + 2];
      const tolSq = Math.pow(Math.max(8, options.tolerance * 2.2), 2);
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 15) continue;
        const dr = d[i] - sr;
        const dg = d[i + 1] - sg;
        const db = d[i + 2] - sb;
        if (dr * dr + dg * dg + db * db <= tolSq) {
          d[i] = tr;
          d[i + 1] = tg;
          d[i + 2] = tb;
        }
      }
      ctx.putImageData(img, 0, 0);
    }
  }

  return out;
}

/** 10a. Stray Pixel Finder — Connected-component island detector with distance from main artwork */
export function findStrayPixelIslands(
  src: HTMLCanvasElement,
  maxIslandPx: number,
  minDistancePx: number,
  includeLines: boolean
): { islands: StrayIsland[]; width: number; height: number } {
  // Run on a working copy (max 900px) so detection is near-instant and coordinates stay normalized
  const scale = Math.min(1, 900 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const work = makeCanvas(w, h);
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
  wctx.drawImage(src, 0, 0, w, h);
  const d = wctx.getImageData(0, 0, w, h).data;

  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components: Array<{
    pixels: Int32Array;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }> = [];

  for (let i = 0; i < total; i++) {
    if (visited[i] || d[i * 4 + 3] < 20) continue;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;

    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // 8-connectivity
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const nrow = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = nrow + nx;
          if (!visited[nIdx] && d[nIdx * 4 + 3] >= 20) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    const pixels = new Int32Array(tail);
    for (let k = 0; k < tail; k++) pixels[k] = queue[k];
    components.push({ pixels, minX, minY, maxX, maxY });
  }

  // Scale maxIslandPx into working canvas space
  const areaScale = scale * scale;
  const effectiveMaxPx = Math.max(1, Math.round(maxIslandPx * areaScale * 2.2));
  const mainMask = new Uint8Array(total);

  for (const comp of components) {
    if (comp.pixels.length > effectiveMaxPx) {
      for (let k = 0; k < comp.pixels.length; k++) {
        mainMask[comp.pixels[k]] = 1;
      }
    }
  }

  // Simple Chamfer distance from main artwork components
  const distFromMain = new Float32Array(total);
  const INF = 1e6;
  for (let i = 0; i < total; i++) distFromMain[i] = mainMask[i] ? 0 : INF;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      let v = distFromMain[idx];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, distFromMain[idx - 1] + 1);
      if (y > 0) {
        v = Math.min(v, distFromMain[idx - w] + 1);
        if (x > 0) v = Math.min(v, distFromMain[idx - w - 1] + 1.414);
        if (x + 1 < w) v = Math.min(v, distFromMain[idx - w + 1] + 1.414);
      }
      distFromMain[idx] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const idx = row + x;
      let v = distFromMain[idx];
      if (v === 0) continue;
      if (x + 1 < w) v = Math.min(v, distFromMain[idx + 1] + 1);
      if (y + 1 < h) {
        v = Math.min(v, distFromMain[idx + w] + 1);
        if (x + 1 < w) v = Math.min(v, distFromMain[idx + w + 1] + 1.414);
        if (x > 0) v = Math.min(v, distFromMain[idx + w - 1] + 1.414);
      }
      distFromMain[idx] = v;
    }
  }

  const effectiveMinDist = minDistancePx * scale;
  const islands: StrayIsland[] = [];
  let nextId = 1;

  for (const comp of components) {
    const bw = comp.maxX - comp.minX + 1;
    const bh = comp.maxY - comp.minY + 1;
    const isThinLine = includeLines && (bw <= 2 || bh <= 2) && comp.pixels.length <= effectiveMaxPx * 4;
    if (comp.pixels.length > effectiveMaxPx && !isThinLine) continue;

    let minDist = INF;
    for (let k = 0; k < comp.pixels.length; k++) {
      const dd = distFromMain[comp.pixels[k]];
      if (dd < minDist) minDist = dd;
    }
    if (effectiveMinDist > 0 && minDist < effectiveMinDist) continue;

    islands.push({
      id: nextId++,
      pixelCount: Math.max(1, Math.round(comp.pixels.length / Math.max(0.01, areaScale))),
      minX: comp.minX / w,
      minY: comp.minY / h,
      maxX: (comp.maxX + 1) / w,
      maxY: (comp.maxY + 1) / h,
      cx: (comp.minX + comp.maxX + 1) / (2 * w),
      cy: (comp.minY + comp.maxY + 1) / (2 * h),
      distanceFromMain: minDist >= INF / 2 ? 999 : Math.round(minDist / Math.max(0.01, scale)),
      pixels: comp.pixels,
    });
  }

  islands.sort((a, b) => b.distanceFromMain - a.distanceFromMain);
  return { islands: islands.slice(0, 600), width: w, height: h };
}

/** 10b. Remove Selected Stray Islands */
export function removeStrayIslands(
  src: HTMLCanvasElement,
  islands: StrayIsland[],
  removeIds: Set<number>
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const detScale = Math.min(1, 900 / Math.max(w, h));
  const detW = Math.max(1, Math.round(w * detScale));
  const detH = Math.max(1, Math.round(h * detScale));
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  for (const isl of islands) {
    if (!removeIds.has(isl.id)) continue;
    if (isl.pixels && isl.pixels.length > 0) {
      for (let k = 0; k < isl.pixels.length; k++) {
        const pIdx = isl.pixels[k];
        const dx = pIdx % detW;
        const dy = (pIdx - dx) / detW;
        const x0 = Math.max(0, Math.floor((dx / detW) * w));
        const y0 = Math.max(0, Math.floor((dy / detH) * h));
        const x1 = Math.min(w, Math.ceil(((dx + 1) / detW) * w));
        const y1 = Math.min(h, Math.ceil(((dy + 1) / detH) * h));
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      }
    } else {
      const x = Math.max(0, Math.floor(isl.minX * w) - 1);
      const y = Math.max(0, Math.floor(isl.minY * h) - 1);
      const rw = Math.max(1, Math.ceil((isl.maxX - isl.minX) * w) + 2);
      const rh = Math.max(1, Math.ceil((isl.maxY - isl.minY) * h) + 2);
      ctx.fillRect(x, y, rw, rh);
    }
  }
  ctx.restore();
  return out;
}

/** 11. Defringe (removes white/dark halo fringe along transparent edges) */
export function applyDefringe(src: HTMLCanvasElement, tolerancePct: number): HTMLCanvasElement {
  if (tolerancePct <= 0) return cloneCanvas(src);
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  const alphaCutoff = Math.min(250, Math.round(40 + (tolerancePct / 200) * 195));
  const passes = tolerancePct > 120 ? 2 : 1;

  for (let pass = 0; pass < passes; pass++) {
    const snap = new Uint8ClampedArray(d);
    const snapAlphaAt = (cx: number, cy: number): number => {
      const x = Math.max(0, Math.min(w - 1, cx));
      const y = Math.max(0, Math.min(h - 1, cy));
      return snap[(y * w + x) * 4 + 3];
    };

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        const o = idx * 4;
        const a = snap[o + 3];
        if (a === 0) continue;

        const touchesTrans =
          snapAlphaAt(x - 1, y) < 24 ||
          snapAlphaAt(x + 1, y) < 24 ||
          snapAlphaAt(x, y - 1) < 24 ||
          snapAlphaAt(x, y + 1) < 24;

        if (a < alphaCutoff) {
          d[o + 3] = 0;
          continue;
        }

        if (touchesTrans) {
          // Replace edge pixel RGB with average of strictly interior fully-opaque neighbors
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let cnt = 0;
          for (let dy = -2; dy <= 2; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              const no = (ny * w + nx) * 4;
              if (snap[no + 3] >= 250) {
                rSum += snap[no];
                gSum += snap[no + 1];
                bSum += snap[no + 2];
                cnt++;
              }
            }
          }
          if (cnt > 0) {
            const blend = Math.min(1, tolerancePct / 120);
            d[o] = Math.round(snap[o] * (1 - blend) + (rSum / cnt) * blend);
            d[o + 1] = Math.round(snap[o + 1] * (1 - blend) + (gSum / cnt) * blend);
            d[o + 2] = Math.round(snap[o + 2] * (1 - blend) + (bSum / cnt) * blend);
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return out;
}

/** 12a. Extract dominant colors for Cleanup Edges */
export function extractDominantColors(src: HTMLCanvasElement, maxColors = 8): string[] {
  const scale = Math.min(1, 240 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;

  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 160) continue;
    const qr = Math.round(d[i] / 28) * 28;
    const qg = Math.round(d[i + 1] / 28) * 28;
    const qb = Math.round(d[i + 2] / 28) * 28;
    const key = `${qr},${qg},${qb}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.r += d[i];
      existing.g += d[i + 1];
      existing.b += d[i + 2];
      existing.count++;
    } else {
      buckets.set(key, { r: d[i], g: d[i + 1], b: d[i + 2], count: 1 });
    }
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
  const chosen: Array<[number, number, number]> = [];
  for (const item of sorted) {
    const r = item.r / item.count;
    const g = item.g / item.count;
    const b = item.b / item.count;
    const tooClose = chosen.some(
      ([cr, cg, cb]) => Math.hypot(r - cr, g - cg, b - cb) < 42
    );
    if (!tooClose) {
      chosen.push([r, g, b]);
      if (chosen.length >= maxColors) break;
    }
  }
  return chosen.map(([r, g, b]) => rgbToHex(r, g, b));
}

/** 12b. Cleanup Edges (palette snap + speck removal + edge smoothing inside optional selection mask) */
export function applyCleanupEdges(
  src: HTMLCanvasElement,
  paletteHexes: string[],
  smoothnessPx: number,
  maxSpeckPx: number,
  mask?: Uint8Array | null
): HTMLCanvasElement {
  let current = cloneCanvas(src);
  const w = current.width;
  const h = current.height;

  // Step 1: Smooth alpha edges
  if (smoothnessPx > 0) {
    current = applySmoothEdge(current, smoothnessPx, mask);
  }

  // Step 2: Remove small specks up to maxSpeckPx
  if (maxSpeckPx > 0) {
    const { islands } = findStrayPixelIslands(current, maxSpeckPx, 0, false);
    const toRemove = new Set<number>();
    for (const isl of islands) {
      if (!mask) {
        toRemove.add(isl.id);
      } else {
        const mx = Math.min(w - 1, Math.round(isl.cx * w));
        const my = Math.min(h - 1, Math.round(isl.cy * h));
        if (mask[my * w + mx]) toRemove.add(isl.id);
      }
    }
    if (toRemove.size > 0) {
      current = removeStrayIslands(current, islands, toRemove);
    }
  }

  // Step 3: Snap noisy fringe/color pixels to the clean detected palette
  if (paletteHexes.length > 0) {
    const palette = paletteHexes.map(hexToRgb);
    const ctx = current.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < w * h; i++) {
      if (mask && !mask[i]) continue;
      const o = i * 4;
      if (d[o + 3] < 20) continue;
      const r = d[o];
      const g = d[o + 1];
      const b = d[o + 2];
      let bestDist = Infinity;
      let best = palette[0];
      for (const p of palette) {
        const dist = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
        }
      }
      // Clean snap while preserving gentle shading if close
      d[o] = Math.round(r * 0.25 + best[0] * 0.75);
      d[o + 1] = Math.round(g * 0.25 + best[1] * 0.75);
      d[o + 2] = Math.round(b * 0.25 + best[2] * 0.75);
    }
    ctx.putImageData(img, 0, 0);
  }

  return current;
}

/** 13. Smooth Edge (Separable alpha blur + crisp re-threshold to eliminate jagged edges) */
export function applySmoothEdge(
  src: HTMLCanvasElement,
  strengthPx: number,
  mask?: Uint8Array | null
): HTMLCanvasElement {
  const r = Math.max(1, Math.min(12, Math.round(strengthPx)));
  const out = cloneCanvas(src);
  const w = out.width;
  const h = out.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const orig = new Uint8ClampedArray(d);

  // Build pure alpha-mask source (zero RGB on transparent pixels to prevent erased background halo bleed)
  const alphaSrcCanvas = makeCanvas(w, h);
  const asctx = alphaSrcCanvas.getContext('2d', { willReadFrequently: true })!;
  const alphaSrcImg = asctx.createImageData(w, h);
  const asd = alphaSrcImg.data;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const a = orig[o + 3];
    if (a > 0) {
      asd[o] = 255;
      asd[o + 1] = 255;
      asd[o + 2] = 255;
      asd[o + 3] = a;
    }
  }
  asctx.putImageData(alphaSrcImg, 0, 0);

  const alphaCanvas = makeCanvas(w, h);
  const actx = alphaCanvas.getContext('2d', { willReadFrequently: true })!;
  actx.filter = `blur(${Math.max(0.8, r * 0.65)}px)`;
  actx.drawImage(alphaSrcCanvas, 0, 0);
  const blurred = actx.getImageData(0, 0, w, h).data;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask && !mask[i]) continue;
      const o = i * 4;
      const ba = blurred[o + 3];
      if (ba >= 126) {
        if (orig[o + 3] === 0) {
          // Fill RGB from nearby opaque neighbors instead of resurrecting stale transparent RGB
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let cnt = 0;
          const searchR = Math.min(4, Math.max(2, Math.ceil(r * 0.5)));
          for (let dy = -searchR; dy <= searchR; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -searchR; dx <= searchR; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              const no = (ny * w + nx) * 4;
              if (orig[no + 3] > 20) {
                rSum += orig[no];
                gSum += orig[no + 1];
                bSum += orig[no + 2];
                cnt++;
              }
            }
          }
          if (cnt > 0) {
            d[o] = Math.round(rSum / cnt);
            d[o + 1] = Math.round(gSum / cnt);
            d[o + 2] = Math.round(bSum / cnt);
            d[o + 3] = 255;
          } else {
            d[o] = 0;
            d[o + 1] = 0;
            d[o + 2] = 0;
            d[o + 3] = 0;
          }
        } else {
          d[o + 3] = 255;
        }
      } else {
        d[o] = 0;
        d[o + 1] = 0;
        d[o + 2] = 0;
        d[o + 3] = 0;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 14. All 17 Visual Effects (Screenshots 120731 & 120755) */
export const VISUAL_EFFECT_LIST: Array<{
  id: VisualEffectId;
  label: string;
  desc: string;
}> = [
    { id: 'rhinestones', label: 'Rhinestones', desc: 'Faceted crystal gem pattern' },
    { id: '3d-puff', label: '3D Puff', desc: 'Raised puff ink bevel & depth' },
    { id: 'emboss', label: 'Emboss (pressed fabric)', desc: 'Pressed garment relief shading' },
    { id: 'sequins', label: 'Sequins', desc: 'Shimmering circular sequin grid' },
    { id: 'foil', label: 'Foil', desc: 'Metallic foil specular sheen' },
    { id: 'dither', label: 'Dither', desc: 'Crisp retro stipple dithering' },
    { id: 'posterize', label: 'Posterize (spot colors)', desc: 'Flat screen-print color bands' },
    { id: 'stencil', label: 'One-Color Stencil', desc: 'Bold single-ink cutout stencil' },
    { id: 'duotone', label: 'Duotone', desc: 'Two-tone shadow/highlight map' },
    { id: 'sticker-outline', label: 'Sticker Outline', desc: 'Die-cut solid outer border' },
    { id: 'retro-shadow', label: 'Retro Shadow / 3D', desc: 'Bold offset 3D block shadow' },
    { id: 'retro-stripes', label: 'Retro Stripes', desc: 'Vintage horizontal stripe slice' },
    { id: 'pixelate', label: 'Pixelate', desc: 'Crisp retro arcade mosaic' },
    { id: 'glitch', label: 'Glitch', desc: 'RGB channel shift & scanlines' },
    { id: 'wave', label: 'Wave', desc: 'Fluid wavy warp distortion' },
    { id: 'ink-sketch', label: 'Ink Sketch', desc: 'Hand-inked contour linework' },
    { id: 'invert', label: 'Invert Colors', desc: 'Full RGB negative inversion' },
  ];

export function applyVisualEffect(
  src: HTMLCanvasElement,
  effectId: VisualEffectId,
  intensity = 65,
  accentHex = '#F59E0B'
): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const norm = Math.max(0.1, Math.min(1, intensity / 100));
  const [ar, ag, ab] = hexToRgb(accentHex);

  if (effectId === 'invert') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      d[i] = 255 - d[i];
      d[i + 1] = 255 - d[i + 1];
      d[i + 2] = 255 - d[i + 2];
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'pixelate') {
    const block = Math.max(4, Math.round((Math.min(w, h) / 70) * (0.5 + norm * 1.4)));
    const sw = Math.max(4, Math.round(w / block));
    const sh = Math.max(4, Math.round(h / block));
    const small = makeCanvas(sw, sh);
    const sctx = small.getContext('2d')!;
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(src, 0, 0, sw, sh);
    const out = makeCanvas(w, h);
    const octx = out.getContext('2d')!;
    octx.imageSmoothingEnabled = false;
    octx.drawImage(small, 0, 0, w, h);
    return out;
  }

  if (effectId === 'rhinestones' || effectId === 'sequins') {
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d')!;
    const sctx = src.getContext('2d', { willReadFrequently: true })!;
    const data = sctx.getImageData(0, 0, w, h).data;
    const step = Math.max(6, Math.round((Math.min(w, h) / 68) * (0.65 + norm * 0.7)));
    const radius = effectId === 'sequins' ? step * 0.48 : step * 0.42;

    for (let y = Math.floor(step / 2); y < h; y += step) {
      const rowOffset = effectId === 'sequins' && Math.floor(y / step) % 2 === 1 ? step * 0.45 : 0;
      for (let x = Math.floor(step / 2 + rowOffset); x < w; x += step) {
        const px = Math.min(w - 1, Math.round(x));
        const py = Math.min(h - 1, Math.round(y));
        const o = (py * w + px) * 4;
        if (data[o + 3] < 90) continue;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];

        const grad = ctx.createRadialGradient(
          x - radius * 0.3,
          y - radius * 0.3,
          radius * 0.08,
          x,
          y,
          radius
        );
        if (effectId === 'rhinestones') {
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.32, `rgb(${Math.min(255, r + 55)},${Math.min(255, g + 55)},${Math.min(255, b + 55)})`);
          grad.addColorStop(0.75, `rgb(${r},${g},${b})`);
          grad.addColorStop(1, `rgb(${Math.round(r * 0.45)},${Math.round(g * 0.45)},${Math.round(b * 0.45)})`);
        } else {
          const glint = ((px * 13 + py * 7) % 10) > 6 ? 95 : 25;
          grad.addColorStop(0, `rgb(${Math.min(255, r + glint)},${Math.min(255, g + glint)},${Math.min(255, b + glint)})`);
          grad.addColorStop(0.7, `rgb(${r},${g},${b})`);
          grad.addColorStop(1, `rgb(${Math.round(r * 0.6)},${Math.round(g * 0.6)},${Math.round(b * 0.6)})`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        if (effectId === 'rhinestones') {
          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          ctx.lineWidth = Math.max(0.7, radius * 0.14);
          ctx.stroke();
        }
      }
    }
    return out;
  }

  if (effectId === '3d-puff') {
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d')!;
    const depth = Math.max(3, Math.round((Math.min(w, h) / 140) * (0.5 + norm)));

    // Stacked soft dark extrusion beneath
    ctx.save();
    ctx.filter = `brightness(0.45) blur(${Math.max(1, depth * 0.35)}px)`;
    for (let s = depth; s >= 1; s--) {
      ctx.drawImage(src, s * 0.6, s);
    }
    ctx.restore();

    // Base artwork
    ctx.drawImage(src, 0, 0);

    // Top specular highlight rim (embossed puff pillow feel)
    const puff = ctx.getImageData(0, 0, w, h);
    const d = puff.data;
    const srcData = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        const o = i * 4;
        if (srcData[o + 3] < 128) continue;
        const topAlpha = srcData[((y - 2) * w + (x - 1)) * 4 + 3];
        const botAlpha = srcData[((y + 2) * w + (x + 1)) * 4 + 3];
        const bevel = (botAlpha - topAlpha) * 0.24 * norm;
        d[o] = Math.max(0, Math.min(255, Math.round(d[o] + bevel)));
        d[o + 1] = Math.max(0, Math.min(255, Math.round(d[o + 1] + bevel)));
        d[o + 2] = Math.max(0, Math.min(255, Math.round(d[o + 2] + bevel)));
      }
    }
    ctx.putImageData(puff, 0, 0);
    return out;
  }

  if (effectId === 'emboss') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const srcImg = ctx.getImageData(0, 0, w, h);
    const s = srcImg.data;
    const dstImg = ctx.createImageData(w, h);
    const d = dstImg.data;
    const strength = 1.2 + norm * 2.2;

    const sampleLum = (sx: number, sy: number) => {
      const cx = Math.max(0, Math.min(w - 1, sx));
      const cy = Math.max(0, Math.min(h - 1, sy));
      const so = (cy * w + cx) * 4;
      return 0.299 * s[so] + 0.587 * s[so + 1] + 0.114 * s[so + 2];
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const o = idx * 4;
        if (s[o + 3] < 20) continue;
        const l1 = sampleLum(x - 1, y - 1);
        const l2 = sampleLum(x + 1, y + 1);
        const v = Math.max(0, Math.min(255, Math.round(138 + (l2 - l1) * strength)));
        d[o] = Math.round(v * 0.96);
        d[o + 1] = Math.round(v * 0.96);
        d[o + 2] = v;
        d[o + 3] = s[o + 3];
      }
    }
    ctx.putImageData(dstImg, 0, 0);
    return out;
  }

  if (effectId === 'foil') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (d[o + 3] < 20) continue;
        const lum = (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255;
        const diag = ((x / w) * 1.4 + (y / h) * 0.9) * Math.PI * 3;
        const sheen = 0.55 + 0.45 * Math.sin(diag + lum * 4.2);
        const metallic = Math.min(1.25, 0.35 + sheen * 0.78 * (0.65 + norm * 0.45));
        const spec = Math.pow(Math.max(0, sheen), 4) * 110 * norm;
        d[o] = Math.min(255, Math.round(ar * metallic + spec));
        d[o + 1] = Math.min(255, Math.round(ag * metallic + spec));
        d[o + 2] = Math.min(255, Math.round(ab * metallic + spec));
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'dither') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const bayer4 = [
      [0, 8, 2, 10],
      [12, 4, 14, 6],
      [3, 11, 1, 9],
      [15, 7, 13, 5],
    ];
    const levels = Math.max(2, Math.round(5 - norm * 3));
    const scale = 255 / (levels - 1);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (d[o + 3] < 20) continue;
        const thresh = (bayer4[y & 3][x & 3] / 16 - 0.5) * (95 * norm);
        for (let c = 0; c < 3; c++) {
          const val = Math.max(0, Math.min(255, d[o + c] + thresh));
          d[o + c] = Math.round(Math.round(val / scale) * scale);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'posterize') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const levels = Math.max(2, Math.round(7 - norm * 4));
    const step = 255 / (levels - 1);
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) continue;
      d[i] = Math.round(Math.round(d[i] / step) * step);
      d[i + 1] = Math.round(Math.round(d[i + 1] / step) * step);
      d[i + 2] = Math.round(Math.round(d[i + 2] / step) * step);
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'stencil') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const cutoff = 70 + norm * 130;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 40) {
        d[i + 3] = 0;
        continue;
      }
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (lum < cutoff) {
        d[i] = ar;
        d[i + 1] = ag;
        d[i + 2] = ab;
        d[i + 3] = 255;
      } else {
        d[i + 3] = 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'duotone') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const darkR = 18;
    const darkG = 24;
    const darkB = 64;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) continue;
      const t = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      d[i] = Math.round(darkR + (ar - darkR) * t);
      d[i + 1] = Math.round(darkG + (ag - darkG) * t);
      d[i + 2] = Math.round(darkB + (ab - darkB) * t);
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'sticker-outline') {
    const thickness = Math.max(4, Math.round((Math.min(w, h) / 55) * (0.5 + norm * 1.1)));
    const pad = thickness + 4;
    const out = makeCanvas(w + pad * 2, h + pad * 2);
    const ctx = out.getContext('2d')!;

    // Build tinted silhouette stamp
    const tint = makeCanvas(w, h);
    const tctx = tint.getContext('2d')!;
    tctx.drawImage(src, 0, 0);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = accentHex;
    tctx.fillRect(0, 0, w, h);

    // Stamp around circular perimeter
    const steps = 24;
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      ctx.drawImage(tint, pad + Math.cos(a) * thickness, pad + Math.sin(a) * thickness);
    }
    ctx.drawImage(src, pad, pad);
    return out;
  }

  if (effectId === 'retro-shadow') {
    const offset = Math.max(6, Math.round((Math.min(w, h) / 38) * (0.5 + norm)));
    const out = makeCanvas(w + offset, h + offset);
    const ctx = out.getContext('2d')!;
    const tint = makeCanvas(w, h);
    const tctx = tint.getContext('2d')!;
    tctx.drawImage(src, 0, 0);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = accentHex;
    tctx.fillRect(0, 0, w, h);

    for (let s = offset; s >= 1; s--) {
      ctx.drawImage(tint, s, s);
    }
    ctx.drawImage(src, 0, 0);
    return out;
  }

  if (effectId === 'retro-stripes') {
    const out = cloneCanvas(src);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const bandH = Math.max(6, Math.round(h / (18 + norm * 14)));
    for (let y = 0; y < h; y++) {
      const posInBand = (y % bandH) / bandH;
      const gapFrac = Math.min(0.45, (y / h) * 0.42 * (0.6 + norm * 0.6));
      if (posInBand < gapFrac) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          d[(row + x) * 4 + 3] = 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  if (effectId === 'glitch') {
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const srcData = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    const dstImg = ctx.createImageData(w, h);
    const d = dstImg.data;
    const shift = Math.max(3, Math.round((w / 85) * (0.5 + norm * 1.4)));

    for (let y = 0; y < h; y++) {
      const sliceOffset =
        Math.sin(y * 0.14) > 0.72 ? Math.round(Math.sin(y * 0.9) * shift * 1.6) : 0;
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const rx = Math.max(0, Math.min(w - 1, x - shift + sliceOffset));
        const gx = Math.max(0, Math.min(w - 1, x + sliceOffset));
        const bx = Math.max(0, Math.min(w - 1, x + shift + sliceOffset));
        const ro = (y * w + rx) * 4;
        const go = (y * w + gx) * 4;
        const bo = (y * w + bx) * 4;
        const a = Math.max(srcData[ro + 3], srcData[go + 3], srcData[bo + 3]);
        if (a < 15) continue;
        d[o] = srcData[ro];
        d[o + 1] = srcData[go + 1];
        d[o + 2] = srcData[bo + 2];
        d[o + 3] = a;
      }
    }
    ctx.putImageData(dstImg, 0, 0);
    return out;
  }

  if (effectId === 'wave') {
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d', { willReadFrequently: true })!;
    const srcData = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    const dstImg = ctx.createImageData(w, h);
    const d = dstImg.data;
    const amp = Math.max(4, Math.round((w / 55) * (0.4 + norm * 1.2)));
    const freq = (Math.PI * 2 * (2 + norm * 2.5)) / h;

    for (let y = 0; y < h; y++) {
      const dx = Math.round(Math.sin(y * freq) * amp);
      for (let x = 0; x < w; x++) {
        const sx = x + dx;
        if (sx < 0 || sx >= w) continue;
        const so = (y * w + sx) * 4;
        const o = (y * w + x) * 4;
        d[o] = srcData[so];
        d[o + 1] = srcData[so + 1];
        d[o + 2] = srcData[so + 2];
        d[o + 3] = srcData[so + 3];
      }
    }
    ctx.putImageData(dstImg, 0, 0);
    return out;
  }

  // 'ink-sketch' (Sobel contour detector)
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const s = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const dstImg = ctx.createImageData(w, h);
  const d = dstImg.data;
  const thresh = Math.max(18, 95 - norm * 65);

  const lumAt = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const o = (cy * w + cx) * 4;
    if (s[o + 3] < 20) return 255;
    return 0.299 * s[o] + 0.587 * s[o + 1] + 0.114 * s[o + 2];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (s[o + 3] < 20) continue;
      const gx =
        -lumAt(x - 1, y - 1) -
        2 * lumAt(x - 1, y) -
        lumAt(x - 1, y + 1) +
        lumAt(x + 1, y - 1) +
        2 * lumAt(x + 1, y) +
        lumAt(x + 1, y + 1);
      const gy =
        -lumAt(x - 1, y - 1) -
        2 * lumAt(x, y - 1) -
        lumAt(x + 1, y - 1) +
        lumAt(x - 1, y + 1) +
        2 * lumAt(x, y + 1) +
        lumAt(x + 1, y + 1);
      const mag = Math.hypot(gx, gy) * 0.35;
      if (mag >= thresh) {
        d[o] = 16;
        d[o + 1] = 18;
        d[o + 2] = 24;
        d[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(dstImg, 0, 0);
  return out;
}

/** 15. Add Mark (©, ®, ™, ℠, ℗) */
export function applyMarksToCanvas(
  src: HTMLCanvasElement,
  marks: DesignMark[]
): HTMLCanvasElement {
  const out = cloneCanvas(src);
  if (marks.length === 0) return out;
  const ctx = out.getContext('2d')!;
  const minDim = Math.min(out.width, out.height);

  for (const mark of marks) {
    const fontSize = Math.max(14, Math.round((mark.sizePct / 100) * minDim));
    ctx.save();
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = mark.color;
    ctx.fillText(mark.symbol, mark.x * out.width, mark.y * out.height);
    ctx.restore();
  }
  return out;
}

/** 16. Move Element (lifts masked pixels and shifts them by dxNorm, dyNorm) */
export function applyMoveElement(
  src: HTMLCanvasElement,
  mask: Uint8Array,
  dxNorm: number,
  dyNorm: number
): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const dx = Math.round(dxNorm * w);
  const dy = Math.round(dyNorm * h);

  const out = cloneCanvas(src);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const baseImg = ctx.getImageData(0, 0, w, h);
  const d = baseImg.data;
  const lifted = new Uint8ClampedArray(d.length);

  // Extract masked pixels & clear their origin
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    const o = i * 4;
    lifted[o] = d[o];
    lifted[o + 1] = d[o + 1];
    lifted[o + 2] = d[o + 2];
    lifted[o + 3] = d[o + 3];
    d[o + 3] = 0;
  }

  // Composite shifted pixels on top
  for (let y = 0; y < h; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= h) continue;
    for (let x = 0; x < w; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= w) continue;
      const so = (y * w + x) * 4;
      const sa = lifted[so + 3];
      if (sa < 8) continue;
      const to = (ty * w + tx) * 4;
      d[to] = lifted[so];
      d[to + 1] = lifted[so + 1];
      d[to + 2] = lifted[so + 2];
      d[to + 3] = sa;
    }
  }

  ctx.putImageData(baseImg, 0, 0);
  return out;
}

/**
 * Composites a masked AI-edited canvas back onto the prepared base canvas so all unmasked
 * pixels remain 100% verbatim while matching output resolution when upscaled/downscaled.
 */
export function compositeMaskedAiEdit(
  baseCanvas: HTMLCanvasElement,
  editedCanvas: HTMLCanvasElement,
  mask: Uint8Array,
  maskW: number,
  maskH: number
): HTMLCanvasElement {
  const bw = Math.max(1, baseCanvas.width);
  const bh = Math.max(1, baseCanvas.height);
  const ew = Math.max(1, editedCanvas.width);
  const eh = Math.max(1, editedCanvas.height);

  const aspectDiff = Math.abs(bw / bh - ew / eh);
  if (aspectDiff > 0.08) {
    return cloneCanvas(editedCanvas);
  }

  const out = makeCanvas(ew, eh);
  const octx = out.getContext('2d', { willReadFrequently: true })!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(baseCanvas, 0, 0, ew, eh);

  const outImg = octx.getImageData(0, 0, ew, eh);
  const editCtx = editedCanvas.getContext('2d', { willReadFrequently: true });
  if (!editCtx) return out;
  const editData = editCtx.getImageData(0, 0, ew, eh).data;
  const od = outImg.data;

  for (let y = 0; y < eh; y++) {
    const my = Math.min(maskH - 1, Math.floor((y / eh) * maskH));
    for (let x = 0; x < ew; x++) {
      const mx = Math.min(maskW - 1, Math.floor((x / ew) * maskW));
      if (!mask[my * maskW + mx]) continue;
      const o = (y * ew + x) * 4;
      od[o] = editData[o];
      od[o + 1] = editData[o + 1];
      od[o + 2] = editData[o + 2];
      od[o + 3] = editData[o + 3];
    }
  }

  octx.putImageData(outImg, 0, 0);
  return out;
}
