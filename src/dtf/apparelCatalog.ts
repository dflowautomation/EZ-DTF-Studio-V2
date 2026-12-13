import {
  CM_PER_INCH,
  getGarmentSizeSpec,
  type GarmentFit,
  type GarmentSize,
  type GarmentSizeSpec,
  type GarmentVariation,
  type MeasurementUnit,
} from './types';

  const APPAREL_IMAGES = import.meta.glob('/src/assets/images/*.webp', {
    eager: true,
    import: 'default',
  }) as Record<string, string>;

  function apparelImg(filename: string): string {
  const key = `/src/assets/images/${filename}`;
  return APPAREL_IMAGES[key] ?? key;
}

export type ApparelType =
  | 'tshirt'
  | 'hoodie'
  | 'long-sleeve'
  | 'sleeveless'
  | 'basketball-jersey'
  | 'polo'
  | 'beanie'
  | 'cap';

export type PlacementPreset =
  | 'full-front'
  | 'left-chest'
  | 'full-back'
  | 'left-sleeve'
  | 'right-sleeve'
  | 'left-side'
  | 'right-side'
  | 'oversized'
  | 'cuff-front'
  | 'crown-center'
  | 'front-panel'
  | 'cap-left'
  | 'cap-right'
  | 'cap-back';

export interface FabricSwatch {
  id: string;
  label: string;
  hex: string;
  /** Exact calibrated matte cotton RGB target; null uses the natural studio photo */
  tintRgb: [number, number, number] | null;
}

export const LIGHT_FABRIC_SWATCHES: FabricSwatch[] = [
  { id: 'pure-white', label: 'Pure White', hex: '#F2F3F5', tintRgb: null },
  { id: 'vintage-natural', label: 'Vintage Natural', hex: '#E9E2D2', tintRgb: [233, 226, 210] },
  { id: 'ash-grey', label: 'Ash Grey', hex: '#D8DBDF', tintRgb: [216, 219, 223] },
  { id: 'athletic-heather', label: 'Athletic Heather', hex: '#BFC4CC', tintRgb: [191, 196, 204] },
  { id: 'warm-sand', label: 'Warm Sand', hex: '#D7C9B4', tintRgb: [215, 201, 180] },
  { id: 'soft-stone', label: 'Soft Stone', hex: '#C9C4BA', tintRgb: [201, 196, 186] },
  { id: 'pale-ice-blue', label: 'Pale Ice Blue', hex: '#CBD8E4', tintRgb: [203, 216, 228] },
  { id: 'sage-mist', label: 'Sage Mist', hex: '#C5D1C4', tintRgb: [197, 209, 196] },
  { id: 'dusty-blush', label: 'Dusty Blush', hex: '#DFC8C6', tintRgb: [223, 200, 198] },
  { id: 'butter-cream', label: 'Butter Cream', hex: '#E8DEC0', tintRgb: [232, 222, 192] },
];

export const DARK_FABRIC_SWATCHES: FabricSwatch[] = [
  { id: 'pitch-black', label: 'Pitch Black', hex: '#191B1F', tintRgb: [25, 27, 31] },
  { id: 'vintage-charcoal', label: 'Vintage Charcoal', hex: '#34383F', tintRgb: [52, 56, 63] },
  { id: 'graphite-slate', label: 'Graphite Slate', hex: '#464C56', tintRgb: [70, 76, 86] },
  { id: 'purple', label: 'Purple', hex: '#6B21A8', tintRgb: [107, 33, 168] },
  { id: 'luminous-blue', label: 'Luminous Blue', hex: '#1A6AE0', tintRgb: [26, 106, 224] },
  { id: 'forest-pine', label: 'Forest Pine', hex: '#22332B', tintRgb: [34, 51, 43] },
  { id: 'military-olive', label: 'Military Olive', hex: '#3A3F2F', tintRgb: [58, 63, 47] },
  { id: 'fiery-red', label: 'Fiery Red', hex: '#D92626', tintRgb: [217, 38, 38] },
  { id: 'espresso-brown', label: 'Espresso Brown', hex: '#382B24', tintRgb: [56, 43, 36] },
  { id: 'aqua-splash-blue', label: 'Aqua Splash Blue', hex: '#12A8C4', tintRgb: [18, 168, 196] },
];

export interface PlacementMeta {
  id: PlacementPreset;
  label: string;
  shortSpec: string;
  approxInches?: number;
}

export const PLACEMENT_META: Record<PlacementPreset, PlacementMeta> = {
  'full-front': { id: 'full-front', label: 'Full Front', shortSpec: 'Full Front' },
  'left-chest': { id: 'left-chest', label: 'Left Chest', shortSpec: 'Left Chest (~4.0″)', approxInches: 4.0 },
  'full-back': { id: 'full-back', label: 'Full Back', shortSpec: 'Full Back (~12.5″)', approxInches: 12.5 },
  'left-sleeve': { id: 'left-sleeve', label: 'Left Sleeve', shortSpec: 'Left Sleeve (~3.5″)', approxInches: 3.5 },
  'right-sleeve': { id: 'right-sleeve', label: 'Right Sleeve', shortSpec: 'Right Sleeve (~3.5″)', approxInches: 3.5 },
  'left-side': { id: 'left-side', label: 'Left Side', shortSpec: 'Left Side Panel (~4.5″)', approxInches: 4.5 },
  'right-side': { id: 'right-side', label: 'Right Side', shortSpec: 'Right Side Panel (~4.5″)', approxInches: 4.5 },
  oversized: { id: 'oversized', label: 'Oversized', shortSpec: 'Oversized Front (~13.5″)', approxInches: 13.5 },
  'cuff-front': { id: 'cuff-front', label: 'Folded Cuff', shortSpec: 'Beanie Cuff (~3.5″)', approxInches: 3.5 },
  'crown-center': { id: 'crown-center', label: 'Upper Crown', shortSpec: 'Beanie Crown (~4.5″)', approxInches: 4.5 },
  'front-panel': { id: 'front-panel', label: 'Front Panel', shortSpec: 'Cap Front (~4.25″)', approxInches: 4.25 },
  'cap-left': { id: 'cap-left', label: 'Left Side', shortSpec: 'Cap Left Side (~2.5″)', approxInches: 2.5 },
  'cap-right': { id: 'cap-right', label: 'Right Side', shortSpec: 'Cap Right Side (~2.5″)', approxInches: 2.5 },
  'cap-back': { id: 'cap-back', label: 'Back', shortSpec: 'Cap Back Arch (~3.25″)', approxInches: 3.25 },
};

export function formatPlacementShortSpec(
  placement: PlacementPreset,
  unit: MeasurementUnit
): string {
  const meta = PLACEMENT_META[placement];
  if (!meta.approxInches) return meta.label;
  if (unit === 'cm') {
    const cm = (meta.approxInches * CM_PER_INCH).toFixed(1);
    return `${meta.label} (~${cm} cm)`;
  }
  return meta.shortSpec;
}

export interface PlacementZone {
  centerX: number; // normalized 0..1
  centerY: number; // normalized 0..1 (center of print box!)
  maxWidth: number; // normalized 0..1 of canvas width
  maxHeight: number; // normalized 0..1 of canvas height
  scaleFactor: number; // multiplier applied to user's widthInches relative to torso
  fixedWidthNorm?: number; // overrides inch-based scaling for compact zones like sleeves/caps
  rotationDeg?: number; // clockwise degrees
  isBackView?: boolean;
  isSleeve?: boolean;
  /** Dedicated studio angle photograph for this placement (back or side-profile view) */
  imageUrl?: string;
  /** Horizontally mirror the blank garment photo (e.g. Right Side from Left Side studio shot) while keeping DTF artwork right-reading */
  flipX?: boolean;
  /** Optional zoom framing box */
  zoomCrop?: { cx: number; cy: number; zoom: number };
}

