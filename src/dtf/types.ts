export type DesignKind = 'typographic-graphic' | 'shaded-illustration' | 'full-color';

export type GarmentVariation = 'white' | 'black';

export type DotShape = 'circle' | 'ellipse' | 'diamond';

export type BlackShirtTypographicStyle = 'inverted-white' | 'vivid-royal' | 'athletic-silver';

export type BlackShirtIllustrationStyle =
  | 'knockout-soft'
  | 'full-ink-halftone'
  | 'silver-tint-knockout';

export type BlackShirtColorStyle = 'knockout-halftone' | 'vivid-lift' | 'crisp-white-silver';

export type SurfacePreviewMode = 'garment' | 'transparency' | 'underbase' | 'original';

export type WorkspaceTab = 'studio' | 'mockup' | 'compare' | 'loupe' | 'specs';

export type AppTheme = 'dark' | 'light';

export type MeasurementUnit = 'in' | 'cm';

export type CanvasBgPreset =
  | 'transparency'
  | 'white'
  | 'black'
  | 'red'
  | 'royal'
  | 'green'
  | 'grey'
  | 'gold'
  | 'custom';

export type PrepToolId =
  | 'ai-upscale'
  | 'ai-edit'
  | 'ai-vector'
  | 'bg-remove'
  | 'eraser'
  | 'add-halftone'
  | 'crop'
  | 'brighten'
  | 'extra-menu'
  | 'sat-contrast'
  | 'recolor'
  | 'levels'
  | 'stray-pixels'
  | 'defringe'
  | 'cleanup-edges'
  | 'smooth-edge'
  | 'effects'
  | 'add-mark'
  | 'move-element';

export type SelectionMode = 'entire' | 'rectangle' | 'circle' | 'custom' | 'polygon' | 'click';

export interface SelectionRegion {
  mode: Exclude<SelectionMode, 'entire'>;
  /** Normalized 0..1 bounding box for rectangle/circle */
  rect?: { x: number; y: number; w: number; h: number };
  /** Normalized 0..1 polygon/lasso vertices */
  points?: Array<{ x: number; y: number }>;
  /** Normalized 0..1 click seed point for magic-wand "By click" */
  clickSeed?: { x: number; y: number; tolerance: number };
}

export type MarkSymbol = '©' | '®' | '™' | '℠' | '℗';

export interface DesignMark {
  id: string;
  symbol: MarkSymbol;
  /** Normalized 0..1 position */
  x: number;
  y: number;
  /** Relative size in % of min(width, height) */
  sizePct: number;
  color: string;
}

export type VisualEffectId =
  | 'rhinestones'
  | '3d-puff'
  | 'emboss'
  | 'sequins'
  | 'foil'
  | 'dither'
  | 'posterize'
  | 'stencil'
  | 'duotone'
  | 'sticker-outline'
  | 'retro-shadow'
  | 'retro-stripes'
  | 'pixelate'
  | 'glitch'
  | 'wave'
  | 'ink-sketch'
  | 'invert';

export interface StrayIsland {
  id: number;
  pixelCount: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  distanceFromMain: number;
  pixels: Int32Array;
}

export interface EraserStroke {
  points: Array<{ x: number; y: number }>;
  sizePx: number;
  brushType: 'circle' | 'square' | 'soft';
}

export interface NoHalftoneColorRule {
  rgb: [number, number, number];
  hex: string;
  /** Euclidean RGB color match tolerance (5..110) */
  tolerance: number;
  /** Optional normalized seed point (0..1) restricting match to one enclosed contiguous area */
  seed?: { x: number; y: number };
}

export interface RecolorBrushStroke {
  points: Array<{ x: number; y: number }>;
  sizePx: number;
  color: string;
  mode: 'anything' | 'pixels' | 'layer-behind';
}

export type ManualHalftoneCoverage = 'entire' | 'faded-edges';

