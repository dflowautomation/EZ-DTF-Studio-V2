import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronsLeftRight, Download, FileStack, Search } from 'lucide-react';
import { MatrixLoadingOverlay } from './MatrixLoadingOverlay';
import { rgbToHex } from '../dtf/prepEngine';
import {
  CANVAS_BG_SWATCHES,
  type PrepInteractiveState,
} from '../dtf/prepStateTypes';
import {
  formatDims,
  formatLength,
  type CanvasBgPreset,
  type DesignKind,
  type DtfRenderResult,
  type GarmentVariation,
  type HalftoneSettings,
  type MeasurementUnit,
  type SurfacePreviewMode,
  type WorkspaceTab,
} from '../dtf/types';

interface CanvasStageProps {
  workspaceTab: WorkspaceTab;
  designName: string;
  designKind: DesignKind;
  variation: GarmentVariation;
  surfaceMode: SurfacePreviewMode;
  onChangeSurfaceMode: (mode: SurfacePreviewMode) => void;
  settings: HalftoneSettings;
  activeResult: DtfRenderResult | null;
  whiteResult: DtfRenderResult | null;
  blackResult: DtfRenderResult | null;
  unit: MeasurementUnit;
  isRendering: boolean;
  onExportVariationPng: (v: GarmentVariation) => void;
  onExportVariationPsd: (v: GarmentVariation) => void;
  exportingLabel: string | null;
  // Left-panel prep integration
  canvasBgPreset: CanvasBgPreset;
  canvasBgCustomHex: string;
  prepBaseCanvas: HTMLCanvasElement | null;
  rawSourceCanvas: HTMLCanvasElement | null;
  prepInteractive: PrepInteractiveState;
  onPatchPrepInteractive: (patch: Partial<PrepInteractiveState>) => void;
  onPickCanvasColor: (picked: {
    hex: string;
    rgb: [number, number, number];
    seed: { x: number; y: number };
  }) => void;
  beforeAfterCompare: boolean;
  onToggleBeforeAfterCompare: () => void;
  initialSourceCanvas: HTMLCanvasElement | null;
  hasCommittedPrepEdits: boolean;
}

const ZOOM_LEVELS = [
  { id: 'fit', label: 'Fit', value: 1 },
  { id: '150', label: '150%', value: 1.5 },
  { id: '250', label: '250%', value: 2.5 },
  { id: '400', label: '400%', value: 4.0 },
] as const;

const STUDIO_MIN_ZOOM = 1;
const STUDIO_MAX_ZOOM = 5;
const STUDIO_WHEEL_ZOOM_STEP = 0.25;

/** Draws an offscreen source canvas cleanly onto a visible React canvas element. */
const CanvasMirror: React.FC<{
  source: HTMLCanvasElement | null;
  className?: string;
  pixelated?: boolean;
}> = ({ source, className = '', pixelated = false }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const dest = ref.current;
    if (!dest) return;
    const ctx = dest.getContext('2d');
    if (!source) {
      if (ctx) ctx.clearRect(0, 0, dest.width, dest.height);
      return;
    }
    if (dest.width !== source.width || dest.height !== source.height) {
      dest.width = source.width;
      dest.height = source.height;
    }
    if (!ctx) return;
    ctx.clearRect(0, 0, dest.width, dest.height);
    ctx.imageSmoothingEnabled = !pixelated;
    ctx.drawImage(source, 0, 0);
  }, [source, pixelated]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={pixelated ? { imageRendering: 'pixelated' } : undefined}
    />
  );
};

interface VisibleContentBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Detects the visible artwork bounding box of a canvas using a fast <=512px
 * downsampled analysis pass, ignoring outer transparent or uniform corner margins.
 */