export interface ApparelSpec {
  id: ApparelType;
  label: string;
  category: 'tops' | 'headwear';
  /** Whether XS–3XL Standard & Oversized sizing applies (true for all tops; false for Beanie & Cap) */
  supportsSizing: boolean;
  /** Optional chest-width offset in inches relative to standard tee cut (e.g. Hoodie runs ~1.5" wider) */
  chestOffsetInches?: number;
  whiteImageUrl: string | null; // null = procedural studio canvas (Beanie)
  blackImageUrl?: string; // optional native black studio blank (T-Shirt)
  torsoWidthNorm: number;
  torsoInches: number;
  placements: PlacementPreset[];
  defaultPlacement: PlacementPreset;
  zones: Partial<Record<PlacementPreset, PlacementZone>>;
  /** Regions to smoothly convert from front details (scoop neck/placket/pocket) into a clean back view */
  backConvert?: {
    neckPatch?: { cx: number; cy: number; rx: number; ry: number; sampleY: number };
    placketPatch?: { x: number; y: number; w: number; h: number; sampleX: number };
    pocketPatch?: { x: number; y: number; w: number; h: number; sampleY: number };
    drawstringPatch?: { x: number; y: number; w: number; h: number; sampleX: number };
  };
}

export const APPAREL_CATALOG: ApparelSpec[] = [
  {
    id: 'tshirt',
    label: 'T-Shirt',
    category: 'tops',
    supportsSizing: true,
    chestOffsetInches: 0,
    whiteImageUrl: apparelImg('tshirt_blank_white_front_1796873979234.webp'),
    torsoWidthNorm: 0.56,
    torsoInches: 20.0,
    placements: ['full-front', 'left-chest', 'full-back', 'left-sleeve', 'right-sleeve', 'oversized'],
    defaultPlacement: 'full-front',
    zones: {
      'full-front': { centerX: 0.5, centerY: 0.455, maxWidth: 0.49, maxHeight: 0.46, scaleFactor: 1.0 },
      'left-chest': { centerX: 0.605, centerY: 0.375, maxWidth: 0.2, maxHeight: 0.16, scaleFactor: 1.0, fixedWidthNorm: 0.145 },
      'full-back': {
        centerX: 0.5,
        centerY: 0.45,
        maxWidth: 0.5,
        maxHeight: 0.48,
        scaleFactor: 1.0,
        isBackView: true,
        imageUrl: apparelImg('apparel_tshirt_back_white_1796877197089.webp'),
      },
      'left-sleeve': {
        centerX: 0.515,
        centerY: 0.325,
        maxWidth: 0.22,
        maxHeight: 0.2,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.185,
        isSleeve: true,
        imageUrl: apparelImg('apparel_tshirt_side_white_1796877445041.webp'),
      },
      'right-sleeve': {
        centerX: 0.485,
        centerY: 0.325,
        maxWidth: 0.22,
        maxHeight: 0.2,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.185,
        isSleeve: true,
        flipX: true,
        imageUrl: apparelImg('apparel_tshirt_side_white_1796877445041.webp'),
      },
      oversized: { centerX: 0.5, centerY: 0.475, maxWidth: 0.52, maxHeight: 0.5, scaleFactor: 1.0 },
    },
    backConvert: {
      neckPatch: { cx: 0.5, cy: 0.228, rx: 0.115, ry: 0.062, sampleY: 0.305 },
    },
  },
  {
    id: 'hoodie',
    label: 'Hoodie',
    category: 'tops',
    supportsSizing: true,
    chestOffsetInches: 1.5,
    whiteImageUrl: apparelImg('apparel_hoodie_white_1796876341888.webp'),
    torsoWidthNorm: 0.52,
    torsoInches: 21.5,
    placements: ['full-front', 'left-chest', 'full-back', 'left-sleeve', 'right-sleeve', 'oversized'],
    defaultPlacement: 'full-front',
    zones: {
      'full-front': { centerX: 0.5, centerY: 0.49, maxWidth: 0.44, maxHeight: 0.27, scaleFactor: 1.0 },
      'left-chest': { centerX: 0.615, centerY: 0.435, maxWidth: 0.17, maxHeight: 0.13, scaleFactor: 1.0, fixedWidthNorm: 0.135 },
      'full-back': {
        centerX: 0.5,
        centerY: 0.58,
        maxWidth: 0.46,
        maxHeight: 0.36,
        scaleFactor: 1.0,
        isBackView: true,
        imageUrl: apparelImg('apparel_hoodie_back_white_1796877184270.webp'),
      },
      'left-sleeve': {
        centerX: 0.515,
        centerY: 0.475,
        maxWidth: 0.2,
        maxHeight: 0.42,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.175,
        isSleeve: true,
        imageUrl: apparelImg('apparel_hoodie_side_white_1796877446487.webp'),
      },
      'right-sleeve': {
        centerX: 0.485,
        centerY: 0.475,
        maxWidth: 0.2,
        maxHeight: 0.42,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.175,
        isSleeve: true,
        flipX: true,
        imageUrl: apparelImg('apparel_hoodie_side_white_1796877446487.webp'),
      },
      oversized: { centerX: 0.5, centerY: 0.495, maxWidth: 0.46, maxHeight: 0.29, scaleFactor: 1.0 },
    },
    backConvert: {
      drawstringPatch: { x: 0.445, y: 0.305, w: 0.115, h: 0.195, sampleX: 0.365 },
      pocketPatch: { x: 0.295, y: 0.615, w: 0.41, h: 0.195, sampleY: 0.555 },
    },
  },
  {
    id: 'long-sleeve',
    label: 'Long-Sleeve',
    category: 'tops',
    supportsSizing: true,
    chestOffsetInches: 0,
    whiteImageUrl: apparelImg('apparel_longsleeve_white_1796876342692.webp'),
    torsoWidthNorm: 0.52,
    torsoInches: 20.0,
    placements: ['full-front', 'left-chest', 'full-back', 'left-sleeve', 'right-sleeve', 'oversized'],
    defaultPlacement: 'full-front',
    zones: {
      'full-front': { centerX: 0.5, centerY: 0.455, maxWidth: 0.46, maxHeight: 0.44, scaleFactor: 1.0 },
      'left-chest': { centerX: 0.6, centerY: 0.375, maxWidth: 0.18, maxHeight: 0.15, scaleFactor: 1.0, fixedWidthNorm: 0.135 },
      'full-back': {
        centerX: 0.5,
        centerY: 0.45,
        maxWidth: 0.47,
        maxHeight: 0.47,
        scaleFactor: 1.0,
        isBackView: true,
        imageUrl: apparelImg('apparel_longsleeve_back_white_1796877184745.webp'),
      },
      'left-sleeve': {
        centerX: 0.51,
        centerY: 0.445,
        maxWidth: 0.2,
        maxHeight: 0.44,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.17,
        isSleeve: true,
        imageUrl: apparelImg('apparel_longsleeve_side_white_1796877447490.webp'),
      },
      'right-sleeve': {
        centerX: 0.49,
        centerY: 0.445,
        maxWidth: 0.2,
        maxHeight: 0.44,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.17,
        isSleeve: true,
        flipX: true,
        imageUrl: apparelImg('apparel_longsleeve_side_white_1796877447490.webp'),
      },
      oversized: { centerX: 0.5, centerY: 0.475, maxWidth: 0.49, maxHeight: 0.49, scaleFactor: 1.0 },
    },
    backConvert: {
      neckPatch: { cx: 0.5, cy: 0.228, rx: 0.115, ry: 0.058, sampleY: 0.305 },
    },
  },
  {
    id: 'sleeveless',
    label: 'Sleeveless',
    category: 'tops',
    supportsSizing: true,
    chestOffsetInches: 0,
    whiteImageUrl: apparelImg('apparel_sleeveless_white_1796876342469.webp'),
    torsoWidthNorm: 0.66,
    torsoInches: 20.5,
    placements: ['full-front', 'left-chest', 'full-back', 'left-side', 'right-side', 'oversized'],
    defaultPlacement: 'full-front',
    zones: {
      'full-front': { centerX: 0.5, centerY: 0.48, maxWidth: 0.54, maxHeight: 0.49, scaleFactor: 1.0 },
      'left-chest': { centerX: 0.61, centerY: 0.37, maxWidth: 0.21, maxHeight: 0.17, scaleFactor: 1.0, fixedWidthNorm: 0.155 },
      'full-back': {
        centerX: 0.5,
        centerY: 0.45,
        maxWidth: 0.55,
        maxHeight: 0.52,
        scaleFactor: 1.0,
        isBackView: true,
        imageUrl: apparelImg('apparel_sleeveless_back_white_1796877187196.webp'),
      },
      'left-side': {
        centerX: 0.505,
        centerY: 0.635,
        maxWidth: 0.36,
        maxHeight: 0.36,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.28,
        isSleeve: true,
        imageUrl: apparelImg('apparel_sleeveless_side_white_1796877449506.webp'),
      },
      'right-side': {
        centerX: 0.495,
        centerY: 0.635,
        maxWidth: 0.36,
        maxHeight: 0.36,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.28,
        isSleeve: true,
        flipX: true,
        imageUrl: apparelImg('apparel_sleeveless_side_white_1796877449506.webp'),
      },
      oversized: { centerX: 0.5, centerY: 0.5, maxWidth: 0.58, maxHeight: 0.54, scaleFactor: 1.0 },
    },
    backConvert: {
      neckPatch: { cx: 0.5, cy: 0.175, rx: 0.14, ry: 0.075, sampleY: 0.275 },
    },
  },
  {
    id: 'basketball-jersey',
    label: 'Basketball Jersey',
    category: 'tops',
    supportsSizing: true,
    chestOffsetInches: 0.5,
    whiteImageUrl: apparelImg('apparel_jersey_white_1796876344817.webp'),
    torsoWidthNorm: 0.66,
    torsoInches: 21.0,
    placements: ['full-front', 'left-chest', 'full-back', 'left-side', 'right-side', 'oversized'],
    defaultPlacement: 'full-front',
    zones: {
      'full-front': { centerX: 0.5, centerY: 0.5, maxWidth: 0.54, maxHeight: 0.48, scaleFactor: 1.0 },
      'left-chest': { centerX: 0.615, centerY: 0.39, maxWidth: 0.2, maxHeight: 0.16, scaleFactor: 1.0, fixedWidthNorm: 0.15 },
      'full-back': {
        centerX: 0.5,
        centerY: 0.45,
        maxWidth: 0.55,
        maxHeight: 0.52,
        scaleFactor: 1.0,
        isBackView: true,
        imageUrl: apparelImg('apparel_jersey_back_white_1796877188305.webp'),
      },
      'left-side': {
        centerX: 0.515,
        centerY: 0.625,
        maxWidth: 0.33,
        maxHeight: 0.38,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.25,
        isSleeve: true,
        imageUrl: apparelImg('apparel_jersey_side_white_1796877450720.webp'),
      },
      'right-side': {
        centerX: 0.485,
        centerY: 0.625,
        maxWidth: 0.33,
        maxHeight: 0.38,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.25,
        isSleeve: true,
        flipX: true,
        imageUrl: apparelImg('apparel_jersey_side_white_1796877450720.webp'),
      },
      oversized: { centerX: 0.5, centerY: 0.515, maxWidth: 0.58, maxHeight: 0.52, scaleFactor: 1.0 },
    },
    backConvert: {
      neckPatch: { cx: 0.5, cy: 0.205, rx: 0.145, ry: 0.095, sampleY: 0.325 },
    },
  },
  {
    id: 'polo',
    label: 'Polo Shirt',
    category: 'tops',
    supportsSizing: true,
    chestOffsetInches: 0,
    whiteImageUrl: apparelImg('apparel_polo_white_1796876344028.webp'),
    torsoWidthNorm: 0.56,
    torsoInches: 20.0,
    placements: ['left-chest', 'full-front', 'full-back', 'left-sleeve', 'right-sleeve'],
    defaultPlacement: 'left-chest',
    zones: {
      'left-chest': { centerX: 0.625, centerY: 0.36, maxWidth: 0.185, maxHeight: 0.15, scaleFactor: 1.0, fixedWidthNorm: 0.135 },
      'full-front': { centerX: 0.5, centerY: 0.53, maxWidth: 0.48, maxHeight: 0.37, scaleFactor: 1.0 },
      'full-back': {
        centerX: 0.5,
        centerY: 0.455,
        maxWidth: 0.49,
        maxHeight: 0.47,
        scaleFactor: 1.0,
        isBackView: true,
        imageUrl: apparelImg('apparel_polo_back_white_1796877189659.webp'),
      },
      'left-sleeve': {
        centerX: 0.525,
        centerY: 0.32,
        maxWidth: 0.22,
        maxHeight: 0.195,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.18,
        isSleeve: true,
        imageUrl: apparelImg('apparel_polo_side_white_1796877448763.webp'),
      },
      'right-sleeve': {
        centerX: 0.475,
        centerY: 0.32,
        maxWidth: 0.22,
        maxHeight: 0.195,
        scaleFactor: 1.0,
        fixedWidthNorm: 0.18,
        isSleeve: true,
        flipX: true,
        imageUrl: apparelImg('apparel_polo_side_white_1796877448763.webp'),
      },
    },
    backConvert: {
      neckPatch: { cx: 0.5, cy: 0.215, rx: 0.115, ry: 0.068, sampleY: 0.41 },
      placketPatch: { x: 0.46, y: 0.25, w: 0.085, h: 0.155, sampleX: 0.375 },
    },
  },
  {
    id: 'beanie',
    label: 'Beanie',
    category: 'headwear',
    supportsSizing: false,
    whiteImageUrl: null, // Procedural photorealistic ribbed knit studio beanie
    torsoWidthNorm: 0.62,
    torsoInches: 8.5,
    placements: ['cuff-front', 'crown-center'],
    defaultPlacement: 'cuff-front',
    zones: {
      'cuff-front': { centerX: 0.5, centerY: 0.665, maxWidth: 0.32, maxHeight: 0.145, scaleFactor: 0.5, fixedWidthNorm: 0.28 },
      'crown-center': { centerX: 0.5, centerY: 0.435, maxWidth: 0.38, maxHeight: 0.2, scaleFactor: 0.6, fixedWidthNorm: 0.34 },
    },
  },
  {
    id: 'cap',
    label: 'Cap',
    category: 'headwear',
    supportsSizing: false,
    whiteImageUrl: apparelImg('apparel_cap_white_1796876345228.webp'),
    torsoWidthNorm: 0.62,
    torsoInches: 7.5,
    placements: ['front-panel', 'cap-left', 'cap-right', 'cap-back'],
    defaultPlacement: 'front-panel',
    zones: {
      'front-panel': {
        centerX: 0.5,
        centerY: 0.465,
        maxWidth: 0.38,
        maxHeight: 0.23,
        scaleFactor: 0.6,
        fixedWidthNorm: 0.35,
      },
      'cap-left': {
        centerX: 0.615,
        centerY: 0.505,
        maxWidth: 0.26,
        maxHeight: 0.17,
        scaleFactor: 0.45,
        fixedWidthNorm: 0.24,
        rotationDeg: 6,
        imageUrl: apparelImg('apparel_cap_left_white_1796876893634.webp'),
      },
      'cap-right': {
        centerX: 0.385,
        centerY: 0.505,
        maxWidth: 0.26,
        maxHeight: 0.17,
        scaleFactor: 0.45,
        fixedWidthNorm: 0.24,
        rotationDeg: -6,
        imageUrl: apparelImg('apparel_cap_right_white_1796876896261.webp'),
      },
      'cap-back': {
        centerX: 0.5,
        centerY: 0.435,
        maxWidth: 0.32,
        maxHeight: 0.15,
        scaleFactor: 0.5,
        fixedWidthNorm: 0.29,
        imageUrl: apparelImg('apparel_cap_back_white_1796876894807.webp'),
      },
    },
  },
];