export interface ManualHalftoneColorRule {
  id: string;
  kind: 'color';
  rgb: [number, number, number];
  hex: string;
  /** Euclidean RGB color match tolerance (5..110) */
  tolerance: number;
  coverage: ManualHalftoneCoverage;
  /** Edge fade depth in % of min(w, h) when coverage === 'faded-edges' (1..40) */
  edgeWidthPct: number;
  /** Optional normalized seed point (0..1) restricting halftone to one enclosed contiguous area */
  seed?: { x: number; y: number };
}

export interface ManualHalftoneBrushRule {
  id: string;
  kind: 'brush';
  strokes: EraserStroke[];
  coverage: ManualHalftoneCoverage;
  /** Edge fade depth in % of min(w, h) when coverage === 'faded-edges' (1..40) */
  edgeWidthPct: number;
}

export type ManualHalftoneRule = ManualHalftoneColorRule | ManualHalftoneBrushRule;

export const CM_PER_INCH = 2.54;

export function inchesToUnit(inches: number, unit: MeasurementUnit): number {
  return unit === 'cm' ? inches * CM_PER_INCH : inches;
}

export function unitToInches(value: number, unit: MeasurementUnit): number {
  return unit === 'cm' ? value / CM_PER_INCH : value;
}

export function formatLength(
  inches: number,
  unit: MeasurementUnit,
  inDecimals = 2,
  cmDecimals = 1
): string {
  if (unit === 'cm') {
    return `${(inches * CM_PER_INCH).toFixed(cmDecimals)} cm`;
  }
  return `${inches.toFixed(inDecimals)}″`;
}

export function formatCompactLength(inches: number, unit: MeasurementUnit): string {
  if (unit === 'cm') {
    return `${(inches * CM_PER_INCH).toFixed(1)} cm`;
  }
  return `${Number(inches.toFixed(2))}″`;
}

export function formatDims(
  wInches: number,
  hInches: number,
  unit: MeasurementUnit,
  inDecimals = 2,
  cmDecimals = 1
): string {
  if (unit === 'cm') {
    return `${(wInches * CM_PER_INCH).toFixed(cmDecimals)} × ${(hInches * CM_PER_INCH).toFixed(cmDecimals)} cm`;
  }
  return `${wInches.toFixed(inDecimals)}″ × ${hInches.toFixed(inDecimals)}″`;
}

export interface DesignAsset {
  id: string;
  name: string;
  shortName: string;
  fileSlug: string;
  sourceUrl: string;
  /** Original untouched source image URL preserved across prep edits for Before/After comparison */
  initialSourceUrl?: string;
  kind: DesignKind;
  defaultWidthInches: number;
  notes: string;
  isCustomUpload?: boolean;
  /** Preserves exact alpha transparency & canvas bounds after left-panel prep edits */
  preserveExactCanvas?: boolean;
  /** Preserves opaque outer background (e.g. after Flatten onto color) instead of auto-knocking out white */
  preserveOpaqueBackground?: boolean;
  /** Optional SVG output produced by AI Vector for direct .svg download */
  vectorSvg?: string;
  /** Brush regions where halftones should be suppressed and rendered as solid ink */
  noHalftoneStrokes?: EraserStroke[];
  /** Picked colors where halftones should be suppressed and rendered as solid ink */
  noHalftoneColors?: NoHalftoneColorRule[];
  /** Manual halftone rules applied via Add Halftone (color pick or brushed area) */
  manualHalftoneRules?: ManualHalftoneRule[];
}

