import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Circle,
  Contrast,
  Crop,
  Download,
  Eraser,
  Eye,
  Grip,
  Hexagon,
  Image as ImageIcon,
  ImageMinus,
  KeyRound,
  Lasso,
  Layers,
  Loader2,
  MousePointerClick,
  Move,
  Paintbrush,
  Palette,
  PenTool,
  Pipette,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Stamp,
  Sun,
  Trash2,
  Undo2,
  Redo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  VISUAL_EFFECT_LIST,
  addMarginCanvas,
  applyBrighten,
  applyCleanupEdges,
  applyDefringe,
  applyEraserByColor,
  applyEraserStrokes,
  applyLevels,
  applyMarksToCanvas,
  applyMoveElement,
  applyRecolor,
  applySaturationContrast,
  applySmoothEdge,
  applyVisualEffect,
  autoCropCanvas,
  autoRemoveBackground,
  buildSelectionMask,
  canvasToPngDataUrl,
  cloneCanvas,
  compositeMaskedAiEdit,
  computeAutoLevelsParams,
  computeLuminanceHistogram,
  extractDominantColors,
  findStrayPixelIslands,
  flattenImageToColor,
  hexToRgb,
  loadExactCanvas,
  manualCropCanvas,
  removeBgByColor,
  removeOuterPixels,
  removeStrayIslands,
  selectionMaskToBinaryPngDataUrl,
} from '../dtf/prepEngine';
import { ByokAiError, runByokAiEdit, runByokAiRemoveBg } from '../dtf/byokAiClient';
import { getActiveByokModel, type ByokAiConfig } from '../dtf/byokSettings';
import type { PrepInteractiveState } from '../dtf/prepStateTypes';
import type {
  DesignMark,
  EraserStroke,
  ManualHalftoneRule,
  MarkSymbol,
  NoHalftoneColorRule,
  PrepToolId,
  SelectionMode,
  VisualEffectId,
} from '../dtf/types';

interface PrepToolPopoverProps {
  activeDesignId: string;
  tool: PrepToolId;
  baseCanvas: HTMLCanvasElement | null;
  rawSourceCanvas: HTMLCanvasElement | null;
  interactive: PrepInteractiveState;
  onPatchInteractive: (patch: Partial<PrepInteractiveState>) => void;
  onSwitchTool: (tool: PrepToolId) => void;
  onClose: () => void;
  onCommitCanvas: (
    canvas: HTMLCanvasElement,
    toastLabel: string,
    extra?: {
      vectorSvg?: string;
      targetDesignId?: string;
      forceFullColor?: boolean;
      clearNoHalftone?: boolean;
    }
  ) => void;
  halftoneEnabled: boolean;
  committedNoHalftoneCount: number;
  onCommitNoHalftoneStrokes: (strokes: EraserStroke[]) => void;
  onCommitNoHalftoneColor: (rule: NoHalftoneColorRule) => void;
  onClearNoHalftoneStrokes: () => void;
  committedManualHalftoneRules: ManualHalftoneRule[];
  onCommitManualHalftoneRule: (rule: ManualHalftoneRule) => void;
  onRemoveManualHalftoneRule: (ruleId: string) => void;
  onClearManualHalftoneRules: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onNotify: (msg: string) => void;
  lastPickedColor: { hex: string; rgb: [number, number, number]; seed: { x: number; y: number } } | null;
  byokConfig: ByokAiConfig;
  isByokConfigured: boolean;
  onOpenAiSettings: () => void;
}

function estimateUpscaleDims(
  width: number,
  height: number,
  mode: 'photo' | 'graphic' | 'transparent' | 'wonder3'
): { targetWidth: number; targetHeight: number; scaleLabel: string } {
  const sw = Math.max(1, Math.round(width));
  const sh = Math.max(1, Math.round(height));
  const coarse = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)')?.matches ?? false);
  const lowCpu = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const navMem = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
  const mobile = coarse || lowCpu || (typeof navMem === 'number' && navMem <= 4);
  const maxDim = mode === 'transparent' ? (mobile ? 2048 : 3072) : mobile ? 2560 : 3840;
  const longEdge = Math.max(sw, sh);
  if (longEdge >= maxDim) {
    return { targetWidth: sw, targetHeight: sh, scaleLabel: '1× polish' };
  }
  const scale = Math.min(4, Math.max(1, maxDim / longEdge));
  const targetWidth = Math.max(sw, Math.round(sw * scale));
  const targetHeight = Math.max(sh, Math.round(sh * scale));
  return {
    targetWidth,
    targetHeight,
    scaleLabel: `${Number((targetWidth / sw).toFixed(1))}×`,
  };
}