export interface LoadedApparelTemplate {
  width: number;
  height: number;
  /** Precomputed feathered alpha mask (0..255) isolating garment fabric from the studio backdrop */
  garmentMask: Uint8Array;
  baseData: Uint8ClampedArray;
  sourceCanvas: HTMLCanvasElement;
  sourceTone: 'white' | 'black';
  medianLum: number;
  p10Lum: number;
  p90Lum: number;
}

const templateCache = new Map<string, Promise<LoadedApparelTemplate>>();
const templateInstanceIds = new WeakMap<LoadedApparelTemplate, number>();
let nextTemplateInstanceId = 1;
function getTemplateInstanceId(tpl: LoadedApparelTemplate): number {
  let id = templateInstanceIds.get(tpl);
  if (!id) {
    id = nextTemplateInstanceId++;
    templateInstanceIds.set(tpl, id);
  }
  return id;
}

const garmentBackdropCache = new Map<string, HTMLCanvasElement>();
const MAX_GARMENT_CACHE_ENTRIES = 12;

const mockupTransferProxyCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
function getMockupTransferProxy(
  transfer: HTMLCanvasElement,
  maxDim = 1024
): HTMLCanvasElement {
  const maxSrc = Math.max(transfer.width, transfer.height);
  if (maxSrc <= maxDim) return transfer;
  const cached = mockupTransferProxyCache.get(transfer);
  if (cached) return cached;
  const scale = maxDim / maxSrc;
  const proxy = document.createElement('canvas');
  proxy.width = Math.max(1, Math.round(transfer.width * scale));
  proxy.height = Math.max(1, Math.round(transfer.height * scale));
  const pctx = proxy.getContext('2d');
  if (pctx) {
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(transfer, 0, 0, proxy.width, proxy.height);
  }
  mockupTransferProxyCache.set(transfer, proxy);
  return proxy;
}