function detectVisibleContentBounds(canvas: HTMLCanvasElement): VisibleContentBounds {
  const w = Math.max(1, canvas.width);
  const h = Math.max(1, canvas.height);
  if (canvas.width <= 0 || canvas.height <= 0) {
    return { x: 0, y: 0, w, h };
  }

  const maxDim = 512;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const aw = Math.max(1, Math.round(w * scale));
  const ah = Math.max(1, Math.round(h * scale));

  const probe = document.createElement('canvas');
  probe.width = aw;
  probe.height = ah;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  if (!pctx) return { x: 0, y: 0, w, h };

  pctx.imageSmoothingEnabled = true;
  pctx.imageSmoothingQuality = 'low';
  pctx.drawImage(canvas, 0, 0, aw, ah);
  const data = pctx.getImageData(0, 0, aw, ah).data;

  const corners = [
    0,
    (aw - 1) * 4,
    (ah - 1) * aw * 4,
    ((ah - 1) * aw + (aw - 1)) * 4,
  ];
  let transparentCorners = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (const idx of corners) {
    if (data[idx + 3] < 24) transparentCorners++;
    sumR += data[idx];
    sumG += data[idx + 1];
    sumB += data[idx + 2];
  }
  const hasTransparentBg = transparentCorners >= 2;
  const bgR = sumR / 4;
  const bgG = sumG / 4;
  const bgB = sumB / 4;

  const rowCount = new Uint16Array(ah);
  const colCount = new Uint16Array(aw);
  let totalContentPixels = 0;

  for (let y = 0; y < ah; y++) {
    const rowOff = y * aw;
    for (let x = 0; x < aw; x++) {
      const idx = (rowOff + x) * 4;
      const a = data[idx + 3];
      if (a < 28) continue;
      let isContent = true;
      if (!hasTransparentBg) {
        const diff = Math.max(
          Math.abs(data[idx] - bgR),
          Math.abs(data[idx + 1] - bgG),
          Math.abs(data[idx + 2] - bgB)
        );
        isContent = diff > 22;
      }
      if (isContent) {
        rowCount[y]++;
        colCount[x]++;
        totalContentPixels++;
      }
    }
  }

  probe.width = 0;
  probe.height = 0;

  if (totalContentPixels === 0) {
    return { x: 0, y: 0, w, h };
  }

  const minCount = totalContentPixels > 100 ? 2 : 1;
  let minX = aw;
  let maxX = -1;
  let minY = ah;
  let maxY = -1;

  for (let x = 0; x < aw; x++) {
    if (colCount[x] >= minCount) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }
  for (let y = 0; y < ah; y++) {
    if (rowCount[y] >= minCount) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // Fallback to 1px threshold if speck rejection filtered out thin hairlines
  if (maxX < minX || maxY < minY) {
    minX = aw;
    maxX = -1;
    minY = ah;
    maxY = -1;
    for (let x = 0; x < aw; x++) {
      if (colCount[x] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    for (let y = 0; y < ah; y++) {
      if (rowCount[y] > 0) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w, h };
  }

  const fx0 = Math.max(0, Math.floor((minX * w) / aw));
  const fy0 = Math.max(0, Math.floor((minY * h) / ah));
  const fx1 = Math.min(w, Math.ceil(((maxX + 1) * w) / aw));
  const fy1 = Math.min(h, Math.ceil(((maxY + 1) * h) / ah));

  return {
    x: fx0,
    y: fy0,
    w: Math.max(1, fx1 - fx0),
    h: Math.max(1, fy1 - fy0),
  };
}

/**
 * Aligns the Before canvas content bounding box 1:1 with the After canvas
 * content bounding box so the Before/After divider aligns pixel-for-pixel.
 */
function buildAlignedBeforeCanvas(
  before: HTMLCanvasElement,
  after: HTMLCanvasElement
): HTMLCanvasElement {
  const bBox = detectVisibleContentBounds(before);
  const aBox = detectVisibleContentBounds(after);

  const MAX_COMPARE_DIM = 2400;
  const afterMax = Math.max(1, after.width, after.height);
  const outScale = afterMax > MAX_COMPARE_DIM ? MAX_COMPARE_DIM / afterMax : 1;
  const outW = Math.max(1, Math.round(after.width * outScale));
  const outH = Math.max(1, Math.round(after.height * outScale));

  const dstX = (aBox.x / Math.max(1, after.width)) * outW;
  const dstY = (aBox.y / Math.max(1, after.height)) * outH;
  const dstW = (aBox.w / Math.max(1, after.width)) * outW;
  const dstH = (aBox.h / Math.max(1, after.height)) * outH;

  const bAspect = bBox.w / Math.max(1, bBox.h);
  const aAspect = aBox.w / Math.max(1, aBox.h);
  const aspectDiff = Math.abs(bAspect - aAspect) / Math.max(bAspect, aAspect, 1e-6);

  let scaleX: number;
  let scaleY: number;
  let offsetX: number;
  let offsetY: number;

  if (aspectDiff <= 0.04) {
    scaleX = dstW / Math.max(1, bBox.w);
    scaleY = dstH / Math.max(1, bBox.h);
    offsetX = dstX - bBox.x * scaleX;
    offsetY = dstY - bBox.y * scaleY;
  } else {
    const s = Math.min(dstW / Math.max(1, bBox.w), dstH / Math.max(1, bBox.h));
    scaleX = s;
    scaleY = s;
    offsetX = dstX + (dstW - bBox.w * s) / 2 - bBox.x * s;
    offsetY = dstY + (dstH - bBox.h * s) / 2 - bBox.y * s;
  }

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      before,
      0,
      0,
      before.width,
      before.height,
      offsetX,
      offsetY,
      before.width * scaleX,
      before.height * scaleY
    );
  }
  return out;
}

function getSurfaceClass(
  surfaceMode: SurfacePreviewMode,
  variation: GarmentVariation
): string {
  if (surfaceMode === 'transparency') return 'bg-transparency-grid';
  if (surfaceMode === 'underbase') return 'bg-[#090B10]';
  if (surfaceMode === 'original') return 'bg-white';
  return variation === 'white' ? 'bg-shirt-white' : 'bg-shirt-black';
}

function getSourceForMode(
  result: DtfRenderResult | null,
  surfaceMode: SurfacePreviewMode
): HTMLCanvasElement | null {
  if (!result) return null;
  if (surfaceMode === 'underbase') return result.underbaseCanvas;
  if (surfaceMode === 'original') return result.croppedOriginalCanvas;
  return result.compositeCanvas;
}

function samplePixelRgb(
  canvas: HTMLCanvasElement | null,
  nx: number,
  ny: number
): [number, number, number] | null {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const x = Math.max(0, Math.min(canvas.width - 1, Math.round(nx * (canvas.width - 1))));
  const y = Math.max(0, Math.min(canvas.height - 1, Math.round(ny * (canvas.height - 1))));
  const px = ctx.getImageData(x, y, 1, 1).data;
  if (px[3] < 5) return null;
  return [px[0], px[1], px[2]];
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  workspaceTab,
  designName,
  designKind,
  variation,
  surfaceMode,
  onChangeSurfaceMode,
  settings,
  activeResult,
  whiteResult,
  blackResult,
  unit,
  isRendering,
  onExportVariationPng,
  onExportVariationPsd,
  exportingLabel,
  canvasBgPreset,
  canvasBgCustomHex,
  prepBaseCanvas,
  rawSourceCanvas,
  prepInteractive,
  onPatchPrepInteractive,
  onPickCanvasColor,
  beforeAfterCompare,
  onToggleBeforeAfterCompare,
  initialSourceCanvas,
  hasCommittedPrepEdits,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [loupeEnabled, setLoupeEnabled] = useState<boolean>(false);
  const [compareSplitPct, setCompareSplitPct] = useState<number>(50);
  const [hoverNorm, setHoverNorm] = useState<{ x: number; y: number } | null>(null);
  const [straySelectorOverlay, setStraySelectorOverlay] = useState<
    | null
    | { mode: 'square' | 'circle'; rect: { x: number; y: number; w: number; h: number } }
    | { mode: 'custom'; points: Array<{ x: number; y: number }> }
  >(null);
  const [loupeTarget, setLoupeTarget] = useState<{ x: number; y: number }>({
    x: 0.42,
    y: 0.56,
  });
  const [loupeVariation, setLoupeVariation] = useState<GarmentVariation>(variation);
  const [loupeSurface, setLoupeSurface] = useState<'garment' | 'transparency'>('garment');
  const [loupeZoom, setLoupeZoom] = useState<number>(5);

  // Local pointer-drag state for interactive tools
  const dragModeRef = useRef<
    | null
    | {
      type: 'eraser';
      baseStrokes: PrepInteractiveState['eraserStrokes'];
      activeStroke: PrepInteractiveState['eraserStrokes'][number];
    }
    | {
      type: 'add-halftone';
      baseStrokes: PrepInteractiveState['addHalftoneStrokes'];
      activeStroke: PrepInteractiveState['addHalftoneStrokes'][number];
    }
    | {
      type: 'recolor';
      baseStrokes: PrepInteractiveState['recolorStrokes'];
      activeStroke: PrepInteractiveState['recolorStrokes'][number];
    }
    | { type: 'select-box'; startX: number; startY: number; shape: 'rectangle' | 'circle' }
    | { type: 'select-lasso'; points: Array<{ x: number; y: number }> }
    | { type: 'stray-eraser'; toggledIds: Set<number> }
    | { type: 'stray-box'; startX: number; startY: number; shape: 'square' | 'circle' }
    | { type: 'stray-lasso'; points: Array<{ x: number; y: number }> }
    | { type: 'move-element'; startX: number; startY: number; origDx: number; origDy: number }
    | { type: 'drag-mark'; markId: string; baseMarks: PrepInteractiveState['marks'] }
    | { type: 'crop'; handle: 'move' | 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; orig: { x: number; y: number; w: number; h: number } }
  >(null);

  const inlineLoupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const macroLoupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const artFrameRef = useRef<HTMLDivElement>(null);
  const compareContainerRef = useRef<HTMLDivElement>(null);
  const studioViewportRef = useRef<HTMLDivElement>(null);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanDragging, setIsPanDragging] = useState<boolean>(false);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
    startPanX: number;
    startPanY: number;
    canScrollX: boolean;
    canScrollY: boolean;
  } | null>(null);
  const draggingCompareRef = useRef<boolean>(false);
  const pendingZoomAnchorRef = useRef<{
    rx: number;
    ry: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const pendingMovePatchRef = useRef<Partial<PrepInteractiveState> | null>(null);
  const moveRafRef = useRef<number | null>(null);

  const scheduleMovePatch = (patch: Partial<PrepInteractiveState>) => {
    pendingMovePatchRef.current = { ...(pendingMovePatchRef.current ?? {}), ...patch };
    if (moveRafRef.current !== null) return;
    moveRafRef.current = window.requestAnimationFrame(() => {
      moveRafRef.current = null;
      const pending = pendingMovePatchRef.current;
      pendingMovePatchRef.current = null;
      if (pending) onPatchPrepInteractive(pending);
    });
  };

  useEffect(() => {
    return () => {
      if (moveRafRef.current !== null) {
        window.cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = null;
      }
      pendingMovePatchRef.current = null;
    };
  }, []);

  useEffect(() => {
    setPanOffset({ x: 0, y: 0 });
    panDragRef.current = null;
    setIsPanDragging(false);
  }, [zoom, designName, workspaceTab]);

  useLayoutEffect(() => {
    const pending = pendingZoomAnchorRef.current;
    if (!pending) return;
    pendingZoomAnchorRef.current = null;
    const el = studioViewportRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, pending.rx * el.scrollWidth - pending.offsetX);
    el.scrollTop = Math.max(0, pending.ry * el.scrollHeight - pending.offsetY);
  }, [zoom]);

  useEffect(() => {
    const el = studioViewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      if (el.scrollWidth > 0 && el.scrollHeight > 0) {
        pendingZoomAnchorRef.current = {
          rx: (el.scrollLeft + offsetX) / el.scrollWidth,
          ry: (el.scrollTop + offsetY) / el.scrollHeight,
          offsetX,
          offsetY,
        };
      }
      const delta = e.deltaY < 0 ? STUDIO_WHEEL_ZOOM_STEP : -STUDIO_WHEEL_ZOOM_STEP;
      setZoom((prev) =>
        Math.max(
          STUDIO_MIN_ZOOM,
          Math.min(STUDIO_MAX_ZOOM, Math.round((prev + delta) * 100) / 100)
        )
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [workspaceTab]);

  useEffect(() => {
    if (!isPanDragging) return;
    const stopDrag = () => {
      panDragRef.current = null;
      setIsPanDragging(false);
    };
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    window.addEventListener('blur', stopDrag);
    return () => {
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      window.removeEventListener('blur', stopDrag);
    };
  }, [isPanDragging]);

  useEffect(() => {
    if (beforeAfterCompare) {
      setCompareSplitPct(50);
      setLoupeEnabled(false);
    }
  }, [beforeAfterCompare]);

  useEffect(() => {
    const updateSplitFromClientX = (clientX: number) => {
      const container = compareContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pct = Math.max(
        0,
        Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100)
      );
      setCompareSplitPct(pct);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingCompareRef.current) return;
      updateSplitFromClientX(e.clientX);
    };
    const onPointerUp = () => {
      draggingCompareRef.current = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const startCompareDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    draggingCompareRef.current = true;
    const container = compareContainerRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      const pct = Math.max(
        0,
        Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100)
      );
      setCompareSplitPct(pct);
    }
  };

  const baseDisplayCanvas = getSourceForMode(activeResult, surfaceMode);
  const displayCanvas =
    prepInteractive.activeTool && prepInteractive.previewCanvas && !prepInteractive.compareOriginal
      ? prepInteractive.previewCanvas
      : prepInteractive.activeTool === 'bg-remove' && !prepInteractive.compareOriginal && rawSourceCanvas
        ? rawSourceCanvas
        : prepInteractive.activeTool && prepInteractive.compareOriginal && prepBaseCanvas
          ? prepBaseCanvas
          : baseDisplayCanvas;

  const afterCanvas = beforeAfterCompare
    ? prepInteractive.activeTool && prepInteractive.previewCanvas
      ? prepInteractive.previewCanvas
      : baseDisplayCanvas
    : displayCanvas;

  const beforeCanvas = hasCommittedPrepEdits && initialSourceCanvas
    ? initialSourceCanvas
    : activeResult?.croppedOriginalCanvas && prepInteractive.activeTool !== 'bg-remove'
      ? activeResult.croppedOriginalCanvas
      : initialSourceCanvas ?? rawSourceCanvas ?? activeResult?.croppedOriginalCanvas ?? null;

  const showSplitCompare =
    beforeAfterCompare && Boolean(afterCanvas) && Boolean(beforeCanvas);

  const alignedBeforeCanvas = useMemo(() => {
    if (!showSplitCompare || !beforeCanvas || !afterCanvas) return null;
    if (
      !hasCommittedPrepEdits &&
      prepInteractive.activeTool !== 'bg-remove' &&
      beforeCanvas.width === afterCanvas.width &&
      beforeCanvas.height === afterCanvas.height
    ) {
      return beforeCanvas;
    }
    return buildAlignedBeforeCanvas(beforeCanvas, afterCanvas);
  }, [
    showSplitCompare,
    beforeCanvas,
    afterCanvas,
    hasCommittedPrepEdits,
    prepInteractive.activeTool,
  ]);

  useEffect(() => {
    return () => {
      if (alignedBeforeCanvas && alignedBeforeCanvas !== beforeCanvas) {
        alignedBeforeCanvas.width = 0;
        alignedBeforeCanvas.height = 0;
      }
    };
  }, [alignedBeforeCanvas, beforeCanvas]);

  useEffect(() => {
    if (designKind === 'typographic-graphic') {
      setLoupeTarget({ x: 0.41, y: 0.54 });
    } else {
      setLoupeTarget({ x: 0.34, y: 0.49 });
    }
  }, [designKind]);

  useEffect(() => {
    setLoupeVariation(variation);
  }, [variation]);

  // Render inline floating 4x circular magnifier loupe
  useEffect(() => {
    if (!loupeEnabled || !hoverNorm || !displayCanvas) return;
    const dest = inlineLoupeCanvasRef.current;
    const src = displayCanvas;
    if (!dest || !src || src.width <= 0 || src.height <= 0) return;

    const ctx = dest.getContext('2d');
    if (!ctx) return;
    const size = 180;
    dest.width = size;
    dest.height = size;
    ctx.clearRect(0, 0, size, size);

    const sampleSize = Math.min(
      src.width,
      src.height,
      Math.max(1, Math.round(Math.min(src.width, src.height) * 0.14))
    );
    const sx = Math.max(
      0,
      Math.min(src.width - sampleSize, Math.round(hoverNorm.x * src.width - sampleSize / 2))
    );
    const sy = Math.max(
      0,
      Math.min(src.height - sampleSize, Math.round(hoverNorm.y * src.height - sampleSize / 2))
    );

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, sx, sy, sampleSize, sampleSize, 0, 0, size, size);
  }, [loupeEnabled, hoverNorm, displayCanvas]);

  // Render dedicated Halftone Loupe Macro Inspector canvas
  useEffect(() => {
    if (workspaceTab !== 'loupe') return;
    const result = loupeVariation === 'white' ? whiteResult : blackResult;
    const dest = macroLoupeCanvasRef.current;
    if (!result || !dest) return;

    const src = result.compositeCanvas;
    if (src.width <= 0 || src.height <= 0) return;
    const ctx = dest.getContext('2d');
    if (!ctx) return;
    const size = 560;
    dest.width = size;
    dest.height = size;
    ctx.clearRect(0, 0, size, size);

    const sampleSpan = Math.min(
      src.width,
      src.height,
      Math.max(40, Math.round(Math.min(src.width, src.height) / loupeZoom))
    );
    const sx = Math.max(
      0,
      Math.min(src.width - sampleSpan, Math.round(loupeTarget.x * src.width - sampleSpan / 2))
    );
    const sy = Math.max(
      0,
      Math.min(src.height - sampleSpan, Math.round(loupeTarget.y * src.height - sampleSpan / 2))
    );

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, sx, sy, sampleSpan, sampleSpan, 0, 0, size, size);
  }, [workspaceTab, loupeVariation, whiteResult, blackResult, loupeTarget, loupeZoom]);

  const getNormCoords = (e: React.PointerEvent | React.MouseEvent, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const isSelectionToolActive =
    (prepInteractive.activeTool === 'ai-edit' ||
      prepInteractive.activeTool === 'ai-vector' ||
      prepInteractive.activeTool === 'cleanup-edges' ||
      prepInteractive.activeTool === 'smooth-edge' ||
      prepInteractive.activeTool === 'move-element') &&
    prepInteractive.selectionMode !== 'entire';

  const pointInNormPolygon = (x: number, y: number, pts: Array<{ x: number; y: number }>) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x;
      const yi = pts[i].y;
      const xj = pts[j].x;
      const yj = pts[j].y;
      const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const handleArtPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = artFrameRef.current;
    if (!el || !prepInteractive.activeTool) return;
    const pt = getNormCoords(e, el);

    // 1. Click color picker (Remove By Color / Recolor Eyedropper / Recolor By Click / Add Halftone / Eraser Pick Color)
    if (prepInteractive.clickPickPurpose !== 'none') {
      const sampleTarget =
        prepInteractive.clickPickPurpose === 'bg-color' && rawSourceCanvas
          ? rawSourceCanvas
          : prepInteractive.clickPickPurpose === 'halftone-color'
            ? baseDisplayCanvas ?? prepBaseCanvas
            : prepBaseCanvas ?? getSourceForMode(activeResult, surfaceMode);
      const sampledRgb = samplePixelRgb(sampleTarget, pt.x, pt.y);
      if (!sampledRgb && prepInteractive.clickPickPurpose === 'eraser-color') {
        return;
      }
      const rgb = sampledRgb ?? [255, 255, 255];
      onPickCanvasColor({
        hex: rgbToHex(rgb[0], rgb[1], rgb[2]),
        rgb,
        seed: pt,
      });
      return;
    }

    // 2. Eraser drawing
    if (prepInteractive.eraserActive) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const newStroke: PrepInteractiveState['eraserStrokes'][number] = {
        points: [pt],
        sizePx: prepInteractive.eraserSizePx,
        brushType:
          prepInteractive.eraserBrushType === 'pick-color' ||
          prepInteractive.eraserBrushType === 'pick-area'
            ? 'circle'
            : prepInteractive.eraserBrushType,
      };
      const baseStrokes = prepInteractive.eraserStrokes;
      dragModeRef.current = { type: 'eraser', baseStrokes, activeStroke: newStroke };
      onPatchPrepInteractive({ eraserStrokes: [...baseStrokes, newStroke] });
      return;
    }

    // 2b. Add Halftone brush drawing
    if (prepInteractive.addHalftoneBrushActive) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const newStroke: PrepInteractiveState['addHalftoneStrokes'][number] = {
        points: [pt],
        sizePx: prepInteractive.addHalftoneBrushSizePx,
        brushType: prepInteractive.addHalftoneBrushType,
      };
      const baseStrokes = prepInteractive.addHalftoneStrokes;
      dragModeRef.current = { type: 'add-halftone', baseStrokes, activeStroke: newStroke };
      onPatchPrepInteractive({ addHalftoneStrokes: [...baseStrokes, newStroke] });
      return;
    }

    // 3. Recolor brush drawing
    if (prepInteractive.recolorBrushActive) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const newStroke: PrepInteractiveState['recolorStrokes'][number] = {
        points: [pt],
        sizePx: prepInteractive.recolorBrushSizePx,
        color: prepInteractive.recolorBrushColor,
        mode: prepInteractive.recolorBrushMode,
      };
      const baseStrokes = prepInteractive.recolorStrokes;
      dragModeRef.current = { type: 'recolor', baseStrokes, activeStroke: newStroke };
      onPatchPrepInteractive({ recolorStrokes: [...baseStrokes, newStroke] });
      return;
    }

    // 4. Stray pixel island toggle / brush / region selection
    if (prepInteractive.activeTool === 'stray-pixels' && prepInteractive.strayIslands.length > 0) {
      const sMode = prepInteractive.strayBrushMode;
      if (sMode === 'square' || sMode === 'circle') {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragModeRef.current = { type: 'stray-box', startX: pt.x, startY: pt.y, shape: sMode };
        setStraySelectorOverlay({ mode: sMode, rect: { x: pt.x, y: pt.y, w: 0.005, h: 0.005 } });
        return;
      }
      if (sMode === 'custom') {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragModeRef.current = { type: 'stray-lasso', points: [pt] };
        setStraySelectorOverlay({ mode: 'custom', points: [pt] });
        return;
      }
      if (sMode === 'eraser') {
        e.currentTarget.setPointerCapture(e.pointerId);
        const toggledIds = new Set<number>();
        const next = new Set(prepInteractive.strayRemoveIds);
        for (const isl of prepInteractive.strayIslands) {
          if (Math.hypot(isl.cx - pt.x, isl.cy - pt.y) <= 0.045) {
            toggledIds.add(isl.id);
            if (next.has(isl.id)) next.delete(isl.id);
            else next.add(isl.id);
          }
        }
        dragModeRef.current = { type: 'stray-eraser', toggledIds };
        if (toggledIds.size > 0) {
          onPatchPrepInteractive({ strayRemoveIds: next });
        }
        return;
      }

      let bestId: number | null = null;
      let bestDist = 0.045;
      for (const isl of prepInteractive.strayIslands) {
        const d = Math.hypot(isl.cx - pt.x, isl.cy - pt.y);
        if (d < bestDist) {
          bestDist = d;
          bestId = isl.id;
        }
      }
      if (bestId !== null) {
        const next = new Set(prepInteractive.strayRemoveIds);
        if (next.has(bestId)) next.delete(bestId);
        else next.add(bestId);
        onPatchPrepInteractive({ strayRemoveIds: next });
      }
      return;
    }

    // 5. Move Element: drag when selection is ready (for polygon, wait for 3+ vertices & click near/inside polygon)
    if (prepInteractive.activeTool === 'move-element' && prepInteractive.selectionRegion) {
      const reg = prepInteractive.selectionRegion;
      let readyToMove = true;
      if (reg.mode === 'polygon') {
        const pts = reg.points ?? [];
        if (pts.length < 3) {
          readyToMove = false;
        } else {
          const dx = prepInteractive.moveOffset.dx;
          const dy = prepInteractive.moveOffset.dy;
          let minX = 1;
          let minY = 1;
          let maxX = 0;
          let maxY = 0;
          for (const p of pts) {
            minX = Math.min(minX, p.x + dx);
            minY = Math.min(minY, p.y + dy);
            maxX = Math.max(maxX, p.x + dx);
            maxY = Math.max(maxY, p.y + dy);
          }
          const pad = 0.03;
          readyToMove = pt.x >= minX - pad && pt.x <= maxX + pad && pt.y >= minY - pad && pt.y <= maxY + pad;
        }
      }
      if (readyToMove) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragModeRef.current = {
          type: 'move-element',
          startX: pt.x,
          startY: pt.y,
          origDx: prepInteractive.moveOffset.dx,
          origDy: prepInteractive.moveOffset.dy,
        };
        return;
      }
    }

    // 6. Region selection (Rectangle / Circle / Custom Lasso / Polygon / By Click)
    if (isSelectionToolActive) {
      const mode = prepInteractive.selectionMode;
      if (mode === 'rectangle' || mode === 'circle') {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragModeRef.current = {
          type: 'select-box',
          startX: pt.x,
          startY: pt.y,
          shape: mode,
        };
        onPatchPrepInteractive({
          selectionRegion: { mode, rect: { x: pt.x, y: pt.y, w: 0.01, h: 0.01 } },
        });
      } else if (mode === 'custom') {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragModeRef.current = { type: 'select-lasso', points: [pt] };
        onPatchPrepInteractive({
          selectionRegion: { mode: 'custom', points: [pt] },
        });
      } else if (mode === 'polygon') {
        const existingPts =
          prepInteractive.selectionRegion?.mode === 'polygon'
            ? prepInteractive.selectionRegion.points ?? []
            : [];
        onPatchPrepInteractive({
          selectionRegion: { mode: 'polygon', points: [...existingPts, pt] },
        });
      } else if (mode === 'click') {
        onPatchPrepInteractive({
          selectionRegion: {
            mode: 'click',
            clickSeed: { x: pt.x, y: pt.y, tolerance: 38 },
          },
        });
      }
    }
  };

  const handleArtPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = artFrameRef.current;
    if (!el) return;
    const pt = getNormCoords(e, el);
    setHoverNorm(pt);

    // Live Levels RGB hover inspector (rAF-throttled)
    if (prepInteractive.activeTool === 'levels') {
      const before = samplePixelRgb(prepBaseCanvas, pt.x, pt.y);
      const after = samplePixelRgb(prepInteractive.previewCanvas ?? prepBaseCanvas, pt.x, pt.y);
      scheduleMovePatch({ levelsHoverRgb: { before, after } });
    }

    const drag = dragModeRef.current;
    if (!drag) return;

    if (drag.type === 'eraser') {
      drag.activeStroke.points.push(pt);
      scheduleMovePatch({
        eraserStrokes: [
          ...drag.baseStrokes,
          { ...drag.activeStroke, points: [...drag.activeStroke.points] },
        ],
      });
      return;
    }

    if (drag.type === 'add-halftone') {
      drag.activeStroke.points.push(pt);
      scheduleMovePatch({
        addHalftoneStrokes: [
          ...drag.baseStrokes,
          { ...drag.activeStroke, points: [...drag.activeStroke.points] },
        ],
      });
      return;
    }

    if (drag.type === 'recolor') {
      drag.activeStroke.points.push(pt);
      scheduleMovePatch({
        recolorStrokes: [
          ...drag.baseStrokes,
          { ...drag.activeStroke, points: [...drag.activeStroke.points] },
        ],
      });
      return;
    }

    if (drag.type === 'stray-eraser') {
      let changed = false;
      const next = new Set(prepInteractive.strayRemoveIds);
      for (const isl of prepInteractive.strayIslands) {
        if (drag.toggledIds.has(isl.id)) continue;
        if (Math.hypot(isl.cx - pt.x, isl.cy - pt.y) <= 0.045) {
          drag.toggledIds.add(isl.id);
          if (next.has(isl.id)) next.delete(isl.id);
          else next.add(isl.id);
          changed = true;
        }
      }
      if (changed) scheduleMovePatch({ strayRemoveIds: next });
      return;
    }

    if (drag.type === 'stray-box') {
      const x = Math.min(drag.startX, pt.x);
      const y = Math.min(drag.startY, pt.y);
      const w = Math.max(0.01, Math.abs(pt.x - drag.startX));
      const h = Math.max(0.01, Math.abs(pt.y - drag.startY));
      setStraySelectorOverlay({ mode: drag.shape, rect: { x, y, w, h } });
      return;
    }

    if (drag.type === 'stray-lasso') {
      drag.points.push(pt);
      setStraySelectorOverlay({ mode: 'custom', points: [...drag.points] });
      return;
    }

    if (drag.type === 'select-box') {
      const x = Math.min(drag.startX, pt.x);
      const y = Math.min(drag.startY, pt.y);
      const w = Math.max(0.02, Math.abs(pt.x - drag.startX));
      const h = Math.max(0.02, Math.abs(pt.y - drag.startY));
      scheduleMovePatch({
        selectionRegion: { mode: drag.shape, rect: { x, y, w, h } },
      });
      return;
    }

    if (drag.type === 'select-lasso') {
      drag.points.push(pt);
      scheduleMovePatch({
        selectionRegion: { mode: 'custom', points: [...drag.points] },
      });
      return;
    }

    if (drag.type === 'move-element') {
      scheduleMovePatch({
        moveOffset: {
          dx: drag.origDx + (pt.x - drag.startX),
          dy: drag.origDy + (pt.y - drag.startY),
        },
      });
      return;
    }

    if (drag.type === 'drag-mark') {
      scheduleMovePatch({
        marks: drag.baseMarks.map((m) =>
          m.id === drag.markId ? { ...m, x: pt.x, y: pt.y } : m
        ),
      });
      return;
    }

    if (drag.type === 'crop') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const o = drag.orig;
      let { x, y, w, h } = o;
      if (drag.handle === 'move') {
        x = Math.max(0, Math.min(1 - w, o.x + dx));
        y = Math.max(0, Math.min(1 - h, o.y + dy));
      } else if (drag.handle === 'nw') {
        x = Math.max(0, Math.min(o.x + o.w - 0.08, o.x + dx));
        y = Math.max(0, Math.min(o.y + o.h - 0.08, o.y + dy));
        w = o.x + o.w - x;
        h = o.y + o.h - y;
      } else if (drag.handle === 'ne') {
        y = Math.max(0, Math.min(o.y + o.h - 0.08, o.y + dy));
        w = Math.max(0.08, Math.min(1 - o.x, o.w + dx));
        h = o.y + o.h - y;
      } else if (drag.handle === 'sw') {
        x = Math.max(0, Math.min(o.x + o.w - 0.08, o.x + dx));
        w = o.x + o.w - x;
        h = Math.max(0.08, Math.min(1 - o.y, o.h + dy));
      } else if (drag.handle === 'se') {
        w = Math.max(0.08, Math.min(1 - o.x, o.w + dx));
        h = Math.max(0.08, Math.min(1 - o.y, o.h + dy));
      }
      scheduleMovePatch({ cropRect: { x, y, w, h } });
    }
  };

  const handleArtPointerUp = () => {
    if (moveRafRef.current !== null) {
      window.cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    const pending = pendingMovePatchRef.current;
    pendingMovePatchRef.current = null;
    if (pending) onPatchPrepInteractive(pending);

    const drag = dragModeRef.current;
    dragModeRef.current = null;

    if (drag?.type === 'stray-box' || drag?.type === 'stray-lasso') {
      const overlay = straySelectorOverlay;
      setStraySelectorOverlay(null);
      if (overlay && prepInteractive.strayIslands.length > 0) {
        const next = new Set(prepInteractive.strayRemoveIds);
        for (const isl of prepInteractive.strayIslands) {
          let hit = false;
          if (overlay.mode === 'square') {
            const { x, y, w, h } = overlay.rect;
            hit = isl.cx >= x && isl.cx <= x + w && isl.cy >= y && isl.cy <= y + h;
          } else if (overlay.mode === 'circle') {
            const { x, y, w, h } = overlay.rect;
            const cx = x + w / 2;
            const cy = y + h / 2;
            const rx = Math.max(0.005, w / 2);
            const ry = Math.max(0.005, h / 2);
            hit = ((isl.cx - cx) / rx) ** 2 + ((isl.cy - cy) / ry) ** 2 <= 1;
          } else if (overlay.mode === 'custom' && overlay.points.length >= 3) {
            hit = pointInNormPolygon(isl.cx, isl.cy, overlay.points);
          }
          if (hit) {
            if (next.has(isl.id)) next.delete(isl.id);
            else next.add(isl.id);
          }
        }
        onPatchPrepInteractive({ strayRemoveIds: next });
      }
    }
  };

  const handleMacroReticleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (e.buttons !== 1 && e.pointerType === 'mouse') {
      return;
    } else if (!e.currentTarget.hasPointerCapture(e.pointerId) && e.pointerType !== 'mouse') {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / Math.max(1, rect.height)));
    setLoupeTarget({ x, y });
  };

  // =========================================================================
  // VIEW 1: SIDE-BY-SIDE COMPARISON (WHITE SHIRT vs BLACK SHIRT)
  // =========================================================================
  if (workspaceTab === 'compare') {
    const compareSurface =
      surfaceMode === 'transparency' || surfaceMode === 'underbase'
        ? surfaceMode
        : 'garment';

    return (
      <main className="flex-1 bg-[var(--bg-app)] flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div className="min-h-12 py-2 px-3 sm:px-5 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="text-xs font-medium text-[var(--text-primary)] truncate">
              {designName}
            </span>
            <span className="text-[var(--text-faint)] hidden sm:inline" aria-hidden="true">
              /
            </span>
            <span className="text-xs text-[var(--text-muted)] whitespace-nowrap hidden sm:inline">
              White & Black Shirt Side-by-Side
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)] overflow-x-auto no-scrollbar max-w-full">
            {(
              [
                {
                  id: 'garment',
                  label: 'Garment Preview',
                  tip: 'Preview both transfers directly over simulated shirt fabric',
                },
                {
                  id: 'transparency',
                  label: 'Transparency Grid',
                  tip: 'Inspect exact alpha cutout and transparent fabric knockouts',
                },
                {
                  id: 'underbase',
                  label: 'Underbase Map',
                  tip: 'Inspect where white underbase ink fires on the DTF film',
                },
              ] as Array<{ id: SurfacePreviewMode; label: string; tip: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                data-tooltip={m.tip}
                onClick={() => onChangeSurfaceMode(m.id)}
                className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap cursor-pointer ${compareSurface === m.id
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative flex-1 min-h-0 overflow-auto p-3 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 max-w-[1400px] mx-auto">
            {(
              [
                {
                  key: 'white' as GarmentVariation,
                  title: 'White Shirt Variation',
                  result: whiteResult,
                  subtitle: 'Transparent highlights · Breathable dark halftone',
                },
                {
                  key: 'black' as GarmentVariation,
                  title: 'Black Shirt Variation',
                  result: blackResult,
                  subtitle: 'Dark-fabric contrast adapted · Soft-hand halftone',
                },
              ] as const
            ).map((panel) => (
              <div
                key={panel.key}
                className="flex flex-col border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-card)] overflow-hidden"
              >
                <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {panel.title}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      {panel.subtitle}
                    </div>
                  </div>
                  {panel.result && (
                    <div className="sm:text-right font-mono-tabular text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                      <div>
                        {panel.result.metrics.totalInkPercent.toFixed(1)}% ink ·{' '}
                        {panel.result.metrics.openFabricPercent.toFixed(0)}% open
                      </div>
                      <div>{panel.result.layers.length} preserved layers</div>
                    </div>
                  )}
                </div>

                <div
                  className={`flex-1 flex items-center justify-center p-4 sm:p-6 min-h-[240px] sm:min-h-[340px] ${getSurfaceClass(
                    compareSurface,
                    panel.key
                  )}`}
                >
                  {panel.result ? (
                    <CanvasMirror
                      source={getSourceForMode(panel.result, compareSurface)}
                      className="max-w-full max-h-[340px] sm:max-h-[420px] object-contain"
                    />
                  ) : (
                    <div className="text-xs text-neutral-400">Rendering proof...</div>
                  )}
                </div>

                <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                  <div className="text-xs font-mono-tabular text-[var(--text-muted)]">
                    {panel.result
                      ? `${panel.result.metrics.exportWidthPx} × ${panel.result.metrics.exportHeightPx} px · 300 DPI`
                      : '300 DPI'}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(exportingLabel) || !panel.result}
                      data-tooltip={`Export ${panel.title} as a layered 300 DPI PSD`}
                      onClick={() => onExportVariationPsd(panel.key)}
                      className="px-3 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <FileStack className="w-3.5 h-3.5" />
                      <span>PSD</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(exportingLabel) || !panel.result}
                      data-tooltip={`Download ${panel.title} as a print-ready 300 DPI PNG`}
                      onClick={() => onExportVariationPng(panel.key)}
                      className="px-3 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>300 DPI PNG</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <MatrixLoadingOverlay active={isRendering} label="Updating variations..." />
        </div>
      </main>
    );
  }

  // =========================================================================
  // VIEW 2: DEDICATED HALFTONE MACRO LOUPE INSPECTOR
  // =========================================================================
  if (workspaceTab === 'loupe') {
    const loupeResult = loupeVariation === 'white' ? whiteResult : blackResult;
    const reticleFraction = 100 / loupeZoom;

    return (
      <main className="flex-1 bg-[var(--bg-app)] flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div className="min-h-12 py-2 px-3 sm:px-5 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
              Halftone Dot Inspector
            </span>
            <span className="text-[var(--text-faint)]" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
              {settings.lpi} LPI · {settings.angle}° · {settings.dotShape} dots
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
              <button
                type="button"
                data-tooltip="Inspect halftone dots prepared for white shirts"
                onClick={() => setLoupeVariation('white')}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer whitespace-nowrap ${loupeVariation === 'white'
                  ? 'bg-[#2563EB] text-white font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                White Shirt
              </button>
              <button
                type="button"
                data-tooltip="Inspect halftone dots prepared for black shirts"
                onClick={() => setLoupeVariation('black')}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer whitespace-nowrap ${loupeVariation === 'black'
                  ? 'bg-[#2563EB] text-white font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                Black Shirt
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
              <button
                type="button"
                data-tooltip="Show dots over simulated shirt fabric"
                onClick={() => setLoupeSurface('garment')}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer whitespace-nowrap ${loupeSurface === 'garment'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                Fabric
              </button>
              <button
                type="button"
                data-tooltip="Show dots over a transparency checkerboard grid"
                onClick={() => setLoupeSurface('transparency')}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer whitespace-nowrap ${loupeSurface === 'transparency'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                Transparency
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
              {[3, 5, 8].map((z) => (
                <button
                  key={z}
                  type="button"
                  data-tooltip={`Magnify inspected region to ${z}× zoom`}
                  onClick={() => setLoupeZoom(z)}
                  className={`px-2 py-1 rounded text-xs font-mono-tabular cursor-pointer ${loupeZoom === z
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                >
                  {z}×
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 max-w-[1280px] mx-auto items-stretch">
            <div className="flex flex-col border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-card)] overflow-hidden">
              <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Tap or drag to inspect dark areas
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  X {Math.round(loupeTarget.x * 100)}% · Y {Math.round(loupeTarget.y * 100)}%
                </span>
              </div>
              <div
                className={`flex-1 flex items-center justify-center p-4 sm:p-6 min-h-[260px] sm:min-h-[380px] ${getSurfaceClass(
                  loupeSurface,
                  loupeVariation
                )}`}
              >
                {loupeResult && (
                  <div
                    onPointerDown={handleMacroReticleMove}
                    onPointerMove={handleMacroReticleMove}
                    className="relative inline-block cursor-crosshair select-none touch-none"
                  >
                    <CanvasMirror
                      source={loupeResult.compositeCanvas}
                      className="max-w-full max-h-[320px] sm:max-h-[430px] block object-contain"
                    />
                    <div
                      className="absolute border-2 border-[#3B82F6] bg-[#3B82F6]/10 pointer-events-none"
                      style={{
                        width: `${reticleFraction}%`,
                        height: `${reticleFraction}%`,
                        left: `${Math.max(
                          0,
                          Math.min(100 - reticleFraction, loupeTarget.x * 100 - reticleFraction / 2)
                        )}%`,
                        top: `${Math.max(
                          0,
                          Math.min(100 - reticleFraction, loupeTarget.y * 100 - reticleFraction / 2)
                        )}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-card)] overflow-hidden">
              <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  {loupeZoom}× Macro Dot Structure ({loupeVariation === 'white' ? 'White Shirt' : 'Black Shirt'})
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {settings.hardAlphaDTF ? 'Hard 1-bit DTF Alpha' : 'Soft Alpha'}
                </span>
              </div>
              <div
                className={`flex-1 flex items-center justify-center p-4 sm:p-6 min-h-[260px] sm:min-h-[380px] ${getSurfaceClass(
                  loupeSurface,
                  loupeVariation
                )}`}
              >
                <canvas
                  ref={macroLoupeCanvasRef}
                  className="w-full max-w-[360px] sm:max-w-[440px] aspect-square border border-black/20 rounded-md"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>
              <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] text-xs text-[var(--text-muted)]">
                Open gaps let cotton fabric breathe directly through dark fills, preventing heavy rubbery DTF plastisol feel while keeping crisp solid edges.
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // =========================================================================
  // VIEW 3: PRIMARY SINGLE-VARIATION STUDIO WORKSPACE (+ LIVE PREP OVERLAYS)
  // =========================================================================
  const customBgSwatch = CANVAS_BG_SWATCHES.find((s) => s.id === canvasBgPreset);
  let proofBedBgClass = getSurfaceClass(surfaceMode, variation);
  let proofBedBgStyle: React.CSSProperties | undefined;

  if (surfaceMode === 'garment') {
    if (canvasBgPreset === 'transparency') {
      proofBedBgClass = 'bg-transparency-grid';
    } else if (canvasBgPreset === 'custom') {
      proofBedBgClass = '';
      proofBedBgStyle = { backgroundColor: canvasBgCustomHex };
    } else if (customBgSwatch?.hex) {
      proofBedBgClass = '';
      proofBedBgStyle = { backgroundColor: customBgSwatch.hex };
    }
  }

  const isLightProofBg =
    surfaceMode === 'transparency' ||
    surfaceMode === 'original' ||
    (surfaceMode === 'garment' && (canvasBgPreset === 'white' || canvasBgPreset === 'gold'));

  const hasActiveCanvasPointerTool = Boolean(
    prepInteractive.activeTool &&
    (prepInteractive.clickPickPurpose !== 'none' ||
      prepInteractive.eraserActive ||
      prepInteractive.addHalftoneBrushActive ||
      prepInteractive.recolorBrushActive ||
      prepInteractive.cropActive ||
      isSelectionToolActive ||
      prepInteractive.activeTool === 'stray-pixels' ||
      prepInteractive.activeTool === 'add-mark')
  );

  const activeCursorClass =
    loupeEnabled
      ? 'cursor-none'
      : prepInteractive.clickPickPurpose !== 'none'
        ? 'cursor-crosshair'
        : prepInteractive.eraserActive ||
          prepInteractive.addHalftoneBrushActive ||
          prepInteractive.recolorBrushActive
          ? 'cursor-crosshair'
          : isSelectionToolActive
            ? prepInteractive.activeTool === 'move-element' && prepInteractive.selectionRegion
              ? 'cursor-move'
              : 'cursor-crosshair'
            : isPanDragging
              ? 'cursor-grabbing'
              : 'cursor-grab';

  const endViewportPanDrag = (e?: React.PointerEvent<HTMLDivElement>) => {
    const activeDrag = panDragRef.current;
    if (e && activeDrag && activeDrag.pointerId === e.pointerId) {
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore if capture already released
      }
    }
    if (activeDrag) {
      panDragRef.current = null;
      setIsPanDragging(false);
    }
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, textarea, select, [role="slider"]')) {
      return;
    }
    if (
      (hasActiveCanvasPointerTool || showSplitCompare) &&
      artFrameRef.current &&
      targetEl &&
      artFrameRef.current.contains(targetEl)
    ) {
      return;
    }
    const el = studioViewportRef.current;
    if (!el) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture unavailable
    }
    panDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: el.scrollLeft,
      startScrollTop: el.scrollTop,
      startPanX: panOffset.x,
      startPanY: panOffset.y,
      canScrollX: el.scrollWidth > el.clientWidth + 1,
      canScrollY: el.scrollHeight > el.clientHeight + 1,
    };
    setIsPanDragging(true);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if ((e.buttons & 1) === 0) {
      endViewportPanDrag(e);
      return;
    }
    const el = studioViewportRef.current;
    if (!el) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.canScrollX) {
      el.scrollLeft = drag.startScrollLeft - dx;
    }
    if (drag.canScrollY) {
      el.scrollTop = drag.startScrollTop - dy;
    }
    if (!drag.canScrollX || !drag.canScrollY) {
      const maxX = Math.max(160, Math.round(el.clientWidth * 0.45));
      const maxY = Math.max(120, Math.round(el.clientHeight * 0.45));
      setPanOffset({
        x: drag.canScrollX
          ? drag.startPanX
          : Math.max(-maxX, Math.min(maxX, drag.startPanX + dx)),
        y: drag.canScrollY
          ? drag.startPanY
          : Math.max(-maxY, Math.min(maxY, drag.startPanY + dy)),
      });
    }
  };

  return (
    <main className="flex-1 bg-[var(--bg-app)] flex flex-col min-w-0 overflow-y-auto lg:overflow-hidden">
      {/* Compact Responsive Stage Toolbar */}
      <div className="min-h-12 py-2 px-3 sm:px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)] overflow-x-auto no-scrollbar max-w-full">
          {(
            [
              {
                id: 'garment',
                label: 'Garment',
                tip: 'Preview artwork on simulated cotton fabric or selected background swatch',
              },
              {
                id: 'transparency',
                label: 'Transparency',
                tip: 'Check transparent background and knockout areas',
              },
              {
                id: 'underbase',
                label: 'Underbase Map',
                tip: 'Inspect the white DTF ink underbase coverage mask',
              },
              {
                id: 'original',
                label: 'Original',
                tip: 'View the unprocessed uploaded source artwork',
              },
            ] as Array<{ id: SurfacePreviewMode; label: string; tip: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              data-tooltip={mode.tip}
              onClick={() => onChangeSurfaceMode(mode.id)}
              className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap cursor-pointer ${surfaceMode === mode.id
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 overflow-x-auto no-scrollbar max-w-full">
          <div className="flex items-center gap-0.5 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
            {ZOOM_LEVELS.map((z) => (
              <button
                key={z.id}
                type="button"
                data-tooltip={
                  z.id === 'fit'
                    ? 'Fit the full transfer proof inside the canvas'
                    : `Zoom proof canvas to ${z.label} magnification`
                }
                onClick={() => setZoom(z.value)}
                className={`px-2 py-1 rounded text-xs font-mono-tabular transition-colors whitespace-nowrap cursor-pointer ${zoom === z.value
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                {z.label}
              </button>
            ))}
            {!ZOOM_LEVELS.some((z) => z.value === zoom) && (
              <span className="px-2 py-1 rounded text-xs font-mono-tabular bg-[var(--bg-active)] text-[var(--text-primary)] whitespace-nowrap">
                {Math.round(zoom * 100)}%
              </span>
            )}
          </div>

          <button
            type="button"
            data-tooltip={
              loupeEnabled
                ? 'Turn off the floating 4× halftone magnifier'
                : 'Hover over artwork to inspect halftone dots at 4× zoom'
            }
            onClick={() => {
              const next = !loupeEnabled;
              if (next && beforeAfterCompare) {
                onToggleBeforeAfterCompare();
              }
              setLoupeEnabled(next);
            }}
            className={`px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${loupeEnabled
              ? 'bg-[#2563EB] border-[#2563EB] text-white'
              : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Loupe</span>
          </button>
        </div>

        <div className="hidden xl:flex items-center gap-2 text-xs font-mono-tabular text-[var(--text-muted)] whitespace-nowrap shrink-0">
          {activeResult ? (
            <>
              <span>
                {formatDims(
                  activeResult.metrics.widthInches,
                  activeResult.metrics.heightInches,
                  unit
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {activeResult.metrics.exportWidthPx}×{activeResult.metrics.exportHeightPx} px
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--text-primary)]">300 DPI</span>
            </>
          ) : (
            <span>Preparing 300 DPI proof...</span>
          )}
        </div>
      </div>

      {/* Main Inspection Viewport */}
      <div className="relative flex-1 min-h-0 flex">
        <div
          ref={studioViewportRef}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={endViewportPanDrag}
          onPointerCancel={endViewportPanDrag}
          onLostPointerCapture={endViewportPanDrag}
          className={`flex-1 min-h-0 overflow-auto flex p-3 sm:p-6 relative select-none ${isPanDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
        >
        <div
          className={`relative m-auto rounded-xl border border-[var(--border-strong)] overflow-hidden transition-colors duration-200 flex items-center justify-center ${zoom === 1
            ? 'w-full max-w-[760px] min-h-[260px] sm:min-h-[360px] lg:min-h-[460px] px-3 pt-12 pb-5 sm:px-9 sm:pt-11 sm:pb-9'
            : 'px-9 pt-11 pb-9'
            } ${proofBedBgClass}`}
          style={{
            ...proofBedBgStyle,
            transform:
              panOffset.x !== 0 || panOffset.y !== 0
                ? `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)`
                : undefined,
            ...(zoom === 1
              ? {}
              : {
                minWidth: `${Math.round(720 * zoom)}px`,
                minHeight: `${Math.round(500 * zoom)}px`,
              }),
          }}
        >
          {/* Subtle Print Dimension Ruler Header inside Proof Bed */}
          {activeResult && (
            <div
              className={`absolute top-2.5 left-3 right-3 sm:top-3 sm:left-4 sm:right-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] sm:text-[11px] font-mono-tabular pointer-events-none select-none ${isLightProofBg ? 'text-neutral-700' : 'text-neutral-300'
                }`}
            >
              <span className="truncate">
                {showSplitCompare
                  ? 'Before / After Compare'
                  : prepInteractive.activeTool
                    ? prepInteractive.compareOriginal
                      ? 'Comparing Original Artwork'
                      : 'Live Prep Tool Preview'
                    : variation === 'white'
                      ? 'White Shirt Transfer'
                      : 'Black Shirt Transfer'}{' '}
                ·{' '}
                {surfaceMode === 'underbase'
                  ? 'White Underbase Coverage'
                  : surfaceMode === 'transparency'
                    ? 'Alpha Transparency Proof'
                    : surfaceMode === 'original'
                      ? 'Original Uploaded Source'
                      : 'Cotton Garment Proof'}
              </span>
              <span className="whitespace-nowrap">
                {formatLength(activeResult.metrics.widthInches, unit)} W ×{' '}
                {formatLength(activeResult.metrics.heightInches, unit)} H @ 300 DPI
              </span>
            </div>
          )}

          {/* Rendered Transfer Artwork + Interactive Overlays */}
          <div
            ref={artFrameRef}
            onPointerDown={handleArtPointerDown}
            onPointerMove={handleArtPointerMove}
            onPointerUp={handleArtPointerUp}
            onPointerCancel={handleArtPointerUp}
            onMouseLeave={() => setHoverNorm(null)}
            className={`relative inline-flex items-center justify-center max-w-full select-none touch-none ${activeCursorClass}`}
            style={
              displayCanvas
                ? zoom === 1
                  ? undefined
                  : {
                    width: `${Math.round(Math.min(640, displayCanvas.width) * zoom)}px`,
                  }
                : undefined
            }
          >
            {showSplitCompare && afterCanvas && beforeCanvas ? (
              (() => {
                const canvasSizeClass =
                  zoom === 1
                    ? 'block max-w-full max-h-[380px] sm:max-h-[420px] lg:max-h-[calc(100dvh-230px)] w-auto h-auto'
                    : 'block w-full h-auto';

                return (
                  <div
                    ref={compareContainerRef}
                    onPointerDown={!hasActiveCanvasPointerTool ? startCompareDrag : undefined}
                    className={`relative inline-block max-w-full ${!hasActiveCanvasPointerTool ? 'cursor-ew-resize' : ''
                      }`}
                  >
                    {/* After (Processed / Worked Artwork) — clipped to the right of the divider */}
                    <div
                      className="pointer-events-none"
                      style={{ clipPath: `inset(0 0 0 ${compareSplitPct}%)` }}
                    >
                      <CanvasMirror
                        source={afterCanvas}
                        pixelated={zoom >= 2.5 && settings.enabled}
                        className={canvasSizeClass}
                      />
                    </div>

                    {/* Before (Original Artwork) — clipped to the left of the divider */}
                    <div
                      className="absolute inset-0 pointer-events-none overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - compareSplitPct}% 0 0)` }}
                    >
                      <CanvasMirror
                        source={alignedBeforeCanvas ?? beforeCanvas}
                        pixelated={zoom >= 2.5 && settings.enabled}
                        className="w-full h-full block object-fill"
                      />
                    </div>

                    {/* Before / After Corner Badges */}
                    <span
                      className={`pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-semibold tracking-wide text-white shadow transition-opacity ${compareSplitPct <= 14 ? 'opacity-0' : 'opacity-100'
                        }`}
                    >
                      Before
                    </span>
                    <span
                      className={`pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-[#2563EB]/90 border border-white/20 text-[10px] font-semibold tracking-wide text-white shadow transition-opacity ${compareSplitPct >= 86 ? 'opacity-0' : 'opacity-100'
                        }`}
                    >
                      After
                    </span>

                    {/* Draggable Vertical Split Line & Handle */}
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Before and after comparison slider"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(compareSplitPct)}
                      onPointerDown={startCompareDrag}
                      onDoubleClick={() => setCompareSplitPct(50)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft') {
                          e.preventDefault();
                          setCompareSplitPct((p) => Math.max(0, p - 2));
                        } else if (e.key === 'ArrowRight') {
                          e.preventDefault();
                          setCompareSplitPct((p) => Math.min(100, p + 2));
                        } else if (e.key === 'Home') {
                          e.preventDefault();
                          setCompareSplitPct(0);
                        } else if (e.key === 'End') {
                          e.preventDefault();
                          setCompareSplitPct(100);
                        }
                      }}
                      className="absolute top-0 bottom-0 -translate-x-1/2 z-20 flex items-center justify-center cursor-ew-resize focus:outline-none group"
                      style={{ left: `${compareSplitPct}%`, width: '24px' }}
                    >
                      <div
                        className="w-[2px] h-full bg-white"
                        style={{ boxShadow: '0 0 6px rgba(0, 0, 0, 0.75)' }}
                      />
                      <div className="absolute w-8 h-8 rounded-full bg-[#2563EB] group-focus:ring-2 group-focus:ring-white/80 border-2 border-white text-white shadow-lg flex items-center justify-center transition-transform group-hover:scale-110">
                        <ChevronsLeftRight className="w-4 h-4" />
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : displayCanvas ? (
              <CanvasMirror
                source={displayCanvas}
                pixelated={zoom >= 2.5 && settings.enabled}
                className={
                  zoom === 1
                    ? 'block max-w-full max-h-[380px] sm:max-h-[420px] lg:max-h-[calc(100dvh-230px)] w-auto h-auto object-contain'
                    : 'block w-full h-auto'
                }
              />
            ) : (
              <div className="w-full max-w-[460px] min-h-[220px] sm:min-h-[300px] px-4 text-center flex items-center justify-center text-xs text-neutral-400">
                {isRendering
                  ? 'Separating layers and generating halftone screen...'
                  : 'Upload an artwork file to preview your DTF transfer'}
              </div>
            )}

            {/* OVERLAY 1: Manual Crop Box */}
            {prepInteractive.cropActive && displayCanvas && (
              <div className="absolute inset-0 pointer-events-none">
                <div
                  className="absolute border-2 border-[#38BDF8] shadow-[0_0_0_9999px_rgba(0,0,0,0.48)] pointer-events-auto cursor-move"
                  style={{
                    left: `${prepInteractive.cropRect.x * 100}%`,
                    top: `${prepInteractive.cropRect.y * 100}%`,
                    width: `${prepInteractive.cropRect.w * 100}%`,
                    height: `${prepInteractive.cropRect.h * 100}%`,
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const el = artFrameRef.current;
                    if (!el) return;
                    el.setPointerCapture(e.pointerId);
                    const pt = getNormCoords(e, el);
                    dragModeRef.current = {
                      type: 'crop',
                      handle: 'move',
                      startX: pt.x,
                      startY: pt.y,
                      orig: { ...prepInteractive.cropRect },
                    };
                  }}
                >
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                    <div
                      key={corner}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const el = artFrameRef.current;
                        if (!el) return;
                        el.setPointerCapture(e.pointerId);
                        const pt = getNormCoords(e, el);
                        dragModeRef.current = {
                          type: 'crop',
                          handle: corner,
                          startX: pt.x,
                          startY: pt.y,
                          orig: { ...prepInteractive.cropRect },
                        };
                      }}
                      className={`absolute w-3.5 h-3.5 bg-white border-2 border-[#2563EB] rounded-xs ${corner === 'nw'
                        ? '-top-2 -left-2 cursor-nwse-resize'
                        : corner === 'ne'
                          ? '-top-2 -right-2 cursor-nesw-resize'
                          : corner === 'sw'
                            ? '-bottom-2 -left-2 cursor-nesw-resize'
                            : '-bottom-2 -right-2 cursor-nwse-resize'
                        }`}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* OVERLAY 2: Selection Regions (Rectangle / Circle / Custom / Polygon / Click) */}
            {prepInteractive.selectionRegion && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {prepInteractive.selectionRegion.mode === 'rectangle' &&
                  prepInteractive.selectionRegion.rect && (
                    <rect
                      x={
                        (prepInteractive.selectionRegion.rect.x +
                          (prepInteractive.activeTool === 'move-element'
                            ? prepInteractive.moveOffset.dx
                            : 0)) *
                        100
                      }
                      y={
                        (prepInteractive.selectionRegion.rect.y +
                          (prepInteractive.activeTool === 'move-element'
                            ? prepInteractive.moveOffset.dy
                            : 0)) *
                        100
                      }
                      width={prepInteractive.selectionRegion.rect.w * 100}
                      height={prepInteractive.selectionRegion.rect.h * 100}
                      fill="rgba(56,189,248,0.14)"
                      stroke="#38BDF8"
                      strokeWidth="0.6"
                      strokeDasharray="2 1.2"
                    />
                  )}
                {prepInteractive.selectionRegion.mode === 'circle' &&
                  prepInteractive.selectionRegion.rect && (
                    <ellipse
                      cx={
                        (prepInteractive.selectionRegion.rect.x +
                          prepInteractive.selectionRegion.rect.w / 2 +
                          (prepInteractive.activeTool === 'move-element'
                            ? prepInteractive.moveOffset.dx
                            : 0)) *
                        100
                      }
                      cy={
                        (prepInteractive.selectionRegion.rect.y +
                          prepInteractive.selectionRegion.rect.h / 2 +
                          (prepInteractive.activeTool === 'move-element'
                            ? prepInteractive.moveOffset.dy
                            : 0)) *
                        100
                      }
                      rx={(prepInteractive.selectionRegion.rect.w / 2) * 100}
                      ry={(prepInteractive.selectionRegion.rect.h / 2) * 100}
                      fill="rgba(56,189,248,0.14)"
                      stroke="#38BDF8"
                      strokeWidth="0.6"
                      strokeDasharray="2 1.2"
                    />
                  )}
                {(prepInteractive.selectionRegion.mode === 'custom' ||
                  prepInteractive.selectionRegion.mode === 'polygon') &&
                  prepInteractive.selectionRegion.points &&
                  prepInteractive.selectionRegion.points.length >= 2 && (
                    <polygon
                      points={prepInteractive.selectionRegion.points
                        .map(
                          (p) =>
                            `${(p.x +
                              (prepInteractive.activeTool === 'move-element'
                                ? prepInteractive.moveOffset.dx
                                : 0)) *
                            100
                            },${(p.y +
                              (prepInteractive.activeTool === 'move-element'
                                ? prepInteractive.moveOffset.dy
                                : 0)) *
                            100
                            }`
                        )
                        .join(' ')}
                      fill="rgba(56,189,248,0.14)"
                      stroke="#38BDF8"
                      strokeWidth="0.6"
                      strokeDasharray="2 1.2"
                    />
                  )}
                {prepInteractive.selectionRegion.mode === 'click' &&
                  prepInteractive.selectionRegion.clickSeed && (
                    <circle
                      cx={
                        (prepInteractive.selectionRegion.clickSeed.x +
                          (prepInteractive.activeTool === 'move-element'
                            ? prepInteractive.moveOffset.dx
                            : 0)) *
                        100
                      }
                      cy={
                        (prepInteractive.selectionRegion.clickSeed.y +
                          (prepInteractive.activeTool === 'move-element'
                            ? prepInteractive.moveOffset.dy
                            : 0)) *
                        100
                      }
                      r="2.2"
                      fill="rgba(56,189,248,0.35)"
                      stroke="#38BDF8"
                      strokeWidth="0.6"
                    />
                  )}
              </svg>
            )}

            {/* OVERLAY 3: Stray Pixel Finder Island Outlines (Red = Remove, Gray = Keep) */}
            {prepInteractive.activeTool === 'stray-pixels' &&
              prepInteractive.strayIslands.length > 0 && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {prepInteractive.strayIslands.map((isl) => {
                    const willRemove = prepInteractive.strayRemoveIds.has(isl.id);
                    const pad = 0.7;
                    return (
                      <rect
                        key={isl.id}
                        x={Math.max(0, isl.minX * 100 - pad)}
                        y={Math.max(0, isl.minY * 100 - pad)}
                        width={Math.max(1.6, (isl.maxX - isl.minX) * 100 + pad * 2)}
                        height={Math.max(1.6, (isl.maxY - isl.minY) * 100 + pad * 2)}
                        fill={willRemove ? 'rgba(239,68,68,0.22)' : 'rgba(156,163,175,0.16)'}
                        stroke={willRemove ? '#EF4444' : '#9CA3AF'}
                        strokeWidth="0.45"
                      />
                    );
                  })}
                </svg>
              )}

            {/* OVERLAY 3b: Stray Pixel Region Selector Preview */}
            {prepInteractive.activeTool === 'stray-pixels' && straySelectorOverlay && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {straySelectorOverlay.mode === 'square' && (
                  <rect
                    x={straySelectorOverlay.rect.x * 100}
                    y={straySelectorOverlay.rect.y * 100}
                    width={straySelectorOverlay.rect.w * 100}
                    height={straySelectorOverlay.rect.h * 100}
                    fill="rgba(56,189,248,0.16)"
                    stroke="#38BDF8"
                    strokeWidth="0.6"
                    strokeDasharray="2 1.2"
                  />
                )}
                {straySelectorOverlay.mode === 'circle' && (
                  <ellipse
                    cx={(straySelectorOverlay.rect.x + straySelectorOverlay.rect.w / 2) * 100}
                    cy={(straySelectorOverlay.rect.y + straySelectorOverlay.rect.h / 2) * 100}
                    rx={(straySelectorOverlay.rect.w / 2) * 100}
                    ry={(straySelectorOverlay.rect.h / 2) * 100}
                    fill="rgba(56,189,248,0.16)"
                    stroke="#38BDF8"
                    strokeWidth="0.6"
                    strokeDasharray="2 1.2"
                  />
                )}
                {straySelectorOverlay.mode === 'custom' && straySelectorOverlay.points.length >= 2 && (
                  <polygon
                    points={straySelectorOverlay.points
                      .map((p) => `${p.x * 100},${p.y * 100}`)
                      .join(' ')}
                    fill="rgba(56,189,248,0.16)"
                    stroke="#38BDF8"
                    strokeWidth="0.6"
                    strokeDasharray="2 1.2"
                  />
                )}
              </svg>
            )}

            {/* OVERLAY 4: Draggable Marks (©, ®, ™, ℠, ℗) */}
            {prepInteractive.activeTool === 'add-mark' &&
              prepInteractive.marks.map((mark) => (
                <div
                  key={mark.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const el = artFrameRef.current;
                    if (el) el.setPointerCapture(e.pointerId);
                    onPatchPrepInteractive({ selectedMarkId: mark.id });
                    dragModeRef.current = {
                      type: 'drag-mark',
                      markId: mark.id,
                      baseMarks: prepInteractive.marks,
                    };
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 cursor-move flex items-center justify-center ${mark.id === prepInteractive.selectedMarkId
                    ? 'border-[#38BDF8] bg-[#38BDF8]/20'
                    : 'border-white/50 bg-black/20 hover:border-[#38BDF8]'
                    }`}
                  style={{
                    left: `${mark.x * 100}%`,
                    top: `${mark.y * 100}%`,
                  }}
                />
              ))}

            {/* OVERLAY 5: Live Brush Ring for Eraser / Add Halftone / Recolor */}
            {(prepInteractive.eraserActive ||
              prepInteractive.addHalftoneBrushActive ||
              prepInteractive.recolorBrushActive) &&
              hoverNorm &&
              (() => {
                const rawSizePx = prepInteractive.eraserActive
                  ? prepInteractive.eraserSizePx
                  : prepInteractive.addHalftoneBrushActive
                    ? prepInteractive.addHalftoneBrushSizePx
                    : prepInteractive.recolorBrushSizePx;
                const frameEl = artFrameRef.current;
                const frameMax = frameEl
                  ? Math.max(frameEl.clientWidth, frameEl.clientHeight)
                  : 600;
                const ringPx = Math.max(8, (rawSizePx / 600) * frameMax);
                const isSquare =
                  (prepInteractive.eraserActive && prepInteractive.eraserBrushType === 'square') ||
                  (prepInteractive.addHalftoneBrushActive &&
                    prepInteractive.addHalftoneBrushType === 'square');
                return (
                  <div
                    className="absolute pointer-events-none border-2 border-[#38BDF8] bg-[#38BDF8]/10 -translate-x-1/2 -translate-y-1/2"
                    style={{
                      left: `${hoverNorm.x * 100}%`,
                      top: `${hoverNorm.y * 100}%`,
                      width: `${ringPx}px`,
                      height: `${ringPx}px`,
                      borderRadius: isSquare ? '2px' : '9999px',
                    }}
                  />
                );
              })()}

            {/* Floating 4x Halftone Loupe */}
            {loupeEnabled && hoverNorm && displayCanvas && (
              <div
                className={`absolute pointer-events-none rounded-full border-2 border-[#3B82F6] shadow-2xl overflow-hidden ${proofBedBgClass}`}
                style={{
                  ...proofBedBgStyle,
                  width: 180,
                  height: 180,
                  left: `calc(${hoverNorm.x * 100}% - 90px)`,
                  top: `calc(${hoverNorm.y * 100}% - 90px)`,
                }}
              >
                <canvas
                  ref={inlineLoupeCanvasRef}
                  className="w-full h-full block"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div className="absolute inset-x-0 bottom-1.5 text-center">
                  <span className="bg-black/75 text-white text-[10px] font-mono-tabular px-2 py-0.5 rounded">
                    4× · {settings.lpi} LPI
                  </span>
                </div>
              </div>
            )}
          </div>

          {surfaceMode === 'underbase' && (
            <div className="absolute bottom-2.5 left-3 right-3 sm:right-auto sm:left-4 sm:bottom-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-300 bg-black/70 px-3 py-1.5 rounded-md">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#E0F2FE] inline-block" />
                White underbase fires
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#090B10] border border-neutral-600 inline-block" />
                Open breathable fabric
              </span>
            </div>
          )}
        </div>
      </div>

      <MatrixLoadingOverlay
        active={isRendering}
        label={displayCanvas ? 'Updating design...' : 'Loading design...'}
      />
    </div>
  </main>
  );
};