export interface HalftoneSettings {
  enabled: boolean;
  /** Physical Lines Per Inch at actual print size (300 DPI). DTF sweet spot: 30-45 LPI. */
  lpi: number;
  /** Screen rotation angle in degrees. Classic 45 deg avoids visual banding. */
  angle: number;
  dotShape: DotShape;
  /** 0-100: controls darkness onset for halftone softening on dark areas */
  darkThreshold: number;
  /** 10-65: % open fabric ventilation punched through heavy solid dark areas for soft hand-feel */
  softnessVentilation: number;
  /** Keep thin outlines and fine typography razor-sharp while halftoning heavy dark interiors */
  protectFineEdges: boolean;
  /** Enforce binary 0/255 alpha on halftone dots to prevent DTF white-underbase halos */
  hardAlphaDTF: boolean;
  /** Add crisp outer white keyline on black shirts so dark silhouettes pop cleanly */
  blackShirtKeyline: boolean;
  /** Thickness in millimeters of the outer white separation/silhouette rim on black shirts (0.3-5.0 mm) */
  blackShirtKeylineWidthMm: number;
  /** Style adaptation for typographic design on black shirts */
  blackShirtTypographicStyle: BlackShirtTypographicStyle;
  /** Style adaptation for shaded illustration on black shirts */
  blackShirtIllustrationStyle: BlackShirtIllustrationStyle;
  /** Style adaptation for full-color artwork on black shirts */
  blackShirtColorStyle: BlackShirtColorStyle;
}

export interface PrintDimensions {
  widthInches: number;
  heightInches: number;
  dpi: number;
  marginInches: number;
}

export interface LayerOverride {
  visible: boolean;
  opacity: number; // 0..100
}

export interface RenderedLayer {
  id: string;
  name: string;
  role: string;
  swatchHex: string;
  hasHalftone: boolean;
  defaultVisible: boolean;
  visible: boolean;
  opacity: number;
  canvas: HTMLCanvasElement;
  inkPixels: number;
  coveragePercent: number;
}

export interface RenderMetrics {
  canvasWidth: number;
  canvasHeight: number;
  exportWidthPx: number;
  exportHeightPx: number;
  widthInches: number;
  heightInches: number;
  dpi: number;
  totalInkPercent: number;
  openFabricPercent: number;
  halftonedDarkPercent: number;
  artworkAreaPercent: number;
  hasSemiTransparentPixels: boolean;
}

export interface DtfRenderResult {
  compositeCanvas: HTMLCanvasElement;
  underbaseCanvas: HTMLCanvasElement;
  croppedOriginalCanvas: HTMLCanvasElement;
  layers: RenderedLayer[];
  metrics: RenderMetrics;
  aspectRatio: number;
}

export const BUILTIN_DESIGNS: DesignAsset[] = [
  {
    id: 'happy-movers',
    name: 'Happy Movers Group 2026→2027',
    shortName: 'Happy Movers 2027',
    fileSlug: 'Happy_Movers_Group_2027',
    sourceUrl: '/assets/aistudio/fd0ed04e-b0bc-42b4-8af4-8b1c7eeb2666_02a726f3.jpg',
    kind: 'typographic-graphic',
    defaultWidthInches: 11.0,
    notes: 'Multi-layer typographic mark with separated dark fills, cool grey elements, and soft-hand dark halftone ventilation.',
  },
  {
    id: 'twin-masks',
    name: 'Twin Laughing Masks',
    shortName: 'Twin Laughing Masks',
    fileSlug: 'Twin_Laughing_Masks',
    sourceUrl: '/assets/aistudio/337b0918-2014-4c79-8182-1570d836425e_c8fbcf5a.jpg',
    kind: 'shaded-illustration',
    defaultWidthInches: 9.5,
    notes: 'Separated mask highlights, 45° halftoned cheek/forehead shading, breathable mouth halftone, and crisp linework.',
  },
];

export type GarmentFit = 'standard' | 'oversized';

export type GarmentSize = 'XS' | 'S' | 'M' | 'L' | 'XL' | '2XL' | '3XL';

export const GARMENT_SIZES: GarmentSize[] = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];