function featherMask(mask: Uint8Array, w: number, h: number): Uint8Array {
  const feathered = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        feathered[idx] = mask[idx];
        continue;
      }
      const sum =
        mask[idx - w - 1] +
        mask[idx - w] +
        mask[idx - w + 1] +
        mask[idx - 1] +
        mask[idx] * 2 +
        mask[idx + 1] +
        mask[idx + w - 1] +
        mask[idx + w] +
        mask[idx + w + 1];
      feathered[idx] = Math.round(sum / 10);
    }
  }
  return feathered;
}

function computeGarmentHistogram(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  fallbackMedian: number
): { medianLum: number; p10Lum: number; p90Lum: number } {
  const hist = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 220) continue;
    const o = i * 4;
    const lum = Math.min(
      255,
      Math.max(0, Math.round(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]))
    );
    hist[lum]++;
    count++;
  }

  const pct = (p: number): number => {
    if (count === 0) return fallbackMedian;
    const target = count * p;
    let acc = 0;
    for (let l = 0; l < 256; l++) {
      acc += hist[l];
      if (acc >= target) return l;
    }
    return fallbackMedian;
  };

  return {
    p10Lum: pct(0.1),
    medianLum: Math.max(12, pct(0.5)),
    p90Lum: pct(0.9),
  };
}

/**
 * Generates a studio-lit 900x1200 blank white ribbed knit cuffed Beanie on the
 * exact matte dark slate studio backdrop (#12151C) so all 10 light & 10 dark
 * calibrated cotton colors render with realistic 3D knit texture & lighting.
 */
function buildProceduralBeanieTemplate(): LoadedApparelTemplate {
  const w = 900;
  const h = 1200;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  // Match studio dark matte slate vignette backdrop
  const bgGrad = ctx.createRadialGradient(w * 0.42, h * 0.34, 80, w * 0.5, h * 0.55, h * 0.78);
  bgGrad.addColorStop(0, '#272C36');
  bgGrad.addColorStop(0.55, '#1A1E26');
  bgGrad.addColorStop(1, '#101319');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft studio ground drop shadow beneath beanie
  ctx.save();
  const shadowGrad = ctx.createRadialGradient(w * 0.5, h * 0.79, 40, w * 0.5, h * 0.79, 290);
  shadowGrad.addColorStop(0, 'rgba(0,0,0,0.58)');
  shadowGrad.addColorStop(0.65, 'rgba(0,0,0,0.22)');
  shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.785, 315, 58, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Separate mask canvas for exact beanie silhouette
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true })!;

  const drawCrownPath = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(w * 0.21, h * 0.6);
    g.bezierCurveTo(w * 0.205, h * 0.39, w * 0.31, h * 0.23, w * 0.5, h * 0.228);
    g.bezierCurveTo(w * 0.69, h * 0.23, w * 0.795, h * 0.39, w * 0.79, h * 0.6);
    g.closePath();
  };

  const drawCuffPath = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.moveTo(w * 0.185, h * 0.58);
    g.quadraticCurveTo(w * 0.5, h * 0.555, w * 0.815, h * 0.58);
    g.bezierCurveTo(w * 0.825, h * 0.64, w * 0.82, h * 0.72, w * 0.802, h * 0.768);
    g.quadraticCurveTo(w * 0.5, h * 0.798, w * 0.198, h * 0.768);
    g.bezierCurveTo(w * 0.18, h * 0.72, w * 0.175, h * 0.64, w * 0.185, h * 0.58);
    g.closePath();
  };

  // Fill exact silhouette mask
  mctx.fillStyle = '#ffffff';
  drawCrownPath(mctx);
  mctx.fill();
  drawCuffPath(mctx);
  mctx.fill();

  // 1. Paint Crown Base with realistic 3D cylindrical studio shading
  ctx.save();
  drawCrownPath(ctx);
  ctx.clip();
  const crownGrad = ctx.createLinearGradient(w * 0.2, h * 0.24, w * 0.8, h * 0.58);
  crownGrad.addColorStop(0, '#C8CCD2');
  crownGrad.addColorStop(0.22, '#E9ECEF');
  crownGrad.addColorStop(0.48, '#F4F5F7');
  crownGrad.addColorStop(0.78, '#DCE0E5');
  crownGrad.addColorStop(1, '#B8BDC5');
  ctx.fillStyle = crownGrad;
  ctx.fillRect(0, 0, w, h);

  // Crown vertical ribbed knit grooves converging softly toward the top apex
  const ribCount = 34;
  for (let i = 0; i <= ribCount; i++) {
    const t = i / ribCount;
    const bx = w * (0.205 + t * 0.59);
    const tx = w * (0.5 + (t - 0.5) * 0.22);
    const cpx = w * (0.5 + (t - 0.5) * 0.58);

    ctx.beginPath();
    ctx.moveTo(bx, h * 0.61);
    ctx.quadraticCurveTo(cpx, h * 0.39, tx, h * 0.228);
    ctx.strokeStyle = 'rgba(30, 35, 45, 0.10)';
    ctx.lineWidth = 4.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bx + 3.5, h * 0.61);
    ctx.quadraticCurveTo(cpx + 2.5, h * 0.39, tx + 1, h * 0.228);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  // Subtle top dart seams & soft bottom contact shadow right above cuff lip
  const cuffShadow = ctx.createLinearGradient(0, h * 0.51, 0, h * 0.585);
  cuffShadow.addColorStop(0, 'rgba(20, 24, 32, 0)');
  cuffShadow.addColorStop(1, 'rgba(20, 24, 32, 0.26)');
  ctx.fillStyle = cuffShadow;
  ctx.fillRect(0, h * 0.51, w, h * 0.085);
  ctx.restore();

  // 2. Paint Folded Ribbed Cuff
  ctx.save();
  drawCuffPath(ctx);
  ctx.clip();
  const cuffGrad = ctx.createLinearGradient(w * 0.18, h * 0.64, w * 0.82, h * 0.68);
  cuffGrad.addColorStop(0, '#BEC3CA');
  cuffGrad.addColorStop(0.18, '#E4E7EC');
  cuffGrad.addColorStop(0.48, '#F6F7F9');
  cuffGrad.addColorStop(0.82, '#D8DCE2');
  cuffGrad.addColorStop(1, '#B3B8C0');
  ctx.fillStyle = cuffGrad;
  ctx.fillRect(0, 0, w, h);

  // Top & bottom rounded fold bevel lighting on cuff
  const cuffVert = ctx.createLinearGradient(0, h * 0.56, 0, h * 0.79);
  cuffVert.addColorStop(0, 'rgba(255, 255, 255, 0.38)');
  cuffVert.addColorStop(0.14, 'rgba(255, 255, 255, 0.0)');
  cuffVert.addColorStop(0.82, 'rgba(25, 30, 40, 0.04)');
  cuffVert.addColorStop(1, 'rgba(25, 30, 40, 0.22)');
  ctx.fillStyle = cuffVert;
  ctx.fillRect(0, h * 0.55, w, h * 0.26);

  // Crisp vertical knit ribs across folded cuff
  const cuffRibs = 40;
  for (let i = 0; i <= cuffRibs; i++) {
    const t = i / cuffRibs;
    const rx = w * (0.18 + t * 0.64);
    ctx.fillStyle = 'rgba(28, 34, 44, 0.11)';
    ctx.fillRect(rx, h * 0.55, 3.6, h * 0.26);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fillRect(rx + 3.6, h * 0.55, 2.8, h * 0.26);
  }

  // Subtle horizontal yarn stitch micro-texture
  for (let y = Math.round(h * 0.56); y < Math.round(h * 0.79); y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(25, 30, 40, 0.035)' : 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(w * 0.17, y, w * 0.66, 2);
  }
  ctx.restore();

  // Subtle upper cuff fold crease outline
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.188, h * 0.58);
  ctx.quadraticCurveTo(w * 0.5, h * 0.556, w * 0.812, h * 0.58);
  ctx.strokeStyle = 'rgba(30, 35, 45, 0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Extract fine knit grain & mask
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const maskRaw = mctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);

  // Subtle deterministic cotton-wool micro-grain inside garment only
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const o = i * 4;
      const a = maskRaw[o + 3];
      mask[i] = a;
      if (a > 20) {
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        const grain = ((hash / 255) - 0.5) * 6;
        data[o] = Math.max(0, Math.min(255, Math.round(data[o] + grain)));
        data[o + 1] = Math.max(0, Math.min(255, Math.round(data[o + 1] + grain)));
        data[o + 2] = Math.max(0, Math.min(255, Math.round(data[o + 2] + grain)));
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const feathered = featherMask(mask, w, h);
  const { medianLum, p10Lum, p90Lum } = computeGarmentHistogram(data, feathered, 224);

  return {
    width: w,
    height: h,
    garmentMask: feathered,
    baseData: new Uint8ClampedArray(data),
    sourceCanvas: c,
    sourceTone: 'white',
    medianLum,
    p10Lum,
    p90Lum,
  };
}

