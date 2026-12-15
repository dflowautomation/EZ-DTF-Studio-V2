import type {
  DesignMark,
  EraserStroke,
  ManualHalftoneCoverage,
  PrepToolId,
  RecolorBrushStroke,
  SelectionMode,
  SelectionRegion,
  StrayIsland,
} from './types';

export interface HoverRgbInfo {
  before: [number, number, number] | null;
  after: [number, number, number] | null;
}

export interface PrepInteractiveState {
  activeTool: PrepToolId | null;
  /** Optional live preview canvas that replaces the Studio display while tuning a tool */
  previewCanvas: HTMLCanvasElement | null;
  /** Show original source side-by-side / hold-to-compare when Compare checkbox is toggled */
  compareOriginal: boolean;
  /** Normalized selection region drawn on the Studio canvas */
  selectionMode: SelectionMode;
  selectionRegion: SelectionRegion | null;
  /** Manual crop box (normalized 0..1) */
  cropActive: boolean;
  cropRect: { x: number; y: number; w: number; h: number };
  /** Eraser interactive drawing */
  eraserActive: boolean;
  eraserMode: 'design' | 'halftones' | 'border';
  eraserBrushType: 'circle' | 'square' | 'soft' | 'pick-color' | 'pick-area';
  eraserSizePx: number;
  eraserStrokes: EraserStroke[];
  eraserColorRgb: [number, number, number] | null;
  eraserColorHex: string;
  eraserColorTolerance: number;
  eraserColorSeed: { x: number; y: number } | null;
  /** Eyedropper / Click-to-pick mode (for Remove By Color, Recolor Eyedropper, Recolor By Click, Add Halftone, Eraser Pick Color) */
  clickPickPurpose:
    | 'none'
    | 'bg-color'
    | 'recolor-pick'
    | 'recolor-click'
    | 'halftone-color'
    | 'eraser-color';
  /** Add Halftone interactive mode & brush/color draft */
  addHalftoneMode: 'color' | 'area' | 'brush';
  addHalftoneCoverage: ManualHalftoneCoverage;
  addHalftoneEdgeWidthPct: number;
  addHalftoneColorRgb: [number, number, number] | null;
  addHalftoneColorHex: string;
  addHalftoneTolerance: number;
  addHalftoneSeed: { x: number; y: number } | null;
  addHalftoneBrushActive: boolean;
  addHalftoneBrushType: 'circle' | 'square' | 'soft';
  addHalftoneBrushSizePx: number;
  addHalftoneStrokes: EraserStroke[];
  /** Recolor brush interactive drawing */
  recolorBrushActive: boolean;
  recolorBrushColor: string;
  recolorBrushSizePx: number;
  recolorBrushMode: 'anything' | 'pixels' | 'layer-behind';
  recolorStrokes: RecolorBrushStroke[];
  /** Stray pixel islands overlay */
  strayIslands: StrayIsland[];
  strayRemoveIds: Set<number>;
  strayBrushMode: 'toggle' | 'eraser' | 'square' | 'circle' | 'custom';
  /** Marks overlay */
  marks: DesignMark[];
  selectedMarkId: string | null;
  /** Move Element offset (normalized dx, dy) */
  moveElementActive: boolean;
  moveOffset: { dx: number; dy: number };
  /** Levels live hover RGB readout */
  levelsHoverRgb: HoverRgbInfo;
}

export function createInitialPrepInteractiveState(): PrepInteractiveState {
  return {
    activeTool: null,
    previewCanvas: null,
    compareOriginal: false,
    selectionMode: 'entire',
    selectionRegion: null,
    cropActive: false,
    cropRect: { x: 0.06, y: 0.06, w: 0.88, h: 0.88 },
    eraserActive: false,
    eraserMode: 'design',
    eraserBrushType: 'circle',
    eraserSizePx: 28,
    eraserStrokes: [],
    eraserColorRgb: null,
    eraserColorHex: '#000000',
    eraserColorTolerance: 32,
    eraserColorSeed: null,
    clickPickPurpose: 'none',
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
    recolorBrushActive: false,
    recolorBrushColor: '#FFFFFF',
    recolorBrushSizePx: 26,
    recolorBrushMode: 'anything',
    recolorStrokes: [],
    strayIslands: [],
    strayRemoveIds: new Set<number>(),
    strayBrushMode: 'toggle',
    marks: [],
    selectedMarkId: null,
    moveElementActive: false,
    moveOffset: { dx: 0, dy: 0 },
    levelsHoverRgb: { before: null, after: null },
  };
}

export const INITIAL_PREP_INTERACTIVE_STATE: PrepInteractiveState =
  createInitialPrepInteractiveState();

export const CANVAS_BG_SWATCHES: Array<{
  id: 'transparency' | 'white' | 'black' | 'red' | 'royal' | 'green' | 'grey' | 'gold';
  label: string;
  hex: string | null;
}> = [
    { id: 'transparency', label: 'Transparency checkerboard', hex: null },
    { id: 'white', label: 'White preview background', hex: '#FFFFFF' },
    { id: 'black', label: 'Black preview background', hex: '#0B0D12' },
    { id: 'red', label: 'Crimson red preview background', hex: '#C81E32' },
    { id: 'royal', label: 'Royal blue preview background', hex: '#0C44A8' },
    { id: 'green', label: 'Forest green preview background', hex: '#3D7A52' },
    { id: 'grey', label: 'Heather grey preview background', hex: '#8B9099' },
    { id: 'gold', label: 'Athletic gold preview background', hex: '#F59E0B' },
  ];