export interface GarmentSizeSpec {
  size: GarmentSize;
  fit: GarmentFit;
  /** Physical flat-lay pit-to-pit chest width in inches */
  chestInches: number;
  /** Physical flat-lay body length in inches */
  lengthInches: number;
  /** Calibrated 300 DPI Full Front / Full Back transfer width in inches */
  printWidthInches: number;
  /** Calibrated Left Chest print width in inches */
  pocketWidthInches: number;
  /** Calibrated Sleeve print width in inches */
  sleeveWidthInches: number;
  /** Calibrated Side Panel print width in inches (Sleeveless / Jersey) */
  sidePanelWidthInches: number;
  /** Realistic silhouette width proportion on the apparel mockup */
  mockupScaleX: number;
  /** Realistic silhouette height proportion on the apparel mockup */
  mockupScaleY: number;
}

export const GARMENT_SIZE_CHART: Record<GarmentFit, Record<GarmentSize, GarmentSizeSpec>> = {
  standard: {
    XS: { size: 'XS', fit: 'standard', chestInches: 17.0, lengthInches: 24.0, printWidthInches: 8.5, pocketWidthInches: 3.5, sleeveWidthInches: 3.0, sidePanelWidthInches: 4.0, mockupScaleX: 0.85, mockupScaleY: 0.90 },
    S: { size: 'S', fit: 'standard', chestInches: 18.0, lengthInches: 24.5, printWidthInches: 9.5, pocketWidthInches: 3.5, sleeveWidthInches: 3.25, sidePanelWidthInches: 4.25, mockupScaleX: 0.89, mockupScaleY: 0.92 },
    M: { size: 'M', fit: 'standard', chestInches: 19.0, lengthInches: 25.0, printWidthInches: 10.0, pocketWidthInches: 3.75, sleeveWidthInches: 3.5, sidePanelWidthInches: 4.5, mockupScaleX: 0.93, mockupScaleY: 0.94 },
    L: { size: 'L', fit: 'standard', chestInches: 20.0, lengthInches: 26.0, printWidthInches: 10.5, pocketWidthInches: 4.0, sleeveWidthInches: 3.5, sidePanelWidthInches: 4.5, mockupScaleX: 0.96, mockupScaleY: 0.96 },
    XL: { size: 'XL', fit: 'standard', chestInches: 21.0, lengthInches: 27.0, printWidthInches: 11.0, pocketWidthInches: 4.0, sleeveWidthInches: 3.75, sidePanelWidthInches: 4.75, mockupScaleX: 0.99, mockupScaleY: 0.98 },
    '2XL': { size: '2XL', fit: 'standard', chestInches: 22.0, lengthInches: 28.0, printWidthInches: 11.5, pocketWidthInches: 4.25, sleeveWidthInches: 4.0, sidePanelWidthInches: 5.0, mockupScaleX: 1.02, mockupScaleY: 1.00 },
    '3XL': { size: '3XL', fit: 'standard', chestInches: 23.0, lengthInches: 31.0, printWidthInches: 12.0, pocketWidthInches: 4.5, sleeveWidthInches: 4.25, sidePanelWidthInches: 5.25, mockupScaleX: 1.05, mockupScaleY: 1.05 },
  },
  oversized: {
    XS: { size: 'XS', fit: 'oversized', chestInches: 19.0, lengthInches: 25.0, printWidthInches: 10.0, pocketWidthInches: 3.75, sleeveWidthInches: 3.5, sidePanelWidthInches: 4.5, mockupScaleX: 0.93, mockupScaleY: 0.94 },
    S: { size: 'S', fit: 'oversized', chestInches: 20.0, lengthInches: 26.0, printWidthInches: 10.5, pocketWidthInches: 4.0, sleeveWidthInches: 3.5, sidePanelWidthInches: 4.5, mockupScaleX: 0.96, mockupScaleY: 0.96 },
    M: { size: 'M', fit: 'oversized', chestInches: 21.0, lengthInches: 27.0, printWidthInches: 11.0, pocketWidthInches: 4.0, sleeveWidthInches: 3.75, sidePanelWidthInches: 4.75, mockupScaleX: 0.99, mockupScaleY: 0.98 },
    L: { size: 'L', fit: 'oversized', chestInches: 22.0, lengthInches: 28.0, printWidthInches: 11.5, pocketWidthInches: 4.25, sleeveWidthInches: 4.0, sidePanelWidthInches: 5.0, mockupScaleX: 1.02, mockupScaleY: 1.00 },
    XL: { size: 'XL', fit: 'oversized', chestInches: 23.0, lengthInches: 29.0, printWidthInches: 12.0, pocketWidthInches: 4.5, sleeveWidthInches: 4.25, sidePanelWidthInches: 5.25, mockupScaleX: 1.04, mockupScaleY: 1.02 },
    '2XL': { size: '2XL', fit: 'oversized', chestInches: 24.0, lengthInches: 30.0, printWidthInches: 12.5, pocketWidthInches: 4.5, sleeveWidthInches: 4.5, sidePanelWidthInches: 5.5, mockupScaleX: 1.06, mockupScaleY: 1.04 },
    '3XL': { size: '3XL', fit: 'oversized', chestInches: 25.0, lengthInches: 31.0, printWidthInches: 13.0, pocketWidthInches: 4.75, sleeveWidthInches: 4.75, sidePanelWidthInches: 5.75, mockupScaleX: 1.08, mockupScaleY: 1.06 },
  },
};