export function loadApparelTemplate(
  apparel: ApparelSpec,
  variation: GarmentVariation,
  placement?: PlacementPreset
): Promise<LoadedApparelTemplate> {
  const zone = placement ? apparel.zones[placement] : undefined;
  const overrideUrl = zone?.imageUrl;
  // Use dedicated native black photo for T-Shirt when available and no angle override is active
  const useNativeBlack =
    !overrideUrl && variation === 'black' && Boolean(apparel.blackImageUrl);
  const url = overrideUrl ?? (useNativeBlack ? apparel.blackImageUrl! : apparel.whiteImageUrl);
  const cacheKey = `${apparel.id}:${url ?? 'procedural'}:${useNativeBlack ? 'native-black' : 'white-base'}`;

  const existing = templateCache.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise<LoadedApparelTemplate>((resolve, reject) => {
    if (!url) {
      resolve(buildProceduralBeanieTemplate());
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = 900;
      const h = 1200;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const cornerOffsets = [
        (8 * w + 8) * 4,
        (8 * w + (w - 9)) * 4,
        ((h - 9) * w + 8) * 4,
        ((h - 9) * w + (w - 9)) * 4,
      ];
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      for (const o of cornerOffsets) {
        bgR += data[o];
        bgG += data[o + 1];
        bgB += data[o + 2];
      }
      bgR /= 4;
      bgG /= 4;
      bgB /= 4;

      const total = w * h;
      const mask = new Uint8Array(total);

      if (!useNativeBlack) {
        // Pure white apparel on dark matte slate studio backdrop -> border-connected flood-fill
        // so dark interior folds/collar tags are never punched transparent.
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const isDarkBackdrop = (idx: number): boolean => {
          const o = idx * 4;
          const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
          return lum <= 116;
        };

        const push = (idx: number) => {
          if (!visited[idx] && isDarkBackdrop(idx)) {
            visited[idx] = 1;
            queue[tail++] = idx;
          }
        };

        for (let x = 0; x < w; x++) {
          push(x);
          push((h - 1) * w + x);
        }
        for (let y = 1; y < h - 1; y++) {
          push(y * w);
          push(y * w + (w - 1));
        }

        while (head < tail) {
          const idx = queue[head++];
          const x = idx % w;
          const y = (idx - x) / w;
          if (x > 0) push(idx - 1);
          if (x + 1 < w) push(idx + 1);
          if (y > 0) push(idx - w);
          if (y + 1 < h) push(idx + w);
        }

        for (let i = 0; i < total; i++) {
          if (!visited[i]) {
            mask[i] = 255;
          } else {
            const o = i * 4;
            const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
            mask[i] = lum > 68 ? Math.round(((lum - 68) / 48) * 255) : 0;
          }
        }
      } else {
        // Native matte black T-shirt on cool-slate studio backdrop -> edge-aware BFS flood-fill
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const isOuterBackdropPixel = (idx: number, parentIdx: number): boolean => {
          const x = idx % w;
          const y = (idx - x) / w;
          if (y < h * 0.15 || y > h * 0.855 || x < w * 0.035 || x > w * 0.965) {
            return true;
          }
          const o = idx * 4;
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const coolness = b - r;

          if (coolness < 4 && lum < 64) return false;
          if (parentIdx >= 0) {
            const po = parentIdx * 4;
            const pLum = 0.299 * data[po] + 0.587 * data[po + 1] + 0.114 * data[po + 2];
            if (Math.abs(lum - pLum) > 13 && coolness < 6) return false;
          }
          const distBg = Math.hypot(r - bgR, g - bgG, b - bgB);
          return coolness >= 4 && distBg < 68;
        };

        const push = (idx: number, parentIdx: number) => {
          if (!visited[idx] && isOuterBackdropPixel(idx, parentIdx)) {
            visited[idx] = 1;
            queue[tail++] = idx;
          }
        };

        for (let x = 0; x < w; x++) {
          push(x, -1);
          push((h - 1) * w + x, -1);
        }
        for (let y = 1; y < h - 1; y++) {
          push(y * w, -1);
          push(y * w + (w - 1), -1);
        }

        while (head < tail) {
          const idx = queue[head++];
          const x = idx % w;
          const y = (idx - x) / w;
          if (x > 0) push(idx - 1, idx);
          if (x + 1 < w) push(idx + 1, idx);
          if (y > 0) push(idx - w, idx);
          if (y + 1 < h) push(idx + w, idx);
        }

        for (let i = 0; i < total; i++) {
          mask[i] = visited[i] ? 0 : 255;
        }
      }

      const feathered = featherMask(mask, w, h);
      const { medianLum, p10Lum, p90Lum } = computeGarmentHistogram(
        data,
        feathered,
        useNativeBlack ? 36 : 230
      );

      resolve({
        width: w,
        height: h,
        garmentMask: feathered,
        baseData: new Uint8ClampedArray(data),
        sourceCanvas: c,
        sourceTone: useNativeBlack ? 'black' : 'white',
        medianLum,
        p10Lum,
        p90Lum,
      });
    };
    img.onerror = () => reject(new Error(`Failed to load studio garment template ${url}`));
    img.src = url;
  }).catch((err) => {
    templateCache.delete(cacheKey);
    throw err;
  });

  templateCache.set(cacheKey, promise);
  return promise;
}

/**
 * Seamlessly adapts the front garment photo into a clean Back View when Full Back
 * placement is active: raises the neckline to a clean high back crew collar and blends
 * away front-only details (polo button placket, hoodie kangaroo pocket/drawstrings)
 * using neighboring cotton fabric samples from the dyed garment canvas.
 */