async function downscaleFileToDataUrl(file: File, maxDim = 1536): Promise<string> {
  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode reference image "${file.name}".`));
      el.src = rawUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w <= 0 || h <= 0) throw new Error(`Invalid image dimensions in "${file.name}".`);
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const dw = Math.max(1, Math.round(w * scale));
    const dh = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, dw, dh);
    const usePng = file.type === 'image/png' || file.type === 'image/webp';
    return usePng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(rawUrl);
  }
}

const SELECTION_OPTIONS: Array<{
  id: SelectionMode;
  label: string;
  altAllLabel?: string;
  icon: React.FC<{ className?: string }>;
  tip: string;
}> = [
    { id: 'entire', label: 'Entire design', altAllLabel: 'Select all', icon: ImageIcon, tip: 'Apply across the entire artwork' },
    { id: 'rectangle', label: 'Rectangle', icon: Square, tip: 'Drag a rectangular selection box on the artwork' },
    { id: 'circle', label: 'Circle', icon: Circle, tip: 'Drag an elliptical/circular selection region on the artwork' },
    { id: 'custom', label: 'Custom', icon: Lasso, tip: 'Draw a freehand lasso selection on the artwork' },
    { id: 'polygon', label: 'Polygon', icon: Hexagon, tip: 'Click points around a polygon and double-click to close' },
    { id: 'click', label: 'By click', icon: MousePointerClick, tip: 'Click a color area on the artwork to auto-select it' },
  ];

const MARK_SYMBOLS: MarkSymbol[] = ['©', '®', '™', '℠', '℗'];

const TOOL_TITLES: Record<PrepToolId, string> = {
  'ai-upscale': '4K Upscale',
  'ai-edit': 'AI Image Edit',
  'ai-vector': 'Vectorize SVG',
  'bg-remove': 'Background Remove',
  eraser: 'Eraser',
  'add-halftone': 'Add Halftone',
  crop: 'Crop',
  brighten: 'Brighten Design',
  'extra-menu': 'Extra Features',
  'sat-contrast': 'Saturation/Contrast',
  recolor: 'Recolor',
  levels: 'Levels',
  'stray-pixels': 'Stray Pixel Finder',
  defringe: 'Defringe',
  'cleanup-edges': 'Cleanup edges',
  'smooth-edge': 'Smooth Edge',
  effects: 'Effects',
  'add-mark': 'Add Mark',
  'move-element': 'Move Element',
};

export const PrepToolPopover: React.FC<PrepToolPopoverProps> = ({
  activeDesignId,
  tool,
  baseCanvas,
  rawSourceCanvas,
  interactive,
  onPatchInteractive,
  onSwitchTool,
  onClose,
  onCommitCanvas,
  halftoneEnabled,
  committedNoHalftoneCount,
  onCommitNoHalftoneStrokes,
  onCommitNoHalftoneColor,
  onClearNoHalftoneStrokes,
  committedManualHalftoneRules,
  onCommitManualHalftoneRule,
  onRemoveManualHalftoneRule,
  onClearManualHalftoneRules,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onNotify,
  lastPickedColor,
  byokConfig,
  isByokConfigured,
  onOpenAiSettings,
}) => {
  // Common async busy state
  const [aiBusyLabel, setAiBusyLabel] = useState<string | null>(null);
  const [aiError, setAiError] = useState<{ message: string; shouldOpenSettings?: boolean } | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [tool]);

  // 1. 4K Upscale state
  const [upscaleMode, setUpscaleMode] = useState<'photo' | 'graphic' | 'transparent' | 'wonder3'>('graphic');
  const [upscaleBg, setUpscaleBg] = useState<'white' | 'black' | 'custom'>('white');
  const [upscaleBgHex, setUpscaleBgHex] = useState<string>('#FFFFFF');

  // 2. AI Image Edit state
  const [aiEditPrompt, setAiEditPrompt] = useState<string>('');
  const [aiEditRefs, setAiEditRefs] = useState<string[]>([]);
  const [aiEditResolution, setAiEditResolution] = useState<'1K' | '2K' | '4K'>('2K');
  const [aiEditBg, setAiEditBg] = useState<'transparent' | 'white' | 'black' | 'custom'>('transparent');
  const [aiEditBgHex, setAiEditBgHex] = useState<string>('#FFFFFF');
  const refInputRef = useRef<HTMLInputElement>(null);

  // 3. Vectorize SVG state
  const [vectorMode, setVectorMode] = useState<'basic' | 'premium'>('basic');
  const [vectorReplaceBehind, setVectorReplaceBehind] = useState<boolean>(true);
  const [lastVectorResult, setLastVectorResult] = useState<{
    svgCode: string;
    isPartial: boolean;
    byteSize: number;
  } | null>(null);

  // 4. Background Remove state
  const [bgSubMode, setBgSubMode] = useState<'menu' | 'by-color' | 'pick-area' | 'auto' | 'outer'>('menu');
  const [bgTargetHex, setBgTargetHex] = useState<string>('#FFFFFF');
  const [bgAreaSeed, setBgAreaSeed] = useState<{ x: number; y: number } | null>(null);
  const [bgTolerance, setBgTolerance] = useState<number>(30);
  const [bgContiguous, setBgContiguous] = useState<boolean>(false);
  const [bgChokePx, setBgChokePx] = useState<number>(2);

  // 5. Eraser state uses interactive.eraserMode synced with CanvasStage & App live de-halftoning
  const [eraserPalette, setEraserPalette] = useState<string[]>([]);
  const eraserColorPickerRef = useRef<HTMLInputElement>(null);

  // 5b. Add Halftone state
  const [halftonePalette, setHalftonePalette] = useState<string[]>([]);
  const halftoneColorPickerRef = useRef<HTMLInputElement>(null);

  // 6. Crop state
  const [autoCropTol, setAutoCropTol] = useState<number>(24);

  // 7. Brighten state
  const [brightenAmount, setBrightenAmount] = useState<number>(25);
  const [brightenPreview, setBrightenPreview] = useState<boolean>(true);

  // 8. Saturation/Contrast state
  const [satPreview, setSatPreview] = useState<boolean>(true);
  const [saturationPct, setSaturationPct] = useState<number>(100);
  const [contrastVal, setContrastVal] = useState<number>(0);
  const [blackAndWhite, setBlackAndWhite] = useState<boolean>(false);

  // 9. Recolor state
  const [recolorTab, setRecolorTab] = useState<'anything' | 'pixels' | 'layer-behind' | 'click'>('anything');
  const [recolorColor, setRecolorColor] = useState<string>('#FFFFFF');
  const [recolorHasColor, setRecolorHasColor] = useState<boolean>(true);
  const [recolorTolerance, setRecolorTolerance] = useState<number>(32);

  // 10. Levels state
  const [inBlack, setInBlack] = useState<number>(0);
  const [inGamma, setInGamma] = useState<number>(1.0);
  const [inWhite, setInWhite] = useState<number>(255);
  const [outBlack, setOutBlack] = useState<number>(0);
  const [outWhite, setOutWhite] = useState<number>(255);
  const [inBlackDraft, setInBlackDraft] = useState<string>('0');
  const [inGammaDraft, setInGammaDraft] = useState<string>('1');
  const [inWhiteDraft, setInWhiteDraft] = useState<string>('255');
  const histCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    setInBlackDraft(String(inBlack));
  }, [inBlack]);
  useEffect(() => {
    setInGammaDraft(String(inGamma));
  }, [inGamma]);
  useEffect(() => {
    setInWhiteDraft(String(inWhite));
  }, [inWhite]);

  // 11. Stray Pixel Finder state
  const [strayLines, setStrayLines] = useState<boolean>(false);
  const [strayMaxPx, setStrayMaxPx] = useState<number>(8);
  const [strayMinDist, setStrayMinDist] = useState<number>(0);

  // 12. Defringe state
  const [defringeTol, setDefringeTol] = useState<number>(100);

  // 13. Cleanup edges state
  const [cleanupPreview, setCleanupPreview] = useState<boolean>(true);
  const [cleanupColors, setCleanupColors] = useState<string[]>([]);
  const [cleanupSmooth, setCleanupSmooth] = useState<number>(2);
  const [cleanupSpecks, setCleanupSpecks] = useState<number>(35);

  // 14. Smooth edge state
  const [smoothStrength, setSmoothStrength] = useState<number>(3);

  // 15. Effects state
  const [selectedEffect, setSelectedEffect] = useState<VisualEffectId | null>(null);
  const [effectIntensity, setEffectIntensity] = useState<number>(65);
  const [effectAccentHex, setEffectAccentHex] = useState<string>('#F59E0B');
  const [effectThumbs, setEffectThumbs] = useState<Record<string, string>>({});

  // 16. Add Mark state
  const [markColor, setMarkColor] = useState<string>('#FFFFFF');
  const [markSizePct, setMarkSizePct] = useState<number>(7);

  // Pick working canvas: for bg-remove on unedited JPG, prefer rawSourceCanvas so user can actually remove its background
  const workingCanvas = tool === 'bg-remove' ? rawSourceCanvas ?? baseCanvas : baseCanvas;

  // Reset tool-specific interactive flags and abort in-flight AI requests on tool/design switch
  useEffect(() => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiError(null);
    setAiBusyLabel(null);
    setBgSubMode('menu');
    setBgAreaSeed(null);
    setLastVectorResult(null);
    setSelectedEffect(null);
    setRecolorTab('anything');
    onPatchInteractive({
      previewCanvas: null,
      compareOriginal: false,
      selectionMode: tool === 'move-element' ? 'rectangle' : 'entire',
      selectionRegion: null,
      cropActive: false,
      eraserActive: tool === 'eraser',
      eraserMode: 'design',
      eraserBrushType: 'circle',
      eraserStrokes: [],
      eraserColorRgb: null,
      eraserColorHex: '#000000',
      eraserColorTolerance: 32,
      eraserColorSeed: null,
      clickPickPurpose: tool === 'add-halftone' ? 'halftone-color' : 'none',
      addHalftoneMode: 'color',
      addHalftoneCoverage: 'entire',
      addHalftoneEdgeWidthPct: 5,
      addHalftoneColorRgb: null,
      addHalftoneColorHex: '#000000',
      addHalftoneTolerance: 36,
      addHalftoneSeed: null,
      addHalftoneBrushActive: false,
      addHalftoneBrushType: 'circle',
      addHalftoneBrushSizePx: 36,
      addHalftoneStrokes: [],
      recolorBrushActive: tool === 'recolor',
      recolorStrokes: [],
      strayIslands: [],
      strayRemoveIds: new Set<number>(),
      strayBrushMode: 'toggle',
      marks: [],
      selectedMarkId: null,
      moveElementActive: tool === 'move-element',
      moveOffset: { dx: 0, dy: 0 },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, activeDesignId]);

  useEffect(() => {
    return () => {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
    };
  }, []);

  // Sync picked color from canvas click into active tool
  useEffect(() => {
    if (!lastPickedColor) return;
    if (tool === 'bg-remove' && bgSubMode === 'by-color') {
      setBgTargetHex(lastPickedColor.hex);
    } else if (tool === 'bg-remove' && bgSubMode === 'pick-area') {
      setBgTargetHex(lastPickedColor.hex);
      setBgAreaSeed(lastPickedColor.seed);
    } else if (tool === 'eraser' && interactive.clickPickPurpose === 'eraser-color') {
      onPatchInteractive({
        eraserColorRgb: lastPickedColor.rgb,
        eraserColorHex: lastPickedColor.hex,
        eraserColorSeed:
          interactive.eraserBrushType === 'pick-area' ? lastPickedColor.seed : null,
      });
    } else if (tool === 'add-halftone' && interactive.clickPickPurpose === 'halftone-color') {
      onPatchInteractive({
        addHalftoneColorRgb: lastPickedColor.rgb,
        addHalftoneColorHex: lastPickedColor.hex,
        addHalftoneSeed:
          interactive.addHalftoneMode === 'area' ? lastPickedColor.seed : null,
      });
    } else if (tool === 'recolor' && interactive.clickPickPurpose === 'recolor-pick') {
      setRecolorColor(lastPickedColor.hex);
      setRecolorHasColor(true);
      onPatchInteractive({
        recolorBrushColor: lastPickedColor.hex,
        clickPickPurpose: recolorTab === 'click' ? 'recolor-click' : 'none',
        recolorBrushActive: recolorTab !== 'click',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastPickedColor]);

  // Extract palette when opening Cleanup Edges, Add Halftone, or Eraser
  useEffect(() => {
    if (tool === 'cleanup-edges' && workingCanvas) {
      setCleanupColors(extractDominantColors(workingCanvas, 8));
    } else if (tool === 'add-halftone' && workingCanvas) {
      setHalftonePalette(extractDominantColors(workingCanvas, 8));
    } else if (tool === 'eraser' && workingCanvas) {
      setEraserPalette(extractDominantColors(workingCanvas, 8));
    }
  }, [tool, workingCanvas]);

  // Render Levels histogram onto mini canvas
  useEffect(() => {
    if (tool !== 'levels' || !workingCanvas || !histCanvasRef.current) return;
    const hist = computeLuminanceHistogram(workingCanvas);
    const canvas = histCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = 256;
    canvas.height = 84;
    ctx.fillStyle = '#0D1017';
    ctx.fillRect(0, 0, 256, 84);

    let maxBin = 1;
    for (let i = 1; i < 255; i++) {
      if (hist[i] > maxBin) maxBin = hist[i];
    }
    const maxLog = Math.log1p(maxBin);
    ctx.fillStyle = '#E5E7EB';
    for (let x = 0; x < 256; x++) {
      const h = Math.round((Math.log1p(hist[x]) / Math.max(0.01, maxLog)) * 78);
      ctx.fillRect(x, 84 - h, 1, h);
    }

    // Shadow / Midtone / Highlight guide lines
    ctx.fillStyle = 'rgba(56,189,248,0.65)';
    ctx.fillRect(inBlack, 0, 1.5, 84);
    ctx.fillRect(inWhite, 0, 1.5, 84);
  }, [tool, workingCanvas, inBlack, inWhite]);

  // Generate real mini thumbnails for all 17 Effects when Effects tool opens (debounced for color picker drags)
  useEffect(() => {
    if (tool !== 'effects' || !workingCanvas) return;
    let cancelled = false;
    let rafId = 0;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const scale = Math.min(1, 112 / Math.max(workingCanvas.width, workingCanvas.height));
      const tw = Math.max(24, Math.round(workingCanvas.width * scale));
      const th = Math.max(24, Math.round(workingCanvas.height * scale));
      const mini = document.createElement('canvas');
      mini.width = tw;
      mini.height = th;
      mini.getContext('2d')!.drawImage(workingCanvas, 0, 0, tw, th);

      const nextThumbs: Record<string, string> = {};
      let idx = 0;
      const runBatch = () => {
        if (cancelled) return;
        const end = Math.min(VISUAL_EFFECT_LIST.length, idx + 4);
        for (; idx < end; idx++) {
          const eff = VISUAL_EFFECT_LIST[idx];
          const rendered = applyVisualEffect(mini, eff.id, 65, effectAccentHex);
          nextThumbs[eff.id] = rendered.toDataURL('image/png');
        }
        setEffectThumbs({ ...nextThumbs });
        if (idx < VISUAL_EFFECT_LIST.length) {
          rafId = window.requestAnimationFrame(runBatch);
        }
      };
      rafId = window.requestAnimationFrame(runBatch);
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [tool, workingCanvas, effectAccentHex]);

  // Live preview computation for adjustment / cleanup / interactive tools
  useEffect(() => {
    if (!workingCanvas) return;

    if (tool === 'brighten') {
      if (!brightenPreview) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const res = applyBrighten(workingCanvas, brightenAmount);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'sat-contrast') {
      if (!satPreview) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const res = applySaturationContrast(workingCanvas, saturationPct, contrastVal, blackAndWhite);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'levels') {
      const res = applyLevels(workingCanvas, inBlack, inGamma, inWhite, outBlack, outWhite);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'defringe') {
      if (defringeTol <= 0) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const res = applyDefringe(workingCanvas, defringeTol);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'cleanup-edges') {
      if (!cleanupPreview) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const mask =
        interactive.selectionMode === 'entire'
          ? null
          : buildSelectionMask(workingCanvas, interactive.selectionMode, interactive.selectionRegion);
      const res = applyCleanupEdges(
        workingCanvas,
        cleanupColors,
        cleanupSmooth,
        cleanupSpecks,
        mask
      );
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'smooth-edge') {
      if (smoothStrength <= 0) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const mask =
        interactive.selectionMode === 'entire'
          ? null
          : buildSelectionMask(workingCanvas, interactive.selectionMode, interactive.selectionRegion);
      const res = applySmoothEdge(workingCanvas, smoothStrength, mask);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'effects') {
      if (!selectedEffect) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const res = applyVisualEffect(workingCanvas, selectedEffect, effectIntensity, effectAccentHex);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'bg-remove') {
      if (bgSubMode === 'by-color') {
        const res = removeBgByColor(
          workingCanvas,
          hexToRgb(bgTargetHex),
          bgTolerance,
          bgContiguous,
          lastPickedColor?.seed
        );
        onPatchInteractive({ previewCanvas: res, clickPickPurpose: 'bg-color' });
      } else if (bgSubMode === 'pick-area') {
        if (bgAreaSeed) {
          const res = removeBgByColor(
            workingCanvas,
            hexToRgb(bgTargetHex),
            bgTolerance,
            true,
            bgAreaSeed
          );
          onPatchInteractive({ previewCanvas: res, clickPickPurpose: 'bg-color' });
        } else {
          onPatchInteractive({ previewCanvas: null, clickPickPurpose: 'bg-color' });
        }
      } else if (bgSubMode === 'auto') {
        const res = autoRemoveBackground(workingCanvas, bgTolerance);
        onPatchInteractive({ previewCanvas: res, clickPickPurpose: 'none' });
      } else if (bgSubMode === 'outer') {
        const res = removeOuterPixels(workingCanvas, bgChokePx);
        onPatchInteractive({ previewCanvas: res, clickPickPurpose: 'none' });
      } else {
        onPatchInteractive({ previewCanvas: null, clickPickPurpose: 'none' });
      }
      return;
    }

    if (tool === 'add-halftone') {
      if (interactive.previewCanvas) {
        onPatchInteractive({ previewCanvas: null });
      }
      return;
    }

    if (tool === 'eraser') {
      if (interactive.eraserMode === 'halftones' && halftoneEnabled) {
        if (interactive.previewCanvas) {
          onPatchInteractive({ previewCanvas: null });
        }
        return;
      }
      if (
        interactive.eraserBrushType === 'pick-color' ||
        interactive.eraserBrushType === 'pick-area'
      ) {
        const isArea = interactive.eraserBrushType === 'pick-area';
        if (!interactive.eraserColorRgb || (isArea && !interactive.eraserColorSeed)) {
          if (interactive.previewCanvas) {
            onPatchInteractive({ previewCanvas: null });
          }
          return;
        }
        const res = applyEraserByColor(
          workingCanvas,
          interactive.eraserColorRgb,
          interactive.eraserColorTolerance,
          interactive.eraserMode,
          isArea ? interactive.eraserColorSeed ?? undefined : undefined
        );
        onPatchInteractive({ previewCanvas: res });
        return;
      }
      const res = applyEraserStrokes(
        workingCanvas,
        interactive.eraserStrokes,
        interactive.eraserMode
      );
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'recolor') {
      const clickSeed =
        recolorTab === 'click' && lastPickedColor ? lastPickedColor.seed : null;
      const res = applyRecolor(workingCanvas, {
        mode: recolorTab,
        colorHex: recolorColor,
        tolerance: recolorTolerance,
        clickSeed,
        strokes: interactive.recolorStrokes,
      });
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'add-mark') {
      if (interactive.marks.length === 0) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const res = applyMarksToCanvas(workingCanvas, interactive.marks);
      onPatchInteractive({ previewCanvas: res });
      return;
    }

    if (tool === 'move-element') {
      if (
        !interactive.selectionRegion ||
        (Math.abs(interactive.moveOffset.dx) < 0.0005 &&
          Math.abs(interactive.moveOffset.dy) < 0.0005)
      ) {
        onPatchInteractive({ previewCanvas: null });
        return;
      }
      const mask = buildSelectionMask(
        workingCanvas,
        interactive.selectionMode,
        interactive.selectionRegion
      );
      const res = applyMoveElement(
        workingCanvas,
        mask,
        interactive.moveOffset.dx,
        interactive.moveOffset.dy
      );
      onPatchInteractive({ previewCanvas: res });
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tool,
    workingCanvas,
    brightenAmount,
    brightenPreview,
    satPreview,
    saturationPct,
    contrastVal,
    blackAndWhite,
    inBlack,
    inGamma,
    inWhite,
    outBlack,
    outWhite,
    defringeTol,
    cleanupPreview,
    cleanupColors,
    cleanupSmooth,
    cleanupSpecks,
    smoothStrength,
    selectedEffect,
    effectIntensity,
    effectAccentHex,
    bgSubMode,
    bgTargetHex,
    bgAreaSeed,
    bgTolerance,
    bgContiguous,
    bgChokePx,
    interactive.eraserMode,
    interactive.eraserBrushType,
    interactive.eraserColorRgb,
    interactive.eraserColorTolerance,
    interactive.eraserColorSeed,
    halftoneEnabled,
    interactive.eraserStrokes,
    interactive.recolorStrokes,
    recolorTab,
    recolorColor,
    recolorTolerance,
    interactive.marks,
    interactive.selectionMode,
    interactive.selectionRegion,
    interactive.moveOffset,
    lastPickedColor,
  ]);

  // Stray Pixel Finder live island detection
  useEffect(() => {
    if (tool !== 'stray-pixels' || !workingCanvas) return;
    const { islands } = findStrayPixelIslands(
      workingCanvas,
      strayMaxPx,
      strayMinDist,
      strayLines
    );
    const allIds = new Set<number>(islands.map((i) => i.id));
    onPatchInteractive({
      strayIslands: islands,
      strayRemoveIds: allIds,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, workingCanvas, strayMaxPx, strayMinDist, strayLines]);

  // Sync Recolor tab with canvas interaction mode
  const handleSelectRecolorTab = (tab: 'anything' | 'pixels' | 'layer-behind' | 'click') => {
    setRecolorTab(tab);
    onPatchInteractive({
      recolorBrushMode: tab === 'click' ? 'anything' : tab,
      recolorBrushActive: tab !== 'click',
      clickPickPurpose: tab === 'click' ? 'recolor-click' : 'none',
    });
  };

  // --- LOCAL CLIENT-SIDE & BYOK RUNNERS ---
  const handleRunAiUpscale = async () => {
    if (!workingCanvas) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const targetDesignId = activeDesignId;
    setAiError(null);
    setAiBusyLabel('Preparing 4K upscale...');
    try {
      const bgHex =
        upscaleBg === 'white' ? '#FFFFFF' : upscaleBg === 'black' ? '#000000' : upscaleBgHex;
      const { upscaleCanvasClientSide } = await import('../dtf/upscaleEngine');
      const result = await upscaleCanvasClientSide(workingCanvas, {
        mode: upscaleMode,
        backgroundHex: bgHex,
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) {
            setAiBusyLabel(`${p.stage} ${p.pct}%`);
          }
        },
      });
      if (controller.signal.aborted) return;
      onCommitCanvas(
        result.canvas,
        `Upscaled (${upscaleMode}) to ${result.canvas.width}×${result.canvas.height} px`,
        { targetDesignId }
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setAiError({ message: err instanceof Error ? err.message : '4K Upscale failed' });
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiBusyLabel(null);
      }
    }
  };

  const handleRunAiEdit = async () => {
    if (!workingCanvas) return;
    if (!isByokConfigured) {
      onOpenAiSettings();
      return;
    }
    if (!aiEditPrompt.trim()) {
      setAiError({ message: 'Describe what you want to change first.' });
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const targetDesignId = activeDesignId;
    setAiError(null);
    setAiBusyLabel(`Applying AI Edit (${aiEditResolution})...`);
    try {
      const bgHex =
        aiEditBg === 'white' ? '#FFFFFF' : aiEditBg === 'black' ? '#000000' : aiEditBgHex;
      const prepared =
        aiEditBg === 'transparent'
          ? workingCanvas
          : flattenImageToColor(workingCanvas, bgHex);
      const imageDataUrl = canvasToPngDataUrl(prepared, 1536);

      let maskDataUrl: string | undefined;
      let activeMask: Uint8Array | null = null;
      if (interactive.selectionMode !== 'entire' && interactive.selectionRegion) {
        activeMask = buildSelectionMask(
          workingCanvas,
          interactive.selectionMode,
          interactive.selectionRegion
        );
        maskDataUrl = selectionMaskToBinaryPngDataUrl(
          activeMask,
          workingCanvas.width,
          workingCanvas.height,
          1536
        );
      }

      const res = await runByokAiEdit({
        config: byokConfig,
        imageDataUrl,
        maskDataUrl,
        referenceImages: aiEditRefs,
        prompt: aiEditPrompt.trim(),
        resolution: aiEditResolution,
        transparentBg: aiEditBg === 'transparent',
        signal: controller.signal,
      });

      const editedRaw = await loadExactCanvas(res.imageDataUrl);
      if (controller.signal.aborted) return;

      const finalCanvas = activeMask
        ? compositeMaskedAiEdit(
          prepared,
          editedRaw,
          activeMask,
          workingCanvas.width,
          workingCanvas.height
        )
        : editedRaw;

      onCommitCanvas(finalCanvas, `Applied AI Image Edit (${aiEditResolution})`, {
        targetDesignId,
        forceFullColor: true,
      });
      onPatchInteractive({ selectionRegion: null, previewCanvas: null });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ByokAiError) {
        setAiError({ message: err.message, shouldOpenSettings: err.shouldOpenSettings });
      } else {
        setAiError({ message: err instanceof Error ? err.message : 'AI Image Edit failed' });
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiBusyLabel(null);
      }
    }
  };

  const handleRunAiVector = async () => {
    if (!workingCanvas) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const targetDesignId = activeDesignId;
    setAiError(null);
    setAiBusyLabel('Preparing SVG trace...');
    try {
      const mask =
        interactive.selectionMode !== 'entire' && interactive.selectionRegion
          ? buildSelectionMask(
            workingCanvas,
            interactive.selectionMode,
            interactive.selectionRegion
          )
          : null;

      const { vectorizeCanvasClientSide } = await import('../dtf/vectorEngine');
      const res = await vectorizeCanvasClientSide(workingCanvas, {
        mode: vectorMode,
        mask,
        replaceBehind: vectorReplaceBehind,
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) {
            const label =
              p.phase === 'prepare'
                ? 'Preparing trace...'
                : p.phase === 'trace'
                  ? 'Tracing Bezier curves...'
                  : 'Rendering crisp preview...';
            setAiBusyLabel(`${label} ${p.pct}%`);
          }
        },
      });
      if (controller.signal.aborted) return;

      setLastVectorResult({
        svgCode: res.svgCode,
        isPartial: res.isPartialSelection,
        byteSize: res.svgByteSize,
      });

      onCommitCanvas(
        res.canvas,
        res.isPartialSelection
          ? 'Vectorized selected region into SVG'
          : 'Vectorized artwork (SVG ready to download)',
        {
          vectorSvg: res.isPartialSelection ? undefined : res.svgCode,
          targetDesignId,
        }
      );
      if (res.isPartialSelection) {
        onPatchInteractive({ selectionRegion: null, previewCanvas: null });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setAiError({ message: err instanceof Error ? err.message : 'Vectorization failed' });
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiBusyLabel(null);
      }
    }
  };

  const handleRunAiRemoveBg = async () => {
    if (!workingCanvas) return;
    if (!isByokConfigured) {
      onOpenAiSettings();
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const targetDesignId = activeDesignId;
    setAiError(null);
    setAiBusyLabel('Removing background via BYOK AI...');
    try {
      const imageDataUrl = canvasToPngDataUrl(workingCanvas, 1536);
      const res = await runByokAiRemoveBg({
        config: byokConfig,
        imageDataUrl,
        signal: controller.signal,
      });
      const cutout = await loadExactCanvas(res.imageDataUrl);
      if (controller.signal.aborted) return;
      const trimmedCutout = autoCropCanvas(cutout, 8);
      onCommitCanvas(trimmedCutout, 'AI Background Removed (transparent PNG)', { targetDesignId });
      setBgSubMode('menu');
      onPatchInteractive({ previewCanvas: null, clickPickPurpose: 'none' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ByokAiError) {
        setAiError({ message: err.message, shouldOpenSettings: err.shouldOpenSettings });
      } else {
        setAiError({
          message: err instanceof Error ? err.message : 'AI Background Remove failed',
        });
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiBusyLabel(null);
      }
    }
  };

  const handleAddRefFiles = async (files: FileList | null) => {
    if (!files) return;
    const remaining = Math.max(0, 4 - aiEditRefs.length);
    const chosen = Array.from(files).slice(0, remaining);
    for (const file of chosen) {
      try {
        const dataUrl = await downscaleFileToDataUrl(file, 1536);
        setAiEditRefs((prev) => (prev.length < 4 ? [...prev, dataUrl] : prev));
      } catch (err) {
        onNotify(err instanceof Error ? err.message : `Could not load "${file.name}".`);
      }
    }
  };

  const handleAddMark = (symbol: MarkSymbol) => {
    const newMark: DesignMark = {
      id: `mark-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      symbol,
      x: 0.82,
      y: 0.82,
      sizePct: markSizePct,
      color: markColor,
    };
    onPatchInteractive({
      marks: [...interactive.marks, newMark],
      selectedMarkId: newMark.id,
    });
  };

  const selectedMark = useMemo(
    () => interactive.marks.find((m) => m.id === interactive.selectedMarkId) ?? null,
    [interactive.marks, interactive.selectedMarkId]
  );

  const renderSelectionGrid = (opts?: { excludeEntire?: boolean; useSelectAllLabel?: boolean }) => {
    const list = opts?.excludeEntire
      ? SELECTION_OPTIONS.filter((o) => o.id !== 'entire')
      : SELECTION_OPTIONS;
    return (
      <div className="grid grid-cols-2 gap-1.5">
        {list.map((opt) => {
          const Icon = opt.icon;
          const active = interactive.selectionMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-tooltip={opt.tip}
              onClick={() =>
                onPatchInteractive({
                  selectionMode: opt.id,
                  selectionRegion:
                    opt.id === 'entire' || opt.id !== interactive.selectionMode
                      ? null
                      : interactive.selectionRegion,
                })
              }
              className={`px-2 py-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${active
                ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]'
                }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {opts?.useSelectAllLabel && opt.altAllLabel ? opt.altAllLabel : opt.label}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  const showUndoRedoInHeader =
    tool === 'bg-remove' ||
    tool === 'eraser' ||
    tool === 'recolor' ||
    tool === 'stray-pixels' ||
    tool === 'smooth-edge' ||
    tool === 'add-mark' ||
    tool === 'move-element';

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label={TOOL_TITLES[tool]}
      className="mt-1.5 mb-1 w-full shrink-0 bg-[var(--bg-app)] border border-[#3B82F6]/45 rounded-xl shadow-sm flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {tool !== 'extra-menu' &&
            [
              'sat-contrast',
              'recolor',
              'levels',
              'stray-pixels',
              'defringe',
              'cleanup-edges',
              'smooth-edge',
              'effects',
              'add-mark',
              'move-element',
            ].includes(tool) && (
              <button
                type="button"
                aria-label="Back to Extra Features"
                data-tooltip="Return to the Extra Features tool menu"
                onClick={() => onSwitchTool('extra-menu')}
                className="p-1 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
          <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {TOOL_TITLES[tool]}
          </h3>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {showUndoRedoInHeader && (
            <>
              <button
                type="button"
                disabled={!canUndo}
                aria-label="Undo"
                data-tooltip="Undo previous artwork change"
                onClick={onUndo}
                className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                aria-label="Redo"
                data-tooltip="Redo artwork change"
                onClick={onRedo}
                className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={`Close ${TOOL_TITLES[tool]}`}
            data-tooltip={`Close ${TOOL_TITLES[tool]} and discard uncommitted preview`}
            onClick={onClose}
            className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tool Body */}
      <div className="p-3 space-y-3 text-xs">
        {aiError && (
          <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-300 text-[11px] leading-snug space-y-2">
            <div>{aiError.message}</div>
            {aiError.shouldOpenSettings && (
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="px-2.5 py-1 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <KeyRound className="w-3 h-3" />
                <span>Open API Settings</span>
              </button>
            )}
          </div>
        )}

        {/* ==================== 1. 4K UPSCALE ==================== */}
        {tool === 'ai-upscale' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-500">
              <span className="font-medium">Runs locally · No API key</span>
              {workingCanvas && (() => {
                const est = estimateUpscaleDims(workingCanvas.width, workingCanvas.height, upscaleMode);
                return (
                  <span className="font-mono-tabular">
                    {workingCanvas.width}×{workingCanvas.height} → {est.targetWidth}×{est.targetHeight} ({est.scaleLabel})
                  </span>
                );
              })()}
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Upscale Type
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'photo', label: 'Photo', tip: 'Stepped MKS-2013 & CAS sharpening for photographic artwork up to 4K' },
                    { id: 'graphic', label: 'Graphic', tip: 'Vector-trace logos, typography, and illustrations to crisp 4K' },
                    { id: 'transparent', label: 'Transparent', tip: 'Upscale while preserving a 100% transparent PNG background' },
                    { id: 'wonder3', label: 'Wonder 3', tip: 'Clean JPEG compression noise and polish fine detail up to 4K' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-tooltip={opt.tip}
                    onClick={() => setUpscaleMode(opt.id)}
                    className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${upscaleMode === opt.id
                      ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {upscaleMode !== 'transparent' && (
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Background Color
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-tooltip="Flatten transparent pixels onto white before upscaling"
                    onClick={() => setUpscaleBg('white')}
                    className={`px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${upscaleBg === 'white'
                      ? 'bg-[var(--bg-selected)] border-[#38BDF8] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-xs bg-white border border-neutral-400" />
                    White
                  </button>
                  <button
                    type="button"
                    data-tooltip="Flatten transparent pixels onto black before upscaling"
                    onClick={() => setUpscaleBg('black')}
                    className={`px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${upscaleBg === 'black'
                      ? 'bg-[var(--bg-selected)] border-[#38BDF8] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-xs bg-black border border-neutral-500" />
                    Black
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-item)] cursor-pointer">
                    <input
                      type="color"
                      value={upscaleBgHex}
                      onChange={(e) => {
                        setUpscaleBgHex(e.target.value);
                        setUpscaleBg('custom');
                      }}
                      className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                    />
                  </label>
                </div>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                  Pick a background color so transparent areas flatten cleanly during 4K upscaling, or switch to Transparent mode to keep alpha.
                </p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(aiBusyLabel) || !workingCanvas}
                onClick={handleRunAiUpscale}
                data-tooltip="Run local 4K Upscale on the active artwork"
                className="flex-1 py-2.5 px-4 rounded-lg bg-gradient-to-r from-[#A855F7] to-[#7C3AED] hover:opacity-95 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {aiBusyLabel ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="truncate">{aiBusyLabel}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Upscale Now</span>
                  </>
                )}
              </button>
              {aiBusyLabel && (
                <button
                  type="button"
                  onClick={() => aiAbortRef.current?.abort()}
                  className="py-2.5 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {/* ==================== 2. AI IMAGE EDIT ==================== */}
        {tool === 'ai-edit' && (
          <div className="space-y-3">
            {!isByokConfigured ? (
              <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 space-y-2">
                <div className="flex items-start gap-2 text-[11px] text-amber-300 leading-snug">
                  <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      Bring Your Own Key (BYOK)
                    </div>
                    <div className="text-[var(--text-muted)] mt-0.5">
                      Add your personal Google Gemini or OpenRouter API key in Settings to run prompt-based AI image edits directly from your browser.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="w-full py-2 px-3 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Add API Key in Settings</span>
                </button>
              </div>
            ) : (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-emerald-500 font-medium truncate">
                  BYOK · {byokConfig.provider === 'gemini' ? 'Gemini' : 'OpenRouter'} · {getActiveByokModel(byokConfig)}
                </span>
                <button
                  type="button"
                  onClick={onOpenAiSettings}
                  className="text-[#3B82F6] hover:underline shrink-0 cursor-pointer"
                >
                  Settings
                </button>
              </div>
            )}

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                What to Edit
              </div>
              {renderSelectionGrid()}
              {interactive.selectionMode !== 'entire' && (
                <p className="text-[10.5px] text-sky-600 dark:text-sky-400">
                  Draw or click directly on the Studio artwork to define the masked edit region.
                </p>
              )}
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
              <label
                htmlFor="ai-edit-prompt"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Prompt
              </label>
              <textarea
                id="ai-edit-prompt"
                rows={3}
                maxLength={2000}
                value={aiEditPrompt}
                onChange={(e) => setAiEditPrompt(e.target.value)}
                placeholder="Describe the edit (e.g. change blue accents to gold foil, fix text lettering, add vintage distress)..."
                className="w-full rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] focus:border-[#3B82F6] p-2.5 text-xs text-[var(--text-primary)] outline-none resize-none"
              />
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Reference Images (up to 4)
                </span>
                <span className="text-[10px] font-mono-tabular text-[var(--text-faint)]">
                  {aiEditRefs.length}/4
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {aiEditRefs.map((refUrl, idx) => (
                  <div
                    key={idx}
                    className="relative w-12 h-12 rounded-md border border-[var(--border-strong)] overflow-hidden bg-black/30"
                  >
                    <img src={refUrl} alt={`Reference ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      aria-label={`Remove reference image ${idx + 1}`}
                      data-tooltip="Remove this reference image"
                      onClick={() => setAiEditRefs((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/80 text-white inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
                {aiEditRefs.length < 4 && (
                  <button
                    type="button"
                    onClick={() => refInputRef.current?.click()}
                    data-tooltip="Upload up to 4 reference images to guide the AI edit"
                    className="px-3 py-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#3B82F6] text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Add image</span>
                  </button>
                )}
              </div>
              <input
                ref={refInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={(e) => {
                  handleAddRefFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Resolution
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['1K', '2K', '4K'] as const).map((res) => (
                    <button
                      key={res}
                      type="button"
                      data-tooltip={`Generate AI edited artwork at ${res} resolution`}
                      onClick={() => setAiEditResolution(res)}
                      className={`py-1.5 rounded-md border text-xs font-semibold cursor-pointer ${aiEditResolution === res
                        ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                        : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Background Color
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'transparent', label: 'Transparent' },
                      { id: 'white', label: 'White' },
                      { id: 'black', label: 'Black' },
                    ] as const
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      data-tooltip={`Output AI edit on a ${bg.label.toLowerCase()} background`}
                      onClick={() => setAiEditBg(bg.id)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${aiEditBg === bg.id
                        ? 'bg-[var(--bg-selected)] border-[#38BDF8] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                    >
                      {bg.label}
                    </button>
                  ))}
                  <input
                    type="color"
                    value={aiEditBgHex}
                    onChange={(e) => {
                      setAiEditBgHex(e.target.value);
                      setAiEditBg('custom');
                    }}
                    aria-label="Custom AI edit background color"
                    className="w-7 h-7 rounded cursor-pointer border border-[var(--border-subtle)] bg-transparent"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(aiBusyLabel) || !workingCanvas}
                onClick={handleRunAiEdit}
                data-tooltip={
                  isByokConfigured
                    ? 'Submit prompt and selection using your API key'
                    : 'Open Settings to enter your Gemini or OpenRouter API key'
                }
                className="flex-1 py-2.5 px-4 rounded-lg bg-gradient-to-r from-[#A855F7] to-[#7C3AED] hover:opacity-95 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {aiBusyLabel ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="truncate">{aiBusyLabel}</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>{isByokConfigured ? 'Apply Edit' : 'Configure API Key'}</span>
                  </>
                )}
              </button>
              {aiBusyLabel && (
                <button
                  type="button"
                  onClick={() => aiAbortRef.current?.abort()}
                  className="py-2.5 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {/* ==================== 3. VECTORIZE SVG ==================== */}
        {tool === 'ai-vector' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-500">
              <span className="font-medium">Runs locally · No API key</span>
              <span className="font-mono-tabular">WASM Bezier SVG</span>
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                What to Vectorize
              </div>
              {renderSelectionGrid({ useSelectAllLabel: true })}
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Vectorizer
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-tooltip="Fast clean SVG vectorization preserving smooth gradients"
                  onClick={() => setVectorMode('basic')}
                  className={`py-2 px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${vectorMode === 'basic'
                    ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                    : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                >
                  Basic (gradients)
                </button>
                <button
                  type="button"
                  data-tooltip="High-precision spot-color Bezier SVG vectorization"
                  onClick={() => setVectorMode('premium')}
                  className={`py-2 px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${vectorMode === 'premium'
                    ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                    : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                >
                  Premium
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={vectorReplaceBehind}
                  onChange={(e) => setVectorReplaceBehind(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
                />
                <span>Replace behind</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(aiBusyLabel) || !workingCanvas}
                onClick={handleRunAiVector}
                data-tooltip="Convert the selected artwork locally into crisp layered SVG paths"
                className="flex-1 py-2.5 px-4 rounded-lg bg-gradient-to-r from-[#A855F7] to-[#7C3AED] hover:opacity-95 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {aiBusyLabel ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="truncate">{aiBusyLabel}</span>
                  </>
                ) : (
                  <>
                    <PenTool className="w-4 h-4" />
                    <span>Vectorize selection</span>
                  </>
                )}
              </button>
              {aiBusyLabel && (
                <button
                  type="button"
                  onClick={() => aiAbortRef.current?.abort()}
                  className="py-2.5 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              )}
            </div>

            {lastVectorResult && (
              <button
                type="button"
                data-tooltip="Download the newly generated layered SVG vector file"
                onClick={() => {
                  const blob = new Blob([lastVectorResult.svgCode], {
                    type: 'image/svg+xml;charset=utf-8',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = lastVectorResult.isPartial
                    ? 'vectorized_selection.svg'
                    : 'vectorized_artwork.svg';
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
                className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {lastVectorResult.isPartial
                    ? 'Download Selection .SVG'
                    : 'Download Layered .SVG'}
                </span>
                <span className="text-[10px] font-mono-tabular opacity-85">
                  ({Math.max(1, Math.round(lastVectorResult.byteSize / 1024))} KB)
                </span>
              </button>
            )}
          </div>
        )}

        {/* ==================== 4. BACKGROUND REMOVE ==================== */}
        {tool === 'bg-remove' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Remove Mode
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">Choose a remove mode.</p>

              <button
                type="button"
                data-tooltip="Pick or click any background color on the artwork to remove it"
                onClick={() => {
                  setBgAreaSeed(null);
                  setBgSubMode(bgSubMode === 'by-color' ? 'menu' : 'by-color');
                }}
                className={`w-full py-2.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${bgSubMode === 'by-color'
                  ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                  : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#3B82F6]/60'
                  }`}
              >
                <Pipette className="w-3.5 h-3.5" />
                <span>Remove By Color</span>
              </button>

              <button
                type="button"
                data-tooltip="Click inside an enclosed same-color region on the artwork to remove only that connected area"
                onClick={() => {
                  setBgAreaSeed(null);
                  setBgSubMode(bgSubMode === 'pick-area' ? 'menu' : 'pick-area');
                }}
                className={`w-full py-2.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${bgSubMode === 'pick-area'
                  ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                  : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#3B82F6]/60'
                  }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Pick Area</span>
              </button>

              <button
                type="button"
                data-tooltip="Automatically flood-fill and remove the outer background from image edges"
                onClick={() => setBgSubMode(bgSubMode === 'auto' ? 'menu' : 'auto')}
                className={`w-full py-2.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${bgSubMode === 'auto'
                  ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                  : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#3B82F6]/60'
                  }`}
              >
                <ImageMinus className="w-3.5 h-3.5" />
                <span>Auto Background Remove</span>
              </button>

              <button
                type="button"
                data-tooltip="Choke outer alpha edges by 1–6 pixels to eliminate halo fringes"
                onClick={() => setBgSubMode(bgSubMode === 'outer' ? 'menu' : 'outer')}
                className={`w-full py-2.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${bgSubMode === 'outer'
                  ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                  : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#3B82F6]/60'
                  }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Remove Outer Pixels</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(aiBusyLabel) || !workingCanvas}
                  data-tooltip={
                    isByokConfigured
                      ? 'Use your BYOK API key to isolate the subject on a transparent PNG'
                      : 'Requires your Gemini or OpenRouter API key in Settings (or use the free local removal modes above)'
                  }
                  onClick={handleRunAiRemoveBg}
                  className="flex-1 py-2.5 px-3 rounded-lg bg-gradient-to-r from-[#A855F7] to-[#7C3AED] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {aiBusyLabel ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span className="truncate">{aiBusyLabel}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>AI Background Remove</span>
                      <span className="px-1.5 py-0.5 rounded bg-black/25 text-[9px] font-semibold uppercase">
                        {isByokConfigured ? 'BYOK' : 'Requires API Key'}
                      </span>
                    </>
                  )}
                </button>
                {aiBusyLabel && (
                  <button
                    type="button"
                    onClick={() => aiAbortRef.current?.abort()}
                    className="py-2.5 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {bgSubMode === 'by-color' && (
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Target Color (click canvas to sample)
                  </span>
                  <input
                    type="color"
                    value={bgTargetHex}
                    onChange={(e) => setBgTargetHex(e.target.value)}
                    aria-label="Color to remove"
                    className="w-7 h-7 rounded cursor-pointer border border-[var(--border-strong)] bg-transparent"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>TOLERANCE</span>
                    <span className="font-mono-tabular">{bgTolerance}</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Color tolerance"
                    min={4}
                    max={95}
                    value={bgTolerance}
                    onChange={(e) => setBgTolerance(Number(e.target.value))}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bgContiguous}
                    onChange={(e) => setBgContiguous(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#2563EB]"
                  />
                  <span>Contiguous region only (from clicked point)</span>
                </label>
              </div>
            )}

            {bgSubMode === 'pick-area' && (
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-7 h-7 rounded-md border border-[var(--border-strong)] shrink-0"
                    style={{ backgroundColor: bgAreaSeed ? bgTargetHex : '#1F2937' }}
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                      {bgAreaSeed
                        ? `${bgTargetHex.toUpperCase()} · Enclosed area selected`
                        : 'Click an enclosed area on artwork'}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      Removes only matching contiguous pixels inside that boundary
                    </div>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>TOLERANCE</span>
                    <span className="font-mono-tabular">{bgTolerance}</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Pick area tolerance"
                    min={4}
                    max={95}
                    value={bgTolerance}
                    onChange={(e) => setBgTolerance(Number(e.target.value))}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
              </div>
            )}

            {bgSubMode === 'auto' && (
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                  <span>EDGE TOLERANCE</span>
                  <span className="font-mono-tabular">{bgTolerance}</span>
                </div>
                <input
                  type="range"
                  aria-label="Edge tolerance"
                  min={5}
                  max={90}
                  value={bgTolerance}
                  onChange={(e) => setBgTolerance(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>
            )}

            {bgSubMode === 'outer' && (
              <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                  <span>OUTER CHOKE PIXELS</span>
                  <span className="font-mono-tabular">{bgChokePx} px</span>
                </div>
                <input
                  type="range"
                  aria-label="Outer choke pixels"
                  min={1}
                  max={6}
                  value={bgChokePx}
                  onChange={(e) => setBgChokePx(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>
            )}

            {bgSubMode !== 'menu' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-tooltip="Cancel background removal preview"
                  onClick={() => {
                    setBgSubMode('menu');
                    setBgAreaSeed(null);
                    onPatchInteractive({ previewCanvas: null, clickPickPurpose: 'none' });
                  }}
                  className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!interactive.previewCanvas}
                  data-tooltip="Commit transparent background cutout to artwork"
                  onClick={() => {
                    if (interactive.previewCanvas) {
                      const trimmed = autoCropCanvas(interactive.previewCanvas, 8);
                      onCommitCanvas(
                        trimmed,
                        bgSubMode === 'pick-area'
                          ? 'Removed picked background area'
                          : 'Applied Background Remove'
                      );
                      setBgSubMode('menu');
                      setBgAreaSeed(null);
                      onPatchInteractive({ previewCanvas: null, clickPickPurpose: 'none' });
                    }
                  }}
                  className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== 5. ERASER ==================== */}
        {tool === 'eraser' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Mode
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'design', label: 'Delete Design', tip: 'Erase artwork pixels directly to transparency' },
                    {
                      id: 'halftones',
                      label: 'Delete Halftones',
                      tip: 'Remove halftone dots in the brushed region or picked color and revert back to solid color',
                    },
                    { id: 'border', label: 'Delete Border / Distress', tip: 'Distress and chip away along outer artwork edges' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-tooltip={m.tip}
                    onClick={() =>
                      onPatchInteractive({
                        eraserMode: m.id,
                        eraserStrokes: [],
                        previewCanvas: null,
                      })
                    }
                    className={`py-2 px-1.5 rounded-lg border text-[11px] font-medium leading-tight cursor-pointer ${interactive.eraserMode === m.id
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] pt-1">
                Eraser Type
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'circle', label: 'Circle Eraser', tip: 'Hard round circular eraser tip' },
                    { id: 'square', label: 'Square Eraser', tip: 'Hard square block eraser tip' },
                    { id: 'soft', label: 'Soft Brush', tip: 'Feathered soft-edge eraser brush' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    data-tooltip={t.tip}
                    onClick={() =>
                      onPatchInteractive({
                        eraserBrushType: t.id,
                        eraserActive: true,
                        clickPickPurpose: 'none',
                        eraserColorRgb: null,
                        eraserColorSeed: null,
                        previewCanvas: null,
                      })
                    }
                    className={`py-2 px-1.5 rounded-lg border text-[11px] font-medium leading-tight inline-flex items-center justify-center gap-1 cursor-pointer ${interactive.eraserBrushType === t.id
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    {
                      id: 'pick-color',
                      label: 'Pick Color',
                      tip: 'Click any color on the artwork to select all matching pixels across the entire design for the active Eraser Mode',
                    },
                    {
                      id: 'pick-area',
                      label: 'Pick Area',
                      tip: 'Click any enclosed same-color region on the artwork to apply the active Eraser Mode only inside that area',
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    data-tooltip={t.tip}
                    onClick={() =>
                      onPatchInteractive({
                        eraserBrushType: t.id,
                        eraserActive: false,
                        clickPickPurpose: 'eraser-color',
                        eraserStrokes: [],
                        eraserColorRgb: null,
                        eraserColorSeed: null,
                        previewCanvas: null,
                      })
                    }
                    className={`py-2 px-1.5 rounded-lg border text-[11px] font-medium leading-tight inline-flex items-center justify-center gap-1 cursor-pointer ${interactive.eraserBrushType === t.id
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    {t.id === 'pick-color' ? (
                      <Pipette className="w-3 h-3 shrink-0" />
                    ) : (
                      <Wand2 className="w-3 h-3 shrink-0" />
                    )}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              {interactive.eraserBrushType === 'pick-color' ||
              interactive.eraserBrushType === 'pick-area' ? (
                <div className="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {interactive.eraserBrushType === 'pick-color' ? (
                        <>
                          <button
                            type="button"
                            aria-label="Choose target eraser color"
                            data-tooltip="Open custom color picker, or click directly on the Studio artwork"
                            onClick={() => eraserColorPickerRef.current?.click()}
                            className="w-7 h-7 rounded-md border border-[var(--border-strong)] shrink-0 cursor-pointer"
                            style={{
                              backgroundColor: interactive.eraserColorRgb
                                ? interactive.eraserColorHex
                                : '#1F2937',
                            }}
                          />
                          <input
                            ref={eraserColorPickerRef}
                            type="color"
                            value={interactive.eraserColorHex}
                            onChange={(e) => {
                              const hex = e.target.value;
                              onPatchInteractive({
                                eraserColorHex: hex,
                                eraserColorRgb: hexToRgb(hex),
                              });
                            }}
                            className="sr-only"
                            aria-label="Target color for eraser"
                          />
                        </>
                      ) : (
                        <span
                          className="w-7 h-7 rounded-md border border-[var(--border-strong)] shrink-0"
                          style={{
                            backgroundColor:
                              interactive.eraserColorRgb && interactive.eraserColorSeed
                                ? interactive.eraserColorHex
                                : '#1F2937',
                          }}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                          {interactive.eraserBrushType === 'pick-area'
                            ? interactive.eraserColorRgb && interactive.eraserColorSeed
                              ? `${interactive.eraserColorHex.toUpperCase()} · Area selected`
                              : 'Click enclosed area to pick'
                            : interactive.eraserColorRgb
                              ? interactive.eraserColorHex.toUpperCase()
                              : 'Click artwork to pick'}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {interactive.eraserBrushType === 'pick-area'
                            ? 'Selects matching color only within clicked boundary'
                            : 'Selects matching color across entire artwork'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {interactive.eraserBrushType === 'pick-color' && eraserPalette.length > 0 && (
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)] mb-1">
                        Detected colors
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {eraserPalette.map((hex) => {
                          const active =
                            Boolean(interactive.eraserColorRgb) &&
                            interactive.eraserColorHex.toLowerCase() === hex.toLowerCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Select eraser color ${hex}`}
                              data-tooltip={`Target ${hex} across entire artwork`}
                              onClick={() =>
                                onPatchInteractive({
                                  eraserColorHex: hex,
                                  eraserColorRgb: hexToRgb(hex),
                                })
                              }
                              className={`w-6 h-6 rounded border cursor-pointer ${active
                                ? 'ring-2 ring-[#38BDF8] border-white'
                                : 'border-[var(--border-strong)]'
                                }`}
                              style={{ backgroundColor: hex }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                      <span>COLOR TOLERANCE</span>
                      <span className="font-mono-tabular">{interactive.eraserColorTolerance}</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Eraser color tolerance"
                      min={5}
                      max={110}
                      value={interactive.eraserColorTolerance}
                      onChange={(e) =>
                        onPatchInteractive({ eraserColorTolerance: Number(e.target.value) })
                      }
                      className="w-full accent-[#0EA5E9]"
                    />
                  </div>
                </div>
              ) : (
                <div className="pt-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>SIZE: {interactive.eraserSizePx} PX</span>
                    <span>{interactive.eraserStrokes.length} strokes</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Eraser size"
                    min={4}
                    max={120}
                    value={interactive.eraserSizePx}
                    onChange={(e) => onPatchInteractive({ eraserSizePx: Number(e.target.value) })}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
              )}

              <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                {interactive.eraserBrushType === 'pick-area'
                  ? interactive.eraserMode === 'halftones'
                    ? 'Click any enclosed area on the artwork to select matching contiguous pixels inside that boundary, strip halftone dots, and restore solid ink.'
                    : interactive.eraserMode === 'border'
                      ? 'Click any enclosed area on the artwork to distress and chip away exposed edges within that matching region.'
                      : 'Click any enclosed area on the artwork to erase only matching contiguous pixels inside that boundary. Press Commit when finished.'
                  : interactive.eraserBrushType === 'pick-color'
                    ? interactive.eraserMode === 'halftones'
                      ? 'Click any color on the artwork to select every matching pixel in the design, strip its halftone dots, and restore solid ink.'
                      : interactive.eraserMode === 'border'
                        ? 'Click any color on the artwork to distress and chip away exposed edges of that color across the design.'
                        : 'Click any color on the artwork to erase every matching pixel across the entire design. Press Commit when finished.'
                    : interactive.eraserMode === 'halftones'
                      ? 'Brush over any halftoned area to strip its halftone dots and restore solid ink color without deleting the artwork.'
                      : 'Click and drag directly on the artwork in Studio to erase. Press Commit when finished.'}
              </p>

              {interactive.eraserMode === 'halftones' && committedNoHalftoneCount > 0 && (
                <button
                  type="button"
                  data-tooltip="Clear committed solid-color overrides and restore automatic halftones everywhere"
                  onClick={onClearNoHalftoneStrokes}
                  className="w-full py-1.5 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#38BDF8] text-[var(--text-secondary)] text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore All Halftones</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={
                  interactive.eraserBrushType === 'pick-area'
                    ? !interactive.eraserColorRgb || !interactive.eraserColorSeed
                    : interactive.eraserBrushType === 'pick-color'
                      ? !interactive.eraserColorRgb
                      : interactive.eraserStrokes.length === 0
                }
                data-tooltip={
                  interactive.eraserBrushType === 'pick-area'
                    ? 'Clear the picked target area'
                    : interactive.eraserBrushType === 'pick-color'
                      ? 'Clear the picked target color'
                      : 'Clear all uncommitted eraser strokes'
                }
                onClick={() =>
                  interactive.eraserBrushType === 'pick-color' ||
                  interactive.eraserBrushType === 'pick-area'
                    ? onPatchInteractive({
                      eraserColorRgb: null,
                      eraserColorSeed: null,
                      previewCanvas: null,
                    })
                    : onPatchInteractive({ eraserStrokes: [] })
                }
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer disabled:opacity-45"
              >
                {interactive.eraserBrushType === 'pick-area'
                  ? 'Clear Area'
                  : interactive.eraserBrushType === 'pick-color'
                    ? 'Clear Color'
                    : 'Clear Strokes'}
              </button>
              <button
                type="button"
                disabled={
                  interactive.eraserBrushType === 'pick-area'
                    ? !interactive.eraserColorRgb ||
                    !interactive.eraserColorSeed ||
                    (!(interactive.eraserMode === 'halftones' && halftoneEnabled) &&
                      !interactive.previewCanvas)
                    : interactive.eraserBrushType === 'pick-color'
                      ? !interactive.eraserColorRgb ||
                      (!(interactive.eraserMode === 'halftones' && halftoneEnabled) &&
                        !interactive.previewCanvas)
                      : interactive.eraserStrokes.length === 0 ||
                      (!(interactive.eraserMode === 'halftones' && halftoneEnabled) &&
                        !interactive.previewCanvas)
                }
                data-tooltip={
                  interactive.eraserMode === 'halftones'
                    ? 'Commit solid-color restoration to the selected halftone areas'
                    : 'Commit erased changes permanently to the artwork'
                }
                onClick={() => {
                  if (
                    interactive.eraserBrushType === 'pick-color' ||
                    interactive.eraserBrushType === 'pick-area'
                  ) {
                    const isArea = interactive.eraserBrushType === 'pick-area';
                    if (
                      interactive.eraserMode === 'halftones' &&
                      halftoneEnabled &&
                      interactive.eraserColorRgb &&
                      (!isArea || interactive.eraserColorSeed)
                    ) {
                      onCommitNoHalftoneColor({
                        rgb: interactive.eraserColorRgb,
                        hex: interactive.eraserColorHex,
                        tolerance: interactive.eraserColorTolerance,
                        seed: isArea ? interactive.eraserColorSeed ?? undefined : undefined,
                      });
                      onPatchInteractive({
                        eraserColorRgb: null,
                        eraserColorSeed: null,
                        previewCanvas: null,
                      });
                      return;
                    }
                    if (interactive.previewCanvas) {
                      onCommitCanvas(
                        interactive.previewCanvas,
                        interactive.eraserMode === 'halftones'
                          ? isArea
                            ? 'Restored solid color in picked halftone area'
                            : 'Restored solid color for picked halftone color'
                          : isArea
                            ? 'Committed Pick Area Eraser edits'
                            : 'Committed Pick Color Eraser edits'
                      );
                      onPatchInteractive({
                        eraserColorRgb: null,
                        eraserColorSeed: null,
                        previewCanvas: null,
                      });
                    }
                    return;
                  }
                  if (interactive.eraserMode === 'halftones' && halftoneEnabled) {
                    onCommitNoHalftoneStrokes(interactive.eraserStrokes);
                    onPatchInteractive({ eraserStrokes: [], previewCanvas: null });
                    return;
                  }
                  if (interactive.previewCanvas) {
                    onCommitCanvas(
                      interactive.previewCanvas,
                      interactive.eraserMode === 'halftones'
                        ? 'Restored solid color in brushed halftone areas'
                        : 'Committed Eraser edits'
                    );
                    onPatchInteractive({ eraserStrokes: [], previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Commit
              </button>
            </div>
          </div>
        )}

        {/* ==================== 5B. ADD HALFTONE ==================== */}
        {tool === 'add-halftone' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-3">
              {/* Selection Method: Pick Color vs Pick Area vs Brush Area */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Method
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    data-tooltip="Pick any color on the artwork to convert all matching pixels into halftone dots"
                    onClick={() =>
                      onPatchInteractive({
                        addHalftoneMode: 'color',
                        clickPickPurpose: 'halftone-color',
                        addHalftoneBrushActive: false,
                        addHalftoneSeed: null,
                      })
                    }
                    className={`py-2 px-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${interactive.addHalftoneMode === 'color'
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <Pipette className="w-3 h-3 shrink-0" />
                    <span>Pick Color</span>
                  </button>
                  <button
                    type="button"
                    data-tooltip="Click inside an enclosed same-color region on the artwork to halftone only that connected area"
                    onClick={() =>
                      onPatchInteractive({
                        addHalftoneMode: 'area',
                        clickPickPurpose: 'halftone-color',
                        addHalftoneBrushActive: false,
                        addHalftoneColorRgb: null,
                        addHalftoneSeed: null,
                      })
                    }
                    className={`py-2 px-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${interactive.addHalftoneMode === 'area'
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <Wand2 className="w-3 h-3 shrink-0" />
                    <span>Pick Area</span>
                  </button>
                  <button
                    type="button"
                    data-tooltip="Brush directly over areas on the canvas to apply halftone dots"
                    onClick={() =>
                      onPatchInteractive({
                        addHalftoneMode: 'brush',
                        clickPickPurpose: 'none',
                        addHalftoneBrushActive: true,
                        addHalftoneSeed: null,
                      })
                    }
                    className={`py-2 px-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${interactive.addHalftoneMode === 'brush'
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <Paintbrush className="w-3 h-3 shrink-0" />
                    <span>Brush Area</span>
                  </button>
                </div>
              </div>

              {/* Coverage: Entire Area vs Faded Edges */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Halftone Coverage
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      {
                        id: 'entire',
                        label: 'Entire Area',
                        tip: 'Apply uniform halftone dots across the whole selected color or brushed area',
                      },
                      {
                        id: 'faded-edges',
                        label: 'Faded Edges',
                        tip: 'Keep center solid and fade edges out into progressive halftone dots',
                      },
                    ] as const
                  ).map((cov) => (
                    <button
                      key={cov.id}
                      type="button"
                      data-tooltip={cov.tip}
                      onClick={() => onPatchInteractive({ addHalftoneCoverage: cov.id })}
                      className={`py-2 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${interactive.addHalftoneCoverage === cov.id
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                    >
                      {cov.label}
                    </button>
                  ))}
                </div>
              </div>

              {interactive.addHalftoneCoverage === 'faded-edges' && (
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>EDGE FADE DEPTH</span>
                    <span className="font-mono-tabular">{interactive.addHalftoneEdgeWidthPct}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Halftone edge fade depth"
                    min={1}
                    max={40}
                    value={interactive.addHalftoneEdgeWidthPct}
                    onChange={(e) =>
                      onPatchInteractive({ addHalftoneEdgeWidthPct: Number(e.target.value) })
                    }
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
              )}

              {/* Mode-specific controls */}
              {interactive.addHalftoneMode === 'color' || interactive.addHalftoneMode === 'area' ? (
                <div className="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {interactive.addHalftoneMode === 'color' ? (
                        <>
                          <button
                            type="button"
                            aria-label="Choose target halftone color"
                            data-tooltip="Open custom color picker, or click directly on the Studio artwork"
                            onClick={() => halftoneColorPickerRef.current?.click()}
                            className="w-7 h-7 rounded-md border border-[var(--border-strong)] shrink-0 cursor-pointer"
                            style={{
                              backgroundColor: interactive.addHalftoneColorRgb
                                ? interactive.addHalftoneColorHex
                                : '#1F2937',
                            }}
                          />
                          <input
                            ref={halftoneColorPickerRef}
                            type="color"
                            value={interactive.addHalftoneColorHex}
                            onChange={(e) => {
                              const hex = e.target.value;
                              onPatchInteractive({
                                addHalftoneColorHex: hex,
                                addHalftoneColorRgb: hexToRgb(hex),
                              });
                            }}
                            className="sr-only"
                            aria-label="Target color for halftone"
                          />
                        </>
                      ) : (
                        <span
                          className="w-7 h-7 rounded-md border border-[var(--border-strong)] shrink-0"
                          style={{
                            backgroundColor:
                              interactive.addHalftoneColorRgb && interactive.addHalftoneSeed
                                ? interactive.addHalftoneColorHex
                                : '#1F2937',
                          }}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                          {interactive.addHalftoneMode === 'area'
                            ? interactive.addHalftoneColorRgb && interactive.addHalftoneSeed
                              ? `${interactive.addHalftoneColorHex.toUpperCase()} · Area selected`
                              : 'Click an enclosed area on artwork'
                            : interactive.addHalftoneColorRgb
                              ? interactive.addHalftoneColorHex.toUpperCase()
                              : 'Click artwork to pick'}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {interactive.addHalftoneMode === 'area'
                            ? 'Halftones only matching contiguous pixels inside boundary'
                            : 'Eyedropper active on Studio'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {interactive.addHalftoneMode === 'color' && halftonePalette.length > 0 && (
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)] mb-1">
                        Detected colors
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {halftonePalette.map((hex) => {
                          const active =
                            Boolean(interactive.addHalftoneColorRgb) &&
                            interactive.addHalftoneColorHex.toLowerCase() === hex.toLowerCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Select color ${hex}`}
                              data-tooltip={`Target ${hex} for halftone`}
                              onClick={() =>
                                onPatchInteractive({
                                  addHalftoneColorHex: hex,
                                  addHalftoneColorRgb: hexToRgb(hex),
                                })
                              }
                              className={`w-6 h-6 rounded border cursor-pointer ${active
                                ? 'ring-2 ring-[#38BDF8] border-white'
                                : 'border-[var(--border-strong)]'
                                }`}
                              style={{ backgroundColor: hex }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                      <span>COLOR TOLERANCE</span>
                      <span className="font-mono-tabular">{interactive.addHalftoneTolerance}</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Halftone color match tolerance"
                      min={5}
                      max={110}
                      value={interactive.addHalftoneTolerance}
                      onChange={(e) =>
                        onPatchInteractive({ addHalftoneTolerance: Number(e.target.value) })
                      }
                      className="w-full accent-[#0EA5E9]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Brush Type
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'circle', label: 'Circle' },
                        { id: 'square', label: 'Square' },
                        { id: 'soft', label: 'Soft Brush' },
                      ] as const
                    ).map((bt) => (
                      <button
                        key={bt.id}
                        type="button"
                        onClick={() => onPatchInteractive({ addHalftoneBrushType: bt.id })}
                        className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${interactive.addHalftoneBrushType === bt.id
                          ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                          : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                      >
                        {bt.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                      <span>BRUSH SIZE: {interactive.addHalftoneBrushSizePx} PX</span>
                      <span>{interactive.addHalftoneStrokes.length} strokes</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Halftone brush size"
                      min={6}
                      max={140}
                      value={interactive.addHalftoneBrushSizePx}
                      onChange={(e) =>
                        onPatchInteractive({ addHalftoneBrushSizePx: Number(e.target.value) })
                      }
                      className="w-full accent-[#0EA5E9]"
                    />
                  </div>

                  {interactive.addHalftoneStrokes.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onPatchInteractive({
                          addHalftoneStrokes: interactive.addHalftoneStrokes.slice(0, -1),
                        })
                      }
                      className="w-full py-1.5 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>Undo Last Stroke</span>
                    </button>
                  )}
                </div>
              )}

              <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                Controlled live by the Right Sidebar <span className="text-[var(--text-primary)] font-medium">Halftone &amp; Ink</span> sliders (LPI, Ventilation, Threshold, Angle &amp; Dot Geometry).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={
                  interactive.addHalftoneMode === 'area'
                    ? !interactive.addHalftoneColorRgb || !interactive.addHalftoneSeed
                    : interactive.addHalftoneMode === 'color'
                      ? !interactive.addHalftoneColorRgb
                      : interactive.addHalftoneStrokes.length === 0
                }
                data-tooltip="Clear current uncommitted halftone selection"
                onClick={() =>
                  onPatchInteractive({
                    addHalftoneColorRgb: null,
                    addHalftoneSeed: null,
                    addHalftoneStrokes: [],
                  })
                }
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  interactive.addHalftoneMode === 'area'
                    ? !interactive.addHalftoneColorRgb || !interactive.addHalftoneSeed
                    : interactive.addHalftoneMode === 'color'
                      ? !interactive.addHalftoneColorRgb
                      : interactive.addHalftoneStrokes.length === 0
                }
                data-tooltip="Apply this halftone selection to the artwork"
                onClick={() => {
                  if (
                    interactive.addHalftoneMode === 'color' ||
                    interactive.addHalftoneMode === 'area'
                  ) {
                    const isArea = interactive.addHalftoneMode === 'area';
                    if (!interactive.addHalftoneColorRgb || (isArea && !interactive.addHalftoneSeed)) {
                      return;
                    }
                    onCommitManualHalftoneRule({
                      id: `mh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      kind: 'color',
                      rgb: interactive.addHalftoneColorRgb,
                      hex: interactive.addHalftoneColorHex,
                      tolerance: interactive.addHalftoneTolerance,
                      coverage: interactive.addHalftoneCoverage,
                      edgeWidthPct: interactive.addHalftoneEdgeWidthPct,
                      seed: isArea ? interactive.addHalftoneSeed ?? undefined : undefined,
                    });
                    onPatchInteractive({ addHalftoneColorRgb: null, addHalftoneSeed: null });
                  } else {
                    if (interactive.addHalftoneStrokes.length === 0) return;
                    onCommitManualHalftoneRule({
                      id: `mh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      kind: 'brush',
                      strokes: interactive.addHalftoneStrokes,
                      coverage: interactive.addHalftoneCoverage,
                      edgeWidthPct: interactive.addHalftoneEdgeWidthPct,
                    });
                    onPatchInteractive({ addHalftoneStrokes: [] });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>

            {committedManualHalftoneRules.length > 0 && (
              <div className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Applied Halftones ({committedManualHalftoneRules.length})
                  </span>
                  <button
                    type="button"
                    onClick={onClearManualHalftoneRules}
                    className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                  {committedManualHalftoneRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[var(--bg-item)] border border-[var(--border-subtle)] text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {rule.kind === 'color' ? (
                          <span
                            className="w-3.5 h-3.5 rounded-xs border border-white/30 shrink-0"
                            style={{ backgroundColor: rule.hex }}
                          />
                        ) : (
                          <Grip className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        )}
                        <span className="truncate text-[var(--text-primary)]">
                          {rule.kind === 'color'
                            ? `${rule.seed ? 'Area ' : ''}${rule.hex.toUpperCase()} (±${rule.tolerance})`
                            : `Brush (${rule.strokes.length} strokes)`}
                          {' · '}
                          {rule.coverage === 'faded-edges'
                            ? `Faded Edges ${rule.edgeWidthPct}%`
                            : 'Entire Area'}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Remove halftone rule"
                        data-tooltip="Remove this manual halftone"
                        onClick={() => onRemoveManualHalftoneRule(rule.id)}
                        className="p-0.5 text-[var(--text-muted)] hover:text-red-400 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== 6. CROP ==================== */}
        {tool === 'crop' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!workingCanvas}
                  data-tooltip="Automatically trim blank transparent or solid margins around the artwork"
                  onClick={() => {
                    if (!workingCanvas) return;
                    const cropped = autoCropCanvas(workingCanvas, autoCropTol);
                    onCommitCanvas(cropped, `Auto-cropped to ${cropped.width}×${cropped.height} px`, {
                      clearNoHalftone: true,
                    });
                    onPatchInteractive({ cropActive: false, previewCanvas: null });
                  }}
                  className="py-2.5 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Auto Crop</span>
                </button>
                <button
                  type="button"
                  data-tooltip="Drag a custom crop box directly on the Studio canvas"
                  onClick={() =>
                    onPatchInteractive({
                      cropActive: !interactive.cropActive,
                      cropRect: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
                    })
                  }
                  className={`py-2.5 px-3 rounded-lg border font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${interactive.cropActive
                    ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                    : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[#3B82F6]'
                    }`}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Manual Crop</span>
                </button>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>AUTO CROP TOLERANCE: {autoCropTol}</span>
                </div>
                <input
                  type="range"
                  aria-label="Auto crop tolerance"
                  min={0}
                  max={80}
                  value={autoCropTol}
                  onChange={(e) => setAutoCropTol(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>

              <button
                type="button"
                disabled={!workingCanvas}
                data-tooltip="Add clean transparent breathing space around all four sides of the artwork"
                onClick={() => {
                  if (!workingCanvas) return;
                  const padded = addMarginCanvas(workingCanvas, 8);
                  onCommitCanvas(padded, 'Added 8% transparent margin around artwork');
                }}
                className="w-full py-2 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium cursor-pointer"
              >
                Add Margin
              </button>
            </div>

            {interactive.cropActive && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-tooltip="Cancel manual crop box"
                  onClick={() => onPatchInteractive({ cropActive: false })}
                  className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!workingCanvas}
                  data-tooltip="Crop artwork to the selected box on canvas"
                  onClick={() => {
                    if (!workingCanvas) return;
                    const cropped = manualCropCanvas(workingCanvas, interactive.cropRect);
                    onCommitCanvas(cropped, `Cropped to ${cropped.width}×${cropped.height} px`, {
                      clearNoHalftone: true,
                    });
                    onPatchInteractive({ cropActive: false, previewCanvas: null });
                  }}
                  className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
                >
                  Apply Crop
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== 7. BRIGHTEN DESIGN ==================== */}
        {tool === 'brighten' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-3">
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={brightenPreview}
                    onChange={(e) => setBrightenPreview(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>Preview</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={interactive.compareOriginal}
                    onChange={(e) => onPatchInteractive({ compareOriginal: e.target.checked })}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>Compare</span>
                </label>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>BRIGHTEN: {brightenAmount}</span>
                  <span className="font-mono-tabular">White pt {255 - brightenAmount}</span>
                </div>
                <input
                  type="range"
                  aria-label="Brighten amount"
                  min={0}
                  max={100}
                  value={brightenAmount}
                  onChange={(e) => setBrightenAmount(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Discard brightness changes"
                onClick={() => {
                  setBrightenAmount(0);
                  setBrightenPreview(false);
                  onPatchInteractive({ previewCanvas: null, compareOriginal: false });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!workingCanvas}
                data-tooltip="Apply brightness adjustment to artwork"
                onClick={() => {
                  if (!workingCanvas) return;
                  const res = applyBrighten(workingCanvas, brightenAmount);
                  onCommitCanvas(res, `Brightened design (+${brightenAmount})`);
                  setBrightenAmount(0);
                  onPatchInteractive({ previewCanvas: null, compareOriginal: false });
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 8. EXTRA FEATURES LAUNCHER ==================== */}
        {tool === 'extra-menu' && (
          <div className="space-y-3">
            {/* COLOR */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Color
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    { id: 'sat-contrast' as PrepToolId, label: 'Saturation/Contrast', icon: Contrast, tip: 'Adjust color vibrancy, contrast, or convert to Black & White' },
                    { id: 'recolor' as PrepToolId, label: 'Recolor', icon: Paintbrush, tip: 'Brush recolor, paint behind layer, or click to replace colors' },
                    { id: 'levels' as PrepToolId, label: 'Levels', icon: Sliders, tip: 'Fine-tune shadows, midtone gamma, and highlights with live histogram' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-tooltip={item.tip}
                      onClick={() => onSwitchTool(item.id)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium flex items-center gap-2.5 cursor-pointer"
                    >
                      <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* CLEAN UP */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Clean Up
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    { id: 'stray-pixels' as PrepToolId, label: 'Stray Pixel Finder', icon: Eye, tip: 'Find and remove tiny isolated dust pixels and islands outside the main graphic' },
                    { id: 'defringe' as PrepToolId, label: 'Defringe', icon: Sparkles, tip: 'Strip away bright or dark edge halos along transparent outlines' },
                    { id: 'cleanup-edges' as PrepToolId, label: 'Cleanup edges', icon: Palette, tip: 'Snap noisy edge colors to a clean palette, remove specks, and smooth contours' },
                    { id: 'smooth-edge' as PrepToolId, label: 'Smooth Edge', icon: Layers, tip: 'Anti-alias and smooth jagged stair-stepped graphic edges' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-tooltip={item.tip}
                      onClick={() => onSwitchTool(item.id)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium flex items-center gap-2.5 cursor-pointer"
                    >
                      <Icon className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* EFFECTS */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Effects
              </div>
              <button
                type="button"
                data-tooltip="Browse 17 DTF specialty effects including Rhinestones, 3D Puff, Foil, Sticker Outline, and more"
                onClick={() => onSwitchTool('effects')}
                className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium flex items-center gap-2.5 cursor-pointer"
              >
                <Wand2 className="w-4 h-4 text-fuchsia-400 shrink-0" />
                <span>Effects (17 Styles)</span>
              </button>
            </div>

            {/* OTHER */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Other
              </div>
              <div className="space-y-1.5">
                <button
                  type="button"
                  data-tooltip="Place movable ©, ®, ™, ℠, or ℗ copyright and trademark symbols onto your design"
                  onClick={() => onSwitchTool('add-mark')}
                  className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium flex items-center gap-2.5 cursor-pointer"
                >
                  <Stamp className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Add Mark</span>
                </button>
                <button
                  type="button"
                  data-tooltip="Select a portion of the design and drag it to a new position"
                  onClick={() => onSwitchTool('move-element')}
                  className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium flex items-center gap-2.5 cursor-pointer"
                >
                  <Move className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>Move Element</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 9. SATURATION / CONTRAST ==================== */}
        {tool === 'sat-contrast' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-3">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={satPreview}
                  onChange={(e) => setSatPreview(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB]"
                />
                <span>Preview</span>
              </label>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>SATURATION: {blackAndWhite ? 0 : saturationPct}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Saturation percentage"
                  min={0}
                  max={200}
                  disabled={blackAndWhite}
                  value={blackAndWhite ? 0 : saturationPct}
                  onChange={(e) => setSaturationPct(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>CONTRAST: {contrastVal}</span>
                </div>
                <input
                  type="range"
                  aria-label="Contrast adjustment"
                  min={-100}
                  max={100}
                  value={contrastVal}
                  onChange={(e) => setContrastVal(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>

              <button
                type="button"
                data-tooltip="Toggle full black-and-white grayscale conversion"
                onClick={() => setBlackAndWhite((v) => !v)}
                className={`w-full py-2 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${blackAndWhite
                  ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                  : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-primary)]'
                  }`}
              >
                <Contrast className="w-3.5 h-3.5" />
                <span>Black & White</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel Saturation/Contrast changes"
                onClick={() => {
                  setSaturationPct(100);
                  setContrastVal(0);
                  setBlackAndWhite(false);
                  onPatchInteractive({ previewCanvas: null, compareOriginal: false });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!workingCanvas}
                data-tooltip="Apply Saturation and Contrast edits to artwork"
                onClick={() => {
                  if (!workingCanvas) return;
                  const res = applySaturationContrast(
                    workingCanvas,
                    saturationPct,
                    contrastVal,
                    blackAndWhite
                  );
                  onCommitCanvas(res, 'Applied Saturation / Contrast');
                  setSaturationPct(100);
                  setContrastVal(0);
                  setBlackAndWhite(false);
                  onPatchInteractive({ previewCanvas: null, compareOriginal: false });
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 10. RECOLOR ==================== */}
        {tool === 'recolor' && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'anything', label: 'Anything', icon: Paintbrush, tip: 'Paint color freely anywhere on the canvas' },
                  { id: 'pixels', label: 'Pixels', icon: ImageIcon, tip: 'Recolor only existing opaque artwork pixels without painting outside edges' },
                  { id: 'layer-behind', label: 'Layer Behind', icon: Layers, tip: 'Paint color strictly behind the existing artwork' },
                  { id: 'click', label: 'By Click', icon: MousePointerClick, tip: 'Click any color on the artwork to replace all matching pixels' },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = recolorTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-tooltip={tab.tip}
                    onClick={() => handleSelectRecolorTab(tab.id)}
                    className={`py-2 px-1 rounded-lg border flex flex-col items-center gap-1 text-[10.5px] font-medium leading-tight cursor-pointer ${active
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="text-center">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                1. Choose Color
              </div>
              <div className="flex items-center gap-2">
                <div
                  className="w-10 h-10 rounded-lg border border-[var(--border-strong)] shrink-0"
                  style={{ backgroundColor: recolorHasColor ? recolorColor : 'transparent' }}
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  {['#FFFFFF', '#000000', '#EF4444', '#2563EB', '#F59E0B'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Choose color ${hex}`}
                      data-tooltip={`Select ${hex} as the recolor paint`}
                      onClick={() => {
                        setRecolorColor(hex);
                        setRecolorHasColor(true);
                        onPatchInteractive({ recolorBrushColor: hex });
                      }}
                      className={`w-6 h-6 rounded border cursor-pointer ${recolorColor.toUpperCase() === hex
                        ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                        : 'border-neutral-500/70'
                        }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="color"
                    value={recolorColor}
                    onChange={(e) => {
                      setRecolorColor(e.target.value);
                      setRecolorHasColor(true);
                      onPatchInteractive({ recolorBrushColor: e.target.value });
                    }}
                    aria-label="Pick custom recolor paint"
                    className="w-6 h-6 rounded cursor-pointer border border-[var(--border-strong)] bg-transparent"
                  />
                  <button
                    type="button"
                    aria-label="Sample color from artwork"
                    data-tooltip="Click a pixel on the artwork to sample its color"
                    onClick={() =>
                      onPatchInteractive({
                        clickPickPurpose: 'recolor-pick',
                        recolorBrushActive: false,
                      })
                    }
                    className={`w-7 h-7 rounded-md border inline-flex items-center justify-center cursor-pointer ${interactive.clickPickPurpose === 'recolor-pick'
                      ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                      : 'bg-[var(--bg-item)] border-[var(--border-strong)] text-[var(--text-secondary)]'
                      }`}
                  >
                    <Pipette className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                2. Brush or Mark
              </div>
              {recolorTab === 'click' ? (
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>COLOR TOLERANCE: {recolorTolerance}</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Recolor click tolerance"
                    min={4}
                    max={95}
                    value={recolorTolerance}
                    onChange={(e) => setRecolorTolerance(Number(e.target.value))}
                    className="w-full accent-[#0EA5E9]"
                  />
                  <p className="text-[10.5px] text-sky-600 dark:text-sky-400 mt-1.5">
                    Click any colored area on the artwork to recolor it to {recolorColor}.
                  </p>
                </div>
              ) : (
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>BRUSH SIZE: {interactive.recolorBrushSizePx} PX</span>
                    <span>{interactive.recolorStrokes.length} strokes</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Recolor brush size"
                    min={4}
                    max={120}
                    value={interactive.recolorBrushSizePx}
                    onChange={(e) =>
                      onPatchInteractive({ recolorBrushSizePx: Number(e.target.value) })
                    }
                    className="w-full accent-[#0EA5E9]"
                  />
                  <p className="text-[10.5px] text-[var(--text-muted)] mt-1">
                    Drag directly on the Studio artwork to paint ({recolorTab}).
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel recolor changes"
                onClick={() => onPatchInteractive({ recolorStrokes: [], previewCanvas: null })}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!interactive.previewCanvas}
                data-tooltip="Commit recolor edits to artwork"
                onClick={() => {
                  if (interactive.previewCanvas) {
                    onCommitCanvas(interactive.previewCanvas, 'Applied Recolor edits', {
                      forceFullColor: true,
                    });
                    onPatchInteractive({ recolorStrokes: [], previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 11. LEVELS ==================== */}
        {tool === 'levels' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Input Levels
              </div>
              <canvas
                ref={histCanvasRef}
                className="w-full h-[84px] rounded-md border border-[var(--border-strong)] block bg-[#0D1017]"
              />

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[10.5px] text-[var(--text-muted)]">Shadows</span>
                  <input
                    type="range"
                    aria-label="Input shadow level"
                    min={0}
                    max={Math.max(0, inWhite - 2)}
                    value={inBlack}
                    onChange={(e) => setInBlack(Number(e.target.value))}
                    className="flex-1 accent-[#0EA5E9]"
                  />
                  <input
                    type="number"
                    aria-label="Input shadow value"
                    min={0}
                    max={253}
                    value={inBlackDraft}
                    onChange={(e) => setInBlackDraft(e.target.value)}
                    onBlur={() => {
                      const n = Number(inBlackDraft);
                      const clamped = Number.isFinite(n)
                        ? Math.max(0, Math.min(inWhite - 2, Math.round(n)))
                        : inBlack;
                      setInBlack(clamped);
                      setInBlackDraft(String(clamped));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    className="w-14 bg-[var(--bg-app)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-center font-mono-tabular text-[11px]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[10.5px] text-[var(--text-muted)]">Midtones</span>
                  <input
                    type="range"
                    aria-label="Midtone gamma"
                    min={0.1}
                    max={3.5}
                    step={0.05}
                    value={inGamma}
                    onChange={(e) => setInGamma(Number(e.target.value))}
                    className="flex-1 accent-[#0EA5E9]"
                  />
                  <input
                    type="number"
                    aria-label="Midtone gamma value"
                    min={0.1}
                    max={9.99}
                    step={0.05}
                    value={inGammaDraft}
                    onChange={(e) => setInGammaDraft(e.target.value)}
                    onBlur={() => {
                      const n = Number(inGammaDraft);
                      const clamped = Number.isFinite(n)
                        ? Math.max(0.1, Math.min(9.99, Number(n.toFixed(2))))
                        : inGamma;
                      setInGamma(clamped);
                      setInGammaDraft(String(clamped));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    className="w-14 bg-[var(--bg-app)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-center font-mono-tabular text-[11px]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-16 text-[10.5px] text-[var(--text-muted)]">Highlights</span>
                  <input
                    type="range"
                    aria-label="Input highlight level"
                    min={Math.min(255, inBlack + 2)}
                    max={255}
                    value={inWhite}
                    onChange={(e) => setInWhite(Number(e.target.value))}
                    className="flex-1 accent-[#0EA5E9]"
                  />
                  <input
                    type="number"
                    aria-label="Input highlight value"
                    min={2}
                    max={255}
                    value={inWhiteDraft}
                    onChange={(e) => setInWhiteDraft(e.target.value)}
                    onBlur={() => {
                      const n = Number(inWhiteDraft);
                      const clamped = Number.isFinite(n)
                        ? Math.max(inBlack + 2, Math.min(255, Math.round(n)))
                        : inWhite;
                      setInWhite(clamped);
                      setInWhiteDraft(String(clamped));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    className="w-14 bg-[var(--bg-app)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-center font-mono-tabular text-[11px]"
                  />
                </div>
              </div>

              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] pt-1">
                Output Levels
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                    Out Shadow ({outBlack})
                  </label>
                  <input
                    type="range"
                    aria-label="Output shadow level"
                    min={0}
                    max={254}
                    value={outBlack}
                    onChange={(e) => setOutBlack(Math.min(outWhite - 1, Number(e.target.value)))}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)] mb-0.5">
                    Out Highlight ({outWhite})
                  </label>
                  <input
                    type="range"
                    aria-label="Output highlight level"
                    min={1}
                    max={255}
                    value={outWhite}
                    onChange={(e) => setOutWhite(Math.max(outBlack + 1, Number(e.target.value)))}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
              </div>

              {/* Live Hover RGB Info */}
              <div className="pt-1">
                <div className="text-[10.5px] text-[var(--text-muted)] mb-1">
                  INFO · hover over the design
                </div>
                <div className="grid grid-cols-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] divide-x divide-[var(--border-subtle)] text-[11px] font-mono-tabular">
                  <div className="p-2 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                      <span
                        className="w-3 h-3 rounded-xs border border-white/20 inline-block"
                        style={{
                          backgroundColor: interactive.levelsHoverRgb.before
                            ? `rgb(${interactive.levelsHoverRgb.before.join(',')})`
                            : 'transparent',
                        }}
                      />
                      BEFORE
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">R</span>
                      <span>{interactive.levelsHoverRgb.before?.[0] ?? '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">G</span>
                      <span>{interactive.levelsHoverRgb.before?.[1] ?? '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">B</span>
                      <span>{interactive.levelsHoverRgb.before?.[2] ?? '—'}</span>
                    </div>
                  </div>
                  <div className="p-2 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                      <span
                        className="w-3 h-3 rounded-xs border border-white/20 inline-block"
                        style={{
                          backgroundColor: interactive.levelsHoverRgb.after
                            ? `rgb(${interactive.levelsHoverRgb.after.join(',')})`
                            : 'transparent',
                        }}
                      />
                      AFTER
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">R</span>
                      <span>{interactive.levelsHoverRgb.after?.[0] ?? '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">G</span>
                      <span>{interactive.levelsHoverRgb.after?.[1] ?? '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">B</span>
                      <span>{interactive.levelsHoverRgb.after?.[2] ?? '—'}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  data-tooltip="Automatically stretch shadow and highlight points to full tonal range"
                  onClick={() => {
                    if (!workingCanvas) return;
                    const auto = computeAutoLevelsParams(workingCanvas);
                    setInBlack(auto.inBlack);
                    setInGamma(auto.inGamma);
                    setInWhite(auto.inWhite);
                    setOutBlack(auto.outBlack);
                    setOutWhite(auto.outWhite);
                  }}
                  className="py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Auto</span>
                </button>
                <button
                  type="button"
                  data-tooltip="Reset all Levels sliders back to default"
                  onClick={() => {
                    setInBlack(0);
                    setInGamma(1.0);
                    setInWhite(255);
                    setOutBlack(0);
                    setOutWhite(255);
                  }}
                  className="py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#3B82F6] text-[var(--text-primary)] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel Levels adjustments"
                onClick={() => {
                  setInBlack(0);
                  setInGamma(1);
                  setInWhite(255);
                  setOutBlack(0);
                  setOutWhite(255);
                  onPatchInteractive({ previewCanvas: null });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!interactive.previewCanvas}
                data-tooltip="Commit Levels tonal adjustment to artwork"
                onClick={() => {
                  if (interactive.previewCanvas) {
                    onCommitCanvas(interactive.previewCanvas, 'Applied Levels adjustment');
                    setInBlack(0);
                    setInGamma(1);
                    setInWhite(255);
                    setOutBlack(0);
                    setOutWhite(255);
                    onPatchInteractive({ previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 12. STRAY PIXEL FINDER ==================== */}
        {tool === 'stray-pixels' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-3">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={strayLines}
                  onChange={(e) => setStrayLines(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB]"
                />
                <span>Lines</span>
              </label>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>FIND ISLANDS UP TO: {strayMaxPx} PIXELS</span>
                </div>
                <input
                  type="range"
                  aria-label="Maximum stray island pixels"
                  min={1}
                  max={200}
                  value={strayMaxPx}
                  onChange={(e) => setStrayMaxPx(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>
                    DISTANCE FROM ARTWORK: {strayMinDist === 0 ? 'ANY' : `${strayMinDist} PX`}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Minimum distance from main artwork"
                  min={0}
                  max={80}
                  value={strayMinDist}
                  onChange={(e) => setStrayMinDist(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>

              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {interactive.strayIslands.length === 0
                  ? 'No stray pixels found at this size.'
                  : `Found ${interactive.strayIslands.length} stray pixel island${interactive.strayIslands.length === 1 ? '' : 's'
                  }.`}
              </div>
              <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                Red outlines get removed, gray outlines are kept. Click any outline on the artwork to switch it between remove and keep.
              </p>

              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Tool
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'eraser', label: 'Eraser', icon: Eraser },
                      { id: 'square', label: 'Square', icon: Square },
                      { id: 'circle', label: 'Circle', icon: Circle },
                      { id: 'custom', label: 'Custom', icon: Lasso },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        data-tooltip={`Use ${t.label} selector to toggle stray pixel islands`}
                        onClick={() => onPatchInteractive({ strayBrushMode: t.id })}
                        className={`py-1.5 px-1 rounded-md border text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer ${interactive.strayBrushMode === t.id
                          ? 'bg-[#2563EB] border-[#38BDF8] text-white'
                          : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-tooltip="Mark every detected stray island for removal (red)"
                  onClick={() =>
                    onPatchInteractive({
                      strayRemoveIds: new Set(interactive.strayIslands.map((i) => i.id)),
                    })
                  }
                  className="py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  data-tooltip="Keep all detected stray islands (gray)"
                  onClick={() => onPatchInteractive({ strayRemoveIds: new Set() })}
                  className="py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Select None
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={!workingCanvas || interactive.strayRemoveIds.size === 0}
              data-tooltip="Delete all red-selected stray pixel islands from the artwork"
              onClick={() => {
                if (!workingCanvas) return;
                const cleaned = removeStrayIslands(
                  workingCanvas,
                  interactive.strayIslands,
                  interactive.strayRemoveIds
                );
                onCommitCanvas(
                  cleaned,
                  `Removed ${interactive.strayRemoveIds.size} stray pixel islands`
                );
                onPatchInteractive({ previewCanvas: null });
              }}
              className="w-full py-2.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
            >
              Remove Selected ({interactive.strayRemoveIds.size})
            </button>
          </div>
        )}

        {/* ==================== 13. DEFRINGE ==================== */}
        {tool === 'defringe' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>TOLERANCE: {defringeTol}%</span>
              </div>
              <input
                type="range"
                aria-label="Defringe tolerance"
                min={0}
                max={200}
                value={defringeTol}
                onChange={(e) => setDefringeTol(Number(e.target.value))}
                className="w-full accent-[#0EA5E9]"
              />
              <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                Removes light or dark edge halo pixels around transparent boundaries for clean DTF transfers.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel Defringe preview"
                onClick={() => {
                  setDefringeTol(0);
                  onPatchInteractive({ previewCanvas: null });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!interactive.previewCanvas}
                data-tooltip="Commit defringed transparent edges to artwork"
                onClick={() => {
                  if (interactive.previewCanvas) {
                    onCommitCanvas(interactive.previewCanvas, `Applied Defringe (${defringeTol}%)`);
                    setDefringeTol(0);
                    onPatchInteractive({ previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 14. CLEANUP EDGES ==================== */}
        {tool === 'cleanup-edges' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-3">
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cleanupPreview}
                    onChange={(e) => setCleanupPreview(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>Preview</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={interactive.compareOriginal}
                    onChange={(e) => onPatchInteractive({ compareOriginal: e.target.checked })}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>Compare</span>
                </label>
              </div>

              {renderSelectionGrid()}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Colors ({cleanupColors.length})
                  </span>
                  <button
                    type="button"
                    data-tooltip="Re-scan dominant artwork colors"
                    onClick={() => {
                      if (workingCanvas) setCleanupColors(extractDominantColors(workingCanvas, 8));
                    }}
                    className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Find again</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {cleanupColors.map((hex) => (
                    <div
                      key={hex}
                      className="relative w-7 h-7 rounded-md border border-white/20"
                      style={{ backgroundColor: hex }}
                    >
                      <button
                        type="button"
                        aria-label={`Remove color ${hex}`}
                        data-tooltip={`Exclude ${hex} from the edge cleanup palette`}
                        onClick={() =>
                          setCleanupColors((prev) => prev.filter((c) => c !== hex))
                        }
                        className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-black/85 text-white inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>SMOOTHNESS: {cleanupSmooth} PX</span>
                </div>
                <input
                  type="range"
                  aria-label="Edge smoothness"
                  min={1}
                  max={12}
                  value={cleanupSmooth}
                  onChange={(e) => setCleanupSmooth(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>REMOVE SPECKS UP TO: {cleanupSpecks} PX</span>
                </div>
                <input
                  type="range"
                  aria-label="Maximum speck size to remove"
                  min={0}
                  max={1500}
                  step={5}
                  value={cleanupSpecks}
                  onChange={(e) => setCleanupSpecks(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel Cleanup Edges changes"
                onClick={() => {
                  setCleanupPreview(false);
                  onPatchInteractive({
                    selectionRegion: null,
                    previewCanvas: null,
                    compareOriginal: false,
                  });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!workingCanvas}
                data-tooltip="Commit cleaned edges and palette snap to artwork"
                onClick={() => {
                  if (!workingCanvas) return;
                  const mask =
                    interactive.selectionMode === 'entire'
                      ? null
                      : buildSelectionMask(
                        workingCanvas,
                        interactive.selectionMode,
                        interactive.selectionRegion
                      );
                  const res = applyCleanupEdges(
                    workingCanvas,
                    cleanupColors,
                    cleanupSmooth,
                    cleanupSpecks,
                    mask
                  );
                  onCommitCanvas(res, 'Applied Cleanup Edges');
                  setCleanupPreview(false);
                  onPatchInteractive({
                    selectionRegion: null,
                    previewCanvas: null,
                    compareOriginal: false,
                  });
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 15. SMOOTH EDGE ==================== */}
        {tool === 'smooth-edge' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                1. Select the Edge to Smooth
              </div>
              {renderSelectionGrid()}
              <p className="text-[10.5px] text-[var(--text-muted)]">
                Pick how to select, then draw on the design or smooth the entire artwork.
              </p>

              <div className="pt-1">
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                  <span>SMOOTHING STRENGTH: {smoothStrength} PX</span>
                </div>
                <input
                  type="range"
                  aria-label="Smoothing strength"
                  min={0}
                  max={12}
                  value={smoothStrength}
                  onChange={(e) => setSmoothStrength(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel Smooth Edge preview"
                onClick={() => {
                  setSmoothStrength(0);
                  onPatchInteractive({ selectionRegion: null, previewCanvas: null });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!interactive.previewCanvas}
                data-tooltip="Apply smoothed edges to artwork"
                onClick={() => {
                  if (interactive.previewCanvas) {
                    onCommitCanvas(interactive.previewCanvas, `Smoothed edges (${smoothStrength}px)`);
                    setSmoothStrength(0);
                    onPatchInteractive({ selectionRegion: null, previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 16. EFFECTS (ALL 17) ==================== */}
        {tool === 'effects' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5 max-h-[300px] overflow-y-auto pr-0.5">
              {VISUAL_EFFECT_LIST.map((eff) => {
                const active = selectedEffect === eff.id;
                const thumb = effectThumbs[eff.id];
                return (
                  <button
                    key={eff.id}
                    type="button"
                    data-tooltip={`${eff.label}: ${eff.desc}`}
                    onClick={() => setSelectedEffect(eff.id)}
                    className={`p-1.5 rounded-lg border text-center flex flex-col items-center gap-1 transition-all cursor-pointer ${active
                      ? 'bg-[var(--bg-selected)] border-[#38BDF8] ring-1 ring-[#38BDF8]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--border-hover)]'
                      }`}
                  >
                    <div className="w-full aspect-square rounded bg-transparency-grid overflow-hidden flex items-center justify-center p-1">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={eff.label}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <Sparkles className="w-4 h-4 text-[var(--text-faint)]" />
                      )}
                    </div>
                    <span className="text-[10px] leading-tight text-[var(--text-primary)] line-clamp-2">
                      {eff.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedEffect && (
              <div className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2">
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                    <span>INTENSITY</span>
                    <span className="font-mono-tabular">{effectIntensity}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Effect intensity"
                    min={15}
                    max={100}
                    value={effectIntensity}
                    onChange={(e) => setEffectIntensity(Number(e.target.value))}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>

                {['foil', 'stencil', 'duotone', 'sticker-outline', 'retro-shadow'].includes(
                  selectedEffect
                ) && (
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[11px] text-[var(--text-muted)]">Effect Color</span>
                      <div className="flex items-center gap-1.5">
                        {['#FFFFFF', '#F59E0B', '#E2E8F0', '#EC4899', '#06B6D4'].map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`Effect color ${hex}`}
                            data-tooltip={`Use ${hex} as the effect tint or outline color`}
                            onClick={() => setEffectAccentHex(hex)}
                            className={`w-5 h-5 rounded border cursor-pointer ${effectAccentHex.toUpperCase() === hex
                              ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                              : 'border-neutral-500/70'
                              }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={effectAccentHex}
                          onChange={(e) => setEffectAccentHex(e.target.value)}
                          aria-label="Custom effect color"
                          className="w-6 h-6 rounded border border-[var(--border-strong)] bg-transparent cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel effect preview"
                onClick={() => {
                  setSelectedEffect(null);
                  onPatchInteractive({ previewCanvas: null });
                }}
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedEffect || !interactive.previewCanvas}
                data-tooltip="Commit the selected visual effect permanently to the artwork"
                onClick={() => {
                  if (interactive.previewCanvas && selectedEffect) {
                    const meta = VISUAL_EFFECT_LIST.find((e) => e.id === selectedEffect);
                    onCommitCanvas(
                      interactive.previewCanvas,
                      `Applied ${meta?.label ?? selectedEffect} effect`,
                      { forceFullColor: true }
                    );
                    setSelectedEffect(null);
                    onPatchInteractive({ previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Commit
              </button>
            </div>
          </div>
        )}

        {/* ==================== 17. ADD MARK ==================== */}
        {tool === 'add-mark' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Add a Mark
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {MARK_SYMBOLS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    data-tooltip={`Place a movable ${sym} mark onto the design`}
                    onClick={() => handleAddMark(sym)}
                    className="h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] hover:border-[#38BDF8] text-lg font-bold text-[var(--text-primary)] cursor-pointer"
                  >
                    {sym}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="block text-[10.5px] text-[var(--text-muted)] mb-1">
                    Size ({selectedMark?.sizePct ?? markSizePct}%)
                  </span>
                  <input
                    type="range"
                    aria-label="Mark size percentage"
                    min={3}
                    max={22}
                    value={selectedMark?.sizePct ?? markSizePct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setMarkSizePct(v);
                      if (selectedMark) {
                        onPatchInteractive({
                          marks: interactive.marks.map((m) =>
                            m.id === selectedMark.id ? { ...m, sizePct: v } : m
                          ),
                        });
                      }
                    }}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-[10.5px] text-[var(--text-muted)] mb-1">Color</span>
                  <div className="flex items-center gap-1">
                    {['#FFFFFF', '#000000'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Mark color ${hex}`}
                        data-tooltip={`Set mark color to ${hex === '#FFFFFF' ? 'white' : 'black'}`}
                        onClick={() => {
                          setMarkColor(hex);
                          if (selectedMark) {
                            onPatchInteractive({
                              marks: interactive.marks.map((m) =>
                                m.id === selectedMark.id ? { ...m, color: hex } : m
                              ),
                            });
                          }
                        }}
                        className="w-6 h-6 rounded border border-neutral-500 cursor-pointer"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <input
                      type="color"
                      value={selectedMark?.color ?? markColor}
                      onChange={(e) => {
                        setMarkColor(e.target.value);
                        if (selectedMark) {
                          onPatchInteractive({
                            marks: interactive.marks.map((m) =>
                              m.id === selectedMark.id ? { ...m, color: e.target.value } : m
                            ),
                          });
                        }
                      }}
                      aria-label="Custom mark color"
                      className="w-6 h-6 rounded border border-[var(--border-strong)] bg-transparent cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Marks on This Design
                </div>
                {interactive.marks.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    No marks yet. Pick one above, then drag it anywhere on the canvas.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {interactive.marks.map((m) => (
                      <div
                        key={m.id}
                        className={`px-2.5 py-1.5 rounded-md border flex items-center justify-between ${m.id === interactive.selectedMarkId
                          ? 'bg-[var(--bg-selected)] border-[#38BDF8]'
                          : 'bg-[var(--bg-item)] border-[var(--border-subtle)]'
                          }`}
                      >
                        <button
                          type="button"
                          data-tooltip={`Select ${m.symbol} mark to resize or recolor`}
                          onClick={() => onPatchInteractive({ selectedMarkId: m.id })}
                          className="flex-1 text-left font-medium text-[var(--text-primary)] cursor-pointer"
                        >
                          {m.symbol} · {Math.round(m.x * 100)}%, {Math.round(m.y * 100)}%
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${m.symbol} mark`}
                          data-tooltip={`Delete this ${m.symbol} mark`}
                          onClick={() =>
                            onPatchInteractive({
                              marks: interactive.marks.filter((item) => item.id !== m.id),
                              selectedMarkId:
                                interactive.selectedMarkId === m.id ? null : interactive.selectedMarkId,
                            })
                          }
                          className="p-1 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Discard placed marks"
                onClick={() =>
                  onPatchInteractive({ marks: [], selectedMarkId: null, previewCanvas: null })
                }
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={interactive.marks.length === 0 || !interactive.previewCanvas}
                data-tooltip="Bake all placed marks onto the artwork"
                onClick={() => {
                  if (interactive.previewCanvas) {
                    onCommitCanvas(
                      interactive.previewCanvas,
                      `Added ${interactive.marks.length} mark${interactive.marks.length === 1 ? '' : 's'}`
                    );
                    onPatchInteractive({ marks: [], selectedMarkId: null, previewCanvas: null });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* ==================== 18. MOVE ELEMENT ==================== */}
        {tool === 'move-element' && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                1. Select What to Move
              </div>
              {renderSelectionGrid({ excludeEntire: true })}
              <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                {interactive.selectionRegion
                  ? 'Selection active! Drag inside the blue box on the artwork or use the nudge arrows below to reposition it.'
                  : 'Pick how to select above, then draw or click on the artwork to select an element.'}
              </p>

              {interactive.selectionRegion && (
                <div className="pt-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Nudge left"
                      data-tooltip="Nudge selected element left"
                      onClick={() =>
                        onPatchInteractive({
                          moveOffset: {
                            dx: interactive.moveOffset.dx - 0.02,
                            dy: interactive.moveOffset.dy,
                          },
                        })
                      }
                      className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-item)] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Nudge up"
                      data-tooltip="Nudge selected element up"
                      onClick={() =>
                        onPatchInteractive({
                          moveOffset: {
                            dx: interactive.moveOffset.dx,
                            dy: interactive.moveOffset.dy - 0.02,
                          },
                        })
                      }
                      className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-item)] cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Nudge down"
                      data-tooltip="Nudge selected element down"
                      onClick={() =>
                        onPatchInteractive({
                          moveOffset: {
                            dx: interactive.moveOffset.dx,
                            dy: interactive.moveOffset.dy + 0.02,
                          },
                        })
                      }
                      className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-item)] cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Nudge right"
                      data-tooltip="Nudge selected element right"
                      onClick={() =>
                        onPatchInteractive({
                          moveOffset: {
                            dx: interactive.moveOffset.dx + 0.02,
                            dy: interactive.moveOffset.dy,
                          },
                        })
                      }
                      className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-item)] cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    data-tooltip="Clear current selection and start over"
                    onClick={() => {
                      onPatchInteractive({
                        selectionRegion: null,
                        moveOffset: { dx: 0, dy: 0 },
                        previewCanvas: null,
                      });
                      onNotify('Selection cleared');
                    }}
                    className="px-2 py-1 rounded border border-[var(--border-strong)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-tooltip="Cancel Move Element"
                onClick={() =>
                  onPatchInteractive({
                    moveOffset: { dx: 0, dy: 0 },
                    selectionRegion: null,
                    previewCanvas: null,
                  })
                }
                className="py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-item)] text-[var(--text-secondary)] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!interactive.previewCanvas}
                data-tooltip="Apply the moved element position permanently"
                onClick={() => {
                  if (interactive.previewCanvas) {
                    onCommitCanvas(interactive.previewCanvas, 'Moved selected element');
                    onPatchInteractive({
                      moveOffset: { dx: 0, dy: 0 },
                      selectionRegion: null,
                      previewCanvas: null,
                    });
                  }
                }}
                className="py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold cursor-pointer disabled:opacity-45"
              >
                Apply
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