export function getGarmentSizeSpec(fit: GarmentFit, size: GarmentSize): GarmentSizeSpec {
  return GARMENT_SIZE_CHART[fit][size];
}

export interface PrintSizePreset {
  id: string;
  label: string;
  widthInches: number;
  placement: string;
}

export const PRINT_SIZE_PRESETS: PrintSizePreset[] = [
  { id: 'pocket', label: 'Left Chest', widthInches: 4.0, placement: '4.0" wide' },
  { id: 'sleeve', label: 'Sleeve', widthInches: 3.5, placement: '3.5" wide' },
  { id: 'cap-front', label: 'Cap Front', widthInches: 4.25, placement: '4.25" wide' },
  { id: 'beanie-cuff', label: 'Beanie Cuff', widthInches: 3.5, placement: '3.5" wide' },
];

export function getDefaultHalftoneSettings(kind: DesignKind): HalftoneSettings {
  if (kind === 'typographic-graphic') {
    return {
      enabled: false,
      lpi: 36,
      angle: 45,
      dotShape: 'circle',
      darkThreshold: 62,
      softnessVentilation: 28,
      protectFineEdges: true,
      hardAlphaDTF: false,
      blackShirtKeyline: false,
      blackShirtKeylineWidthMm: 1.1,
      blackShirtTypographicStyle: 'inverted-white',
      blackShirtIllustrationStyle: 'knockout-soft',
      blackShirtColorStyle: 'knockout-halftone',
    };
  }
  if (kind === 'full-color') {
    return {
      enabled: false,
      lpi: 40,
      angle: 45,
      dotShape: 'circle',
      darkThreshold: 68,
      softnessVentilation: 30,
      protectFineEdges: true,
      hardAlphaDTF: false,
      blackShirtKeyline: true,
      blackShirtKeylineWidthMm: 1.1,
      blackShirtTypographicStyle: 'inverted-white',
      blackShirtIllustrationStyle: 'knockout-soft',
      blackShirtColorStyle: 'knockout-halftone',
    };
  }
  return {
    enabled: false,
    lpi: 40,
    angle: 45,
    dotShape: 'circle',
    darkThreshold: 68,
    softnessVentilation: 30,
    protectFineEdges: true,
    hardAlphaDTF: false,
    blackShirtKeyline: true,
    blackShirtKeylineWidthMm: 1.1,
    blackShirtTypographicStyle: 'inverted-white',
    blackShirtIllustrationStyle: 'knockout-soft',
    blackShirtColorStyle: 'knockout-halftone',
  };
}