function applyBackViewAdaptation(
  ctx: CanvasRenderingContext2D,
  apparel: ApparelSpec,
  variation: GarmentVariation,
  w: number,
  h: number
): void {
  const cfg = apparel.backConvert;
  if (!cfg) return;

  // Helper: smoothly blend a sampled fabric strip over a front-only feature
  if (cfg.drawstringPatch) {
    const p = cfg.drawstringPatch;
    const x = Math.round(p.x * w);
    const y = Math.round(p.y * h);
    const pw = Math.round(p.w * w);
    const ph = Math.round(p.h * h);
    const sx = Math.round(p.sampleX * w);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 14);
    ctx.clip();
    ctx.filter = 'blur(3px)';
    ctx.drawImage(ctx.canvas, sx, y, pw, ph, x, y, pw, ph);
    ctx.filter = 'none';
    ctx.restore();
  }

  if (cfg.placketPatch) {
    const p = cfg.placketPatch;
    const x = Math.round(p.x * w);
    const y = Math.round(p.y * h);
    const pw = Math.round(p.w * w);
    const ph = Math.round(p.h * h);
    const sx = Math.round(p.sampleX * w);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 12);
    ctx.clip();
    ctx.filter = 'blur(3px)';
    ctx.drawImage(ctx.canvas, sx, y, pw, ph, x, y, pw, ph);
    ctx.filter = 'none';
    ctx.restore();
  }

  if (cfg.pocketPatch) {
    const p = cfg.pocketPatch;
    const x = Math.round(p.x * w);
    const y = Math.round(p.y * h);
    const pw = Math.round(p.w * w);
    const ph = Math.round(p.h * h);
    const sy = Math.round(p.sampleY * h);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 22);
    ctx.clip();
    ctx.filter = 'blur(5px)';
    ctx.drawImage(ctx.canvas, x, sy - ph * 0.45, pw, ph * 0.65, x, y, pw, ph);
    ctx.filter = 'none';
    ctx.restore();
  }

  if (cfg.neckPatch) {
    const n = cfg.neckPatch;
    const cx = n.cx * w;
    const cy = n.cy * h;
    const rx = n.rx * w;
    const ry = n.ry * h;
    const sy = Math.round(n.sampleY * h);

    // Fill the front lower neckline scoop smoothly with torso fabric so it reads as a high back crew neck
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy + ry * 0.22, rx, ry, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.filter = 'blur(4px)';
    ctx.drawImage(
      ctx.canvas,
      Math.round(cx - rx),
      sy,
      Math.round(rx * 2),
      Math.round(ry * 1.4),
      Math.round(cx - rx),
      Math.round(cy - ry * 0.78),
      Math.round(rx * 2),
      Math.round(ry * 2)
    );
    ctx.filter = 'none';
    ctx.restore();

    // Subtle back-collar ribbed seam stitch curve
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy - ry * 0.92, rx * 1.12, Math.PI * 0.22, Math.PI * 0.78);
    ctx.strokeStyle =
      variation === 'white' ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
}

export interface RenderedTransferBounds {
  cx: number;
  cy: number;
  drawW: number;
  drawH: number;
  rotationDeg: number;
  canvasW: number;
  canvasH: number;
  /** Effective offset after constraining transfer within the total mockup canvas */
  effectiveOffsetX: number;
  effectiveOffsetY: number;
  /** Valid offset ranges (in canvas fractions) that keep the transfer inside the total canvas */
  minOffsetX: number;
  maxOffsetX: number;
  minOffsetY: number;
  maxOffsetY: number;
  /** Maximum widthInches before the transfer reaches the full mockup canvas size */
  maxCanvasWidthInches: number;
  /** Maximum customScale before the transfer reaches the full mockup canvas size */
  maxCanvasCustomScale: number;
}

export function getRecommendedPlacementWidthInches(
  apparel: ApparelSpec,
  placement: PlacementPreset,
  sizeSpec: GarmentSizeSpec | null
): number {
  if (!apparel.supportsSizing) {
    if (placement === 'front-panel') return 4.25;
    if (placement === 'cap-left' || placement === 'cap-right') return 2.75;
    if (placement === 'cap-back') return 3.25;
    if (placement === 'cuff-front') return 3.5;
    if (placement === 'crown-center') return 4.25;
    return 4;
  }
  if (placement === 'left-chest') return sizeSpec?.pocketWidthInches ?? 3.75;
  if (placement === 'left-sleeve' || placement === 'right-sleeve') {
    return sizeSpec?.sleeveWidthInches ?? 3.5;
  }
  if (placement === 'left-side' || placement === 'right-side') {
    return sizeSpec?.sidePanelWidthInches ?? 4.75;
  }
  if (placement === 'oversized') {
    return sizeSpec ? Math.min(sizeSpec.chestInches - 2, sizeSpec.printWidthInches + 2) : 13;
  }
  return sizeSpec?.printWidthInches ?? 10;
}

export function renderApparelMockupCanvas(params: {
  target: HTMLCanvasElement;
  apparel: ApparelSpec;
  template: LoadedApparelTemplate;
  variation: GarmentVariation;
  swatch: FabricSwatch;
  transfer: HTMLCanvasElement | null;
  placement: PlacementPreset;
  widthInches: number;
  garmentFit?: GarmentFit;
  garmentSize?: GarmentSize;
  offsetXNorm: number;
  offsetYNorm: number;
  customScale?: number;
  extraRotationDeg?: number;
  flipTransferX?: boolean;
  flipTransferY?: boolean;
  transferOpacity: number; // 0.5 .. 1.0
  fabricBlend: boolean;
  sleeveCloseup: boolean;
  /** Skip heavy CPU dye rebuild and pixel-level fabricBlend readback during active drag/resize gestures */
  fastInteractive?: boolean;
}): RenderedTransferBounds | null {
  const {
    target,
    apparel,
    template,
    variation,
    swatch,
    transfer,
    placement,
    widthInches,
    garmentFit = 'standard',
    garmentSize = 'L',
    offsetXNorm,
    offsetYNorm,
    customScale = 1,
    extraRotationDeg = 0,
    flipTransferX = false,
    flipTransferY = false,
    transferOpacity,
    fabricBlend,
    sleeveCloseup,
    fastInteractive = false,
  } = params;

  const w = template.width;
  const h = template.height;

  const sizeSpec = apparel.supportsSizing
    ? getGarmentSizeSpec(garmentFit, garmentSize)
    : null;
  const scaleX = sizeSpec ? sizeSpec.mockupScaleX : 1.0;
  const scaleY = sizeSpec ? sizeSpec.mockupScaleY : 1.0;
  const shouldTransformGarment =
    Math.abs(scaleX - 1.0) > 0.002 || Math.abs(scaleY - 1.0) > 0.002;

  const zone =
    apparel.zones[placement] ??
    apparel.zones[apparel.defaultPlacement] ??
    Object.values(apparel.zones)[0];

  const directTarget = Boolean(fastInteractive && !(sleeveCloseup && zone?.zoomCrop));
  let work: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;
  if (directTarget) {
    if (target.width !== w || target.height !== h) {
      target.width = w;
      target.height = h;
    }
    work = target;
    ctx = target.getContext('2d')!;
  } else {
    work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    ctx = work.getContext('2d', { willReadFrequently: !fastInteractive })!;
  }
  ctx.clearRect(0, 0, w, h);

  // 1 & 2. Reuse cached dyed/sized/flipped garment backdrop across drag, resize, and rotate frames
  const backdropKey = `${getTemplateInstanceId(template)}|${apparel.id}|${variation}|${swatch.id}|${scaleX.toFixed(3)}|${scaleY.toFixed(3)}|${zone?.flipX ? 1 : 0}|${shouldTransformGarment ? 1 : 0}|${zone?.isBackView && !zone.imageUrl ? 1 : 0}`;
  let cachedBackdrop = garmentBackdropCache.get(backdropKey);
  if (cachedBackdrop) {
    // Refresh LRU order
    garmentBackdropCache.delete(backdropKey);
    garmentBackdropCache.set(backdropKey, cachedBackdrop);
  } else {
    const shouldUseRawNativePhoto =
      (variation === 'white' && swatch.tintRgb === null) ||
      (variation === 'black' && template.sourceTone === 'black' && swatch.id === 'pitch-black');

    const buildGarmentLayer = (transparentBackdrop: boolean): HTMLCanvasElement => {
      const layer = document.createElement('canvas');
      layer.width = w;
      layer.height = h;
      const lctx = layer.getContext('2d', { willReadFrequently: true })!;

      if (!shouldUseRawNativePhoto && swatch.tintRgb) {
        const outImg = lctx.createImageData(w, h);
        const out = outImg.data;
        const base = template.baseData;
        const mask = template.garmentMask;
        const [tr, tg, tb] = swatch.tintRgb;
        const medianLum = template.medianLum;
        const lumSpread = Math.max(16, (template.p90Lum - template.p10Lum) * 0.62);

        for (let i = 0; i < w * h; i++) {
          const o = i * 4;
          const m = mask[i] / 255;
          if (m <= 0.01) {
            if (transparentBackdrop) {
              out[o + 3] = 0;
            } else {
              out[o] = base[o];
              out[o + 1] = base[o + 1];
              out[o + 2] = base[o + 2];
              out[o + 3] = 255;
            }
          } else {
            const r = base[o];
            const g = base[o + 1];
            const b = base[o + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;

            let nr: number;
            let ng: number;
            let nb: number;

            if (variation === 'white') {
              const rel = Math.max(0.72, Math.min(1.06, lum / medianLum));
              const shade = Math.min(1.0, rel);
              const sheen = Math.max(0, rel - 1.0) * 85;
              nr = Math.min(255, tr * shade + sheen);
              ng = Math.min(255, tg * shade + sheen);
              nb = Math.min(255, tb * shade + sheen);
            } else {
              const delta = Math.max(-1.25, Math.min(1.15, (lum - medianLum) / lumSpread));
              if (delta < 0) {
                const shade = Math.max(0.56, 1 + delta * 0.32);
                nr = tr * shade;
                ng = tg * shade;
                nb = tb * shade;
              } else {
                const shade = 1 + delta * 0.08;
                const neutralSheen = delta * 9.5;
                nr = Math.min(255, tr * shade + neutralSheen);
                ng = Math.min(255, tg * shade + neutralSheen);
                nb = Math.min(255, tb * shade + neutralSheen);
              }
            }

            if (transparentBackdrop) {
              out[o] = Math.round(nr);
              out[o + 1] = Math.round(ng);
              out[o + 2] = Math.round(nb);
              out[o + 3] = mask[i];
            } else {
              const bgBlendR = variation === 'black' && m < 0.99 ? Math.min(r, 34) : r;
              const bgBlendG = variation === 'black' && m < 0.99 ? Math.min(g, 38) : g;
              const bgBlendB = variation === 'black' && m < 0.99 ? Math.min(b, 46) : b;
              out[o] = Math.round(bgBlendR * (1 - m) + nr * m);
              out[o + 1] = Math.round(bgBlendG * (1 - m) + ng * m);
              out[o + 2] = Math.round(bgBlendB * (1 - m) + nb * m);
              out[o + 3] = 255;
            }
          }
        }
        lctx.putImageData(outImg, 0, 0);
      } else if (transparentBackdrop) {
        const outImg = lctx.createImageData(w, h);
        const out = outImg.data;
        const base = template.baseData;
        const mask = template.garmentMask;
        for (let i = 0; i < w * h; i++) {
          const o = i * 4;
          out[o] = base[o];
          out[o + 1] = base[o + 1];
          out[o + 2] = base[o + 2];
          out[o + 3] = mask[i];
        }
        lctx.putImageData(outImg, 0, 0);
      } else {
        lctx.drawImage(template.sourceCanvas, 0, 0, w, h);
      }

      return layer;
    };

    cachedBackdrop = document.createElement('canvas');
    cachedBackdrop.width = w;
    cachedBackdrop.height = h;
    const bctx = cachedBackdrop.getContext('2d')!;

    if (shouldTransformGarment) {
      const bgGrad = bctx.createRadialGradient(
        w * 0.42,
        h * 0.32,
        80,
        w * 0.5,
        h * 0.52,
        h * 0.8
      );
      bgGrad.addColorStop(0, '#252A34');
      bgGrad.addColorStop(0.55, '#191D25');
      bgGrad.addColorStop(1, '#101319');
      bctx.fillStyle = bgGrad;
      bctx.fillRect(0, 0, w, h);

      const isolatedGarment = buildGarmentLayer(true);
      bctx.save();
      bctx.translate(w / 2, h / 2);
      bctx.scale((zone?.flipX ? -1 : 1) * scaleX, scaleY);
      bctx.imageSmoothingEnabled = true;
      bctx.imageSmoothingQuality = 'high';
      bctx.drawImage(isolatedGarment, -w / 2, -h / 2);
      bctx.restore();
    } else {
      const flatGarment = buildGarmentLayer(false);
      if (zone?.flipX) {
        bctx.save();
        bctx.translate(w, 0);
        bctx.scale(-1, 1);
        bctx.drawImage(flatGarment, 0, 0);
        bctx.restore();
      } else {
        bctx.drawImage(flatGarment, 0, 0);
      }
    }

    if (zone?.isBackView && !zone.imageUrl) {
      applyBackViewAdaptation(bctx, apparel, variation, w, h);
    }

    garmentBackdropCache.set(backdropKey, cachedBackdrop);
    while (garmentBackdropCache.size > MAX_GARMENT_CACHE_ENTRIES) {
      const oldestKey = garmentBackdropCache.keys().next().value;
      if (!oldestKey) break;
      const evicted = garmentBackdropCache.get(oldestKey);
      garmentBackdropCache.delete(oldestKey);
      if (evicted) {
        evicted.width = 0;
        evicted.height = 0;
      }
    }
  }

  ctx.drawImage(cachedBackdrop, 0, 0);

  let renderedBounds: RenderedTransferBounds | null = null;

  // 3. Composite the live DTF transfer scaled accurately to the selected garment size & 300 DPI width
  const safeCustomScale = Number.isFinite(customScale) && customScale > 0 ? customScale : 1;
  const safeWidthInches = Number.isFinite(widthInches) && widthInches > 0 ? widthInches : 10;
  if (transfer && transfer.width > 0 && transfer.height > 0 && zone) {
    const effectiveChestInches = sizeSpec
      ? sizeSpec.chestInches + (apparel.chestOffsetInches ?? 0)
      : apparel.torsoInches;
    const torsoWidthPx = w * apparel.torsoWidthNorm * scaleX;
    const pxPerInch = torsoWidthPx / Math.max(1, effectiveChestInches);
    const aspect = transfer.width / transfer.height;

    let pxPerWidthInchAtScale1: number;
    if (sizeSpec) {
      if (placement === 'left-chest') {
        pxPerWidthInchAtScale1 = pxPerInch;
      } else if (placement === 'left-sleeve' || placement === 'right-sleeve') {
        pxPerWidthInchAtScale1 =
          (((zone.fixedWidthNorm ?? 0.18) * w * scaleX) / 3.75) * (20.0 / effectiveChestInches);
      } else if (placement === 'left-side' || placement === 'right-side') {
        pxPerWidthInchAtScale1 =
          (((zone.fixedWidthNorm ?? 0.26) * w * scaleX) / 4.75) * (20.0 / effectiveChestInches);
      } else {
        pxPerWidthInchAtScale1 = zone.scaleFactor * pxPerInch;
      }
    } else {
      pxPerWidthInchAtScale1 = pxPerInch;
    }

    const pxPerWidthInch = Math.max(0.001, pxPerWidthInchAtScale1 * safeCustomScale);
    let drawW = Math.round(safeWidthInches * pxPerWidthInch);
    const maxFitW = Math.min(w, h * aspect);
    const maxCanvasWidthInches = Math.max(0.5, maxFitW / pxPerWidthInch);
    const maxCanvasCustomScale = Math.max(
      1,
      maxFitW / Math.max(1, safeWidthInches * Math.max(0.001, pxPerWidthInchAtScale1))
    );

    // Constrain design size only to the total mockup canvas dimensions (not the apparel template)
    const maxW = w;
    const maxH = h;
    drawW = Math.max(32, Math.min(maxW, drawW));
    let drawH = Math.max(1, Math.round(drawW / aspect));
    if (drawH > maxH) {
      drawH = Math.max(1, maxH);
      drawW = Math.max(24, Math.round(drawH * aspect));
    }

    const scaledCenterX = 0.5 + (zone.centerX - 0.5) * scaleX;
    const scaledCenterY = 0.5 + (zone.centerY - 0.5) * scaleY;
    const halfW = drawW / 2;
    const halfH = drawH / 2;
    const minCx = Math.min(w / 2, halfW);
    const maxCx = Math.max(w / 2, w - halfW);
    const minCy = Math.min(h / 2, halfH);
    const maxCy = Math.max(h / 2, h - halfH);

    const rawCx = scaledCenterX * w + offsetXNorm * w;
    const rawCy = scaledCenterY * h + offsetYNorm * h;
    const cx = Math.round(Math.max(minCx, Math.min(maxCx, rawCx)));
    const cy = Math.round(Math.max(minCy, Math.min(maxCy, rawCy)));
    const drawX = Math.round(cx - drawW / 2);
    const drawY = Math.round(cy - drawH / 2);
    const totalRotationDeg = (zone.rotationDeg ?? 0) + extraRotationDeg;

    const minOffsetX = minCx / w - scaledCenterX;
    const maxOffsetX = maxCx / w - scaledCenterX;
    const minOffsetY = minCy / h - scaledCenterY;
    const maxOffsetY = maxCy / h - scaledCenterY;
    const effectiveOffsetX = cx / w - scaledCenterX;
    const effectiveOffsetY = cy / h - scaledCenterY;

    renderedBounds = {
      cx,
      cy,
      drawW,
      drawH,
      rotationDeg: totalRotationDeg,
      canvasW: w,
      canvasH: h,
      effectiveOffsetX,
      effectiveOffsetY,
      minOffsetX,
      maxOffsetX,
      minOffsetY,
      maxOffsetY,
      maxCanvasWidthInches,
      maxCanvasCustomScale,
    };

    // Fast GPU-direct path during active drag/resize/rotate gestures (skips offscreen allocation & CPU readback)
    const renderTransfer = getMockupTransferProxy(transfer);
    if (fastInteractive) {
      ctx.save();
      ctx.globalAlpha = transferOpacity;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.translate(cx, cy);
      if (Math.abs(totalRotationDeg) > 0.01) {
        ctx.rotate((totalRotationDeg * Math.PI) / 180);
      }
      if (flipTransferX || flipTransferY) {
        ctx.scale(flipTransferX ? -1 : 1, flipTransferY ? -1 : 1);
      }
      ctx.drawImage(renderTransfer, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    } else {
      // Prepare scaled (and optionally flipped) transfer canvas
      const transferLayer = document.createElement('canvas');
      transferLayer.width = drawW;
      transferLayer.height = drawH;
      const tctx = transferLayer.getContext('2d', { willReadFrequently: true })!;
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      if (flipTransferX || flipTransferY) {
        tctx.save();
        tctx.translate(flipTransferX ? drawW : 0, flipTransferY ? drawH : 0);
        tctx.scale(flipTransferX ? -1 : 1, flipTransferY ? -1 : 1);
        tctx.drawImage(renderTransfer, 0, 0, drawW, drawH);
        tctx.restore();
      } else {
        tctx.drawImage(renderTransfer, 0, 0, drawW, drawH);
      }

      // Apply restrained cotton fold lighting modulation when unrotated
      if (fabricBlend && Math.abs(totalRotationDeg) < 0.5) {
        const ix0 = Math.max(0, drawX);
        const iy0 = Math.max(0, drawY);
        const ix1 = Math.min(w, drawX + drawW);
        const iy1 = Math.min(h, drawY + drawH);
        const pw = ix1 - ix0;
        const ph = iy1 - iy0;

        if (pw > 0 && ph > 0) {
          const shirtPatch = ctx.getImageData(ix0, iy0, pw, ph);
          const tImg = tctx.getImageData(0, 0, drawW, drawH);
          const td = tImg.data;
          const sd = shirtPatch.data;

          let sumLum = 0;
          const patchPixels = pw * ph;
          for (let i = 0; i < patchPixels; i++) {
            const o = i * 4;
            sumLum += 0.299 * sd[o] + 0.587 * sd[o + 1] + 0.114 * sd[o + 2];
          }
          const meanLum = Math.max(12, sumLum / Math.max(1, patchPixels));
          const sxOffset = ix0 - drawX;
          const syOffset = iy0 - drawY;

          for (let y = 0; y < ph; y++) {
            for (let x = 0; x < pw; x++) {
              const tx = x + sxOffset;
              const ty = y + syOffset;
              if (tx < 0 || tx >= drawW || ty < 0 || ty >= drawH) continue;
              const to = (ty * drawW + tx) * 4;
              if (td[to + 3] === 0) continue;

              const so = (y * pw + x) * 4;
              const sLum = 0.299 * sd[so] + 0.587 * sd[so + 1] + 0.114 * sd[so + 2];
              const rel = sLum / meanLum;
              const lightingFactor =
                variation === 'white'
                  ? 0.9 + 0.11 * Math.max(0.75, Math.min(1.12, rel))
                  : 0.91 + 0.1 * Math.max(0.65, Math.min(1.22, rel));

              td[to] = Math.max(0, Math.min(255, Math.round(td[to] * lightingFactor)));
              td[to + 1] = Math.max(0, Math.min(255, Math.round(td[to + 1] * lightingFactor)));
              td[to + 2] = Math.max(0, Math.min(255, Math.round(td[to + 2] * lightingFactor)));
            }
          }
          tctx.putImageData(tImg, 0, 0);
        }
      }

      ctx.save();
      ctx.globalAlpha = transferOpacity;
      if (Math.abs(totalRotationDeg) > 0.01) {
        ctx.translate(cx, cy);
        ctx.rotate((totalRotationDeg * Math.PI) / 180);
        ctx.drawImage(transferLayer, -drawW / 2, -drawH / 2);
      } else {
        ctx.drawImage(transferLayer, drawX, drawY);
      }
      ctx.restore();
    }
  }

  // 4. Present either Full Garment or 2.3x Sleeve Close-Up onto the visible target canvas
  if (!directTarget) {
    if (target.width !== w || target.height !== h) {
      target.width = w;
      target.height = h;
    }
    const destCtx = target.getContext('2d')!;
    destCtx.clearRect(0, 0, w, h);

    if (sleeveCloseup && zone?.zoomCrop) {
      const { cx, cy, zoom } = zone.zoomCrop;
      const cropW = Math.round(w / zoom);
      const cropH = Math.round(h / zoom);
      const sx = Math.max(0, Math.min(w - cropW, Math.round(cx * w - cropW / 2)));
      const sy = Math.max(0, Math.min(h - cropH, Math.round(cy * h - cropH / 2)));
      destCtx.imageSmoothingEnabled = true;
      destCtx.imageSmoothingQuality = 'high';
      destCtx.drawImage(work, sx, sy, cropW, cropH, 0, 0, w, h);

      if (renderedBounds) {
        renderedBounds = {
          ...renderedBounds,
          cx: ((renderedBounds.cx - sx) / cropW) * w,
          cy: ((renderedBounds.cy - sy) / cropH) * h,
          drawW: (renderedBounds.drawW / cropW) * w,
          drawH: (renderedBounds.drawH / cropH) * h,
        };
      }
    } else {
      destCtx.drawImage(work, 0, 0);
    }
  } else if (sleeveCloseup && zone?.zoomCrop && renderedBounds) {
    const { cx, cy, zoom } = zone.zoomCrop;
    const cropW = Math.round(w / zoom);
    const cropH = Math.round(h / zoom);
    const sx = Math.max(0, Math.min(w - cropW, Math.round(cx * w - cropW / 2)));
    const sy = Math.max(0, Math.min(h - cropH, Math.round(cy * h - cropH / 2)));
    renderedBounds = {
      ...renderedBounds,
      cx: ((renderedBounds.cx - sx) / cropW) * w,
      cy: ((renderedBounds.cy - sy) / cropH) * h,
      drawW: (renderedBounds.drawW / cropW) * w,
      drawH: (renderedBounds.drawH / cropH) * h,
    };
  }

  return renderedBounds;
}
