import { writePsd, type Psd, type Layer } from 'ag-psd';
import JSZip from 'jszip';
import { renderDtfTransfer } from './dtfEngine';
import { canvasToPngBlobAtDpi } from './pngDpi';
import type {
  DesignAsset,
  DtfRenderResult,
  GarmentVariation,
  HalftoneSettings,
  LayerOverride,
} from './types';

function sanitizePathSegment(value: string, fallback = 'export'): string {
  const cleaned = value
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/[\x00-\x1f<>:"|?*]/g, '_')
    .replace(/[^a-z0-9._-]/gi, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function releaseDtfResult(result: DtfRenderResult): void {
  result.compositeCanvas.width = 0;
  result.compositeCanvas.height = 0;
  result.underbaseCanvas.width = 0;
  result.underbaseCanvas.height = 0;
  result.croppedOriginalCanvas.width = 0;
  result.croppedOriginalCanvas.height = 0;
  for (const layer of result.layers) {
    layer.canvas.width = 0;
    layer.canvas.height = 0;
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function variationSlug(variation: GarmentVariation): string {
  return variation === 'white' ? 'WhiteShirt' : 'BlackShirt';
}

function buildPsdBlob(result: DtfRenderResult, dpi = 300): Blob {
  const width = result.compositeCanvas.width;
  const height = result.compositeCanvas.height;

  const children: Layer[] = result.layers.map((layer) => ({
    name: layer.name,
    hidden: !layer.visible,
    opacity: Math.max(0, Math.min(1, layer.opacity / 100)),
    left: 0,
    top: 0,
    canvas: layer.canvas,
  }));

  const psd: Psd = {
    width,
    height,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3, // RGB
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
    canvas: result.compositeCanvas,
    children,
  };

  const buffer = writePsd(psd);
  return new Blob([buffer], { type: 'application/octet-stream' });
}

function buildSpecSheetText(params: {
  design: DesignAsset;
  widthInches: number;
  heightInches: number;
  exportWidthPx: number;
  exportHeightPx: number;
  dpi: number;
  settings: HalftoneSettings;
  whiteResult?: DtfRenderResult;
  blackResult?: DtfRenderResult;
}): string {
  const {
    design,
    widthInches,
    heightInches,
    exportWidthPx,
    exportHeightPx,
    dpi,
    settings,
    whiteResult,
    blackResult,
  } = params;

  const lines = [
    '================================================================',
    'EZ DTF STUDIO TRANSFER PRODUCTION SPECIFICATION',
    '================================================================',
    '',
    `Artwork Title       : ${design.name}`,
    `Physical Print Size : ${widthInches.toFixed(2)}" W x ${heightInches.toFixed(2)}" H`,
    `Pixel Dimensions    : ${exportWidthPx} x ${exportHeightPx} px`,
    `Resolution Metadata : ${dpi} DPI (Embedded PNG pHYs ${Math.round(dpi / 0.0254)} px/m & PSD ${dpi} PPI)`,
    `Transparency        : 100% Alpha Preserved (Background Knocked Out)`,
    `Hard DTF Alpha      : ${settings.hardAlphaDTF ? 'Enabled (Zero semi-transparent adhesive halos)' : 'Soft anti-aliased'}`,
    '',
    'HALFTONE SOFT-HAND SETTINGS',
    '----------------------------------------------------------------',
    `Halftone Enabled    : ${settings.enabled ? 'Yes' : 'No'}`,
    `Screen Frequency    : ${settings.lpi} LPI at actual size`,
    `Screen Angle        : ${settings.angle} deg`,
    `Dot Geometry        : ${settings.dotShape}`,
    `Darkness Threshold  : ${settings.darkThreshold}%`,
    `Softness Ventilation: ${settings.softnessVentilation}% open fabric breathability`,
    `Fine Edge Protection: ${settings.protectFineEdges ? 'Active (crisp outlines & small text)' : 'Off'}`,
    '',
  ];

  if (whiteResult) {
    lines.push(
      'WHITE SHIRT VARIATION',
      '----------------------------------------------------------------',
      `Total Ink Coverage  : ${whiteResult.metrics.totalInkPercent.toFixed(1)}% of canvas`,
      `Breathable Fabric   : ${whiteResult.metrics.openFabricPercent.toFixed(1)}% open inside artwork bounds`,
      'Preserved Layers    :',
      ...whiteResult.layers.map(
        (l, idx) =>
          `  ${idx + 1}. ${l.name} [${l.visible ? 'Visible' : 'Hidden'}, ${l.opacity}% opacity${l.hasHalftone ? ', Halftoned' : ''}]`
      ),
      ''
    );
  }

  if (blackResult) {
    lines.push(
      'BLACK SHIRT VARIATION',
      '----------------------------------------------------------------',
      `Total Ink Coverage  : ${blackResult.metrics.totalInkPercent.toFixed(1)}% of canvas`,
      `Breathable Fabric   : ${blackResult.metrics.openFabricPercent.toFixed(1)}% open inside artwork bounds`,
      'Preserved Layers    :',
      ...blackResult.layers.map(
        (l, idx) =>
          `  ${idx + 1}. ${l.name} [${l.visible ? 'Visible' : 'Hidden'}, ${l.opacity}% opacity${l.hasHalftone ? ', Halftoned' : ''}]`
      ),
      ''
    );
  }

  lines.push(
    'RECOMMENDED DTF RIP & HEAT PRESS SETTINGS',
    '----------------------------------------------------------------',
    '- RIP Color Profile : Standard CMYK + White Underbase (1-2px choke)',
    '- Print Orientation : Mirror horizontally in RIP before printing to PET film',
    '- Press Temperature : 300 F - 320 F (149 C - 160 C)',
    '- Dwell Time        : 12 - 15 seconds, medium-firm pressure (40-50 PSI)',
    '- Peel Method       : Cold peel (or per film manufacturer spec), 5s parchment repress',
    ''
  );

  return lines.join('\n');
}

export async function exportCompositePng300Dpi(params: {
  design: DesignAsset;
  variation: GarmentVariation;
  settings: HalftoneSettings;
  widthInches: number;
  layerOverrides: Record<string, LayerOverride>;
  onProgress?: (label: string) => void;
}): Promise<void> {
  params.onProgress?.('Rendering 300 DPI master canvas...');
  const result = await renderDtfTransfer({
    design: params.design,
    variation: params.variation,
    settings: params.settings,
    widthInches: params.widthInches,
    dpi: 300,
    layerOverrides: params.layerOverrides,
    skipUnderbase: true,
  });

  try {
    params.onProgress?.('Embedding 300 DPI PNG metadata...');
    const blob = await canvasToPngBlobAtDpi(result.compositeCanvas, 300);
    const wLabel = params.widthInches.toFixed(1).replace('.', 'p');
    const safeSlug = sanitizePathSegment(params.design.fileSlug, 'design');
    const filename = `${safeSlug}_${variationSlug(params.variation)}_${wLabel}in_300DPI.png`;
    triggerDownload(blob, filename);
  } finally {
    releaseDtfResult(result);
  }
}

export async function exportLayeredPsd300Dpi(params: {
  design: DesignAsset;
  variation: GarmentVariation;
  settings: HalftoneSettings;
  widthInches: number;
  layerOverrides: Record<string, LayerOverride>;
  onProgress?: (label: string) => void;
}): Promise<void> {
  params.onProgress?.('Rendering all separated 300 DPI layers...');
  const result = await renderDtfTransfer({
    design: params.design,
    variation: params.variation,
    settings: params.settings,
    widthInches: params.widthInches,
    dpi: 300,
    layerOverrides: params.layerOverrides,
    skipUnderbase: true,
  });

  try {
    params.onProgress?.('Packaging multi-layer 300 DPI PSD...');
    const blob = buildPsdBlob(result, 300);
    const wLabel = params.widthInches.toFixed(1).replace('.', 'p');
    const safeSlug = sanitizePathSegment(params.design.fileSlug, 'design');
    const filename = `${safeSlug}_${variationSlug(params.variation)}_${wLabel}in_300DPI_Layered.psd`;
    triggerDownload(blob, filename);
  } finally {
    releaseDtfResult(result);
  }
}

export async function exportSingleLayerPng300Dpi(params: {
  design: DesignAsset;
  variation: GarmentVariation;
  settings: HalftoneSettings;
  widthInches: number;
  layerId: string;
  layerOverrides: Record<string, LayerOverride>;
  onProgress?: (label: string) => void;
}): Promise<void> {
  params.onProgress?.('Rendering isolated 300 DPI layer...');
  const result = await renderDtfTransfer({
    design: params.design,
    variation: params.variation,
    settings: params.settings,
    widthInches: params.widthInches,
    dpi: 300,
    layerOverrides: params.layerOverrides,
    skipUnderbase: true,
  });

  try {
    const target = result.layers.find((l) => l.id === params.layerId);
    if (!target) {
      throw new Error(`Layer "${params.layerId}" was not found in rendered transfer.`);
    }

    params.onProgress?.('Encoding 300 DPI transparent layer PNG...');
    const blob = await canvasToPngBlobAtDpi(target.canvas, 300);
    const safeSlug = sanitizePathSegment(params.design.fileSlug, 'design');
    const safeLayerSlug = sanitizePathSegment(target.id, 'layer');
    const filename = `${safeSlug}_${variationSlug(params.variation)}_Layer_${safeLayerSlug}_300DPI.png`;
    triggerDownload(blob, filename);
  } finally {
    releaseDtfResult(result);
  }
}

/**
 * Exports a complete DTF production ZIP bundle for one design (both White Shirt & Black Shirt
 * variations: 300 DPI transparent composite PNGs, 300 DPI multi-layer PSDs, all individual
 * transparent layer PNGs, and a DTF Print Spec Sheet).
 */
export async function exportDesignBundleZip(params: {
  design: DesignAsset;
  settings: HalftoneSettings;
  widthInches: number;
  whiteOverrides: Record<string, LayerOverride>;
  blackOverrides: Record<string, LayerOverride>;
  onProgress?: (label: string) => void;
}): Promise<void> {
  const zip = new JSZip();
  const safeSlug = sanitizePathSegment(params.design.fileSlug, 'design');
  const root = zip.folder(`${safeSlug}_DTF_300DPI`)!;

  params.onProgress?.('Rendering White Shirt variation at 300 DPI...');
  const whiteResult = await renderDtfTransfer({
    design: params.design,
    variation: 'white',
    settings: params.settings,
    widthInches: params.widthInches,
    dpi: 300,
    layerOverrides: params.whiteOverrides,
    skipUnderbase: true,
  });

  try {
    params.onProgress?.('Encoding White Shirt PNG, PSD & transparent layers...');
    const whitePng = await canvasToPngBlobAtDpi(whiteResult.compositeCanvas, 300);
    const whitePsd = buildPsdBlob(whiteResult, 300);
    root.file(`${safeSlug}_WhiteShirt_300DPI.png`, whitePng);
    root.file(`${safeSlug}_WhiteShirt_300DPI_Layered.psd`, whitePsd);

    const whiteLayersFolder = root.folder('WhiteShirt_Layers_300DPI')!;
    for (let i = 0; i < whiteResult.layers.length; i++) {
      const layer = whiteResult.layers[i];
      const layerBlob = await canvasToPngBlobAtDpi(layer.canvas, 300);
      whiteLayersFolder.file(
        `${String(i + 1).padStart(2, '0')}_${sanitizePathSegment(layer.id, 'layer')}_300DPI.png`,
        layerBlob
      );
    }
  } finally {
    releaseDtfResult(whiteResult);
  }

  params.onProgress?.('Rendering Black Shirt variation at 300 DPI...');
  const blackResult = await renderDtfTransfer({
    design: params.design,
    variation: 'black',
    settings: params.settings,
    widthInches: params.widthInches,
    dpi: 300,
    layerOverrides: params.blackOverrides,
    skipUnderbase: true,
  });

  try {
    params.onProgress?.('Encoding Black Shirt PNG, PSD & transparent layers...');
    const blackPng = await canvasToPngBlobAtDpi(blackResult.compositeCanvas, 300);
    const blackPsd = buildPsdBlob(blackResult, 300);
    root.file(`${safeSlug}_BlackShirt_300DPI.png`, blackPng);
    root.file(`${safeSlug}_BlackShirt_300DPI_Layered.psd`, blackPsd);

    const blackLayersFolder = root.folder('BlackShirt_Layers_300DPI')!;
    for (let i = 0; i < blackResult.layers.length; i++) {
      const layer = blackResult.layers[i];
      const layerBlob = await canvasToPngBlobAtDpi(layer.canvas, 300);
      blackLayersFolder.file(
        `${String(i + 1).padStart(2, '0')}_${sanitizePathSegment(layer.id, 'layer')}_300DPI.png`,
        layerBlob
      );
    }
  } finally {
    releaseDtfResult(blackResult);
  }

  const specText = buildSpecSheetText({
    design: params.design,
    widthInches: whiteResult.metrics.widthInches,
    heightInches: whiteResult.metrics.heightInches,
    exportWidthPx: whiteResult.metrics.exportWidthPx,
    exportHeightPx: whiteResult.metrics.exportHeightPx,
    dpi: 300,
    settings: params.settings,
    whiteResult,
    blackResult,
  });
  root.file('DTF_Print_Specifications.txt', specText);

  params.onProgress?.('Compressing production ZIP archive...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(zipBlob, `${safeSlug}_DTF_White_And_Black_300DPI.zip`);
}

/**
 * Exports BOTH designs (all designs currently loaded in the studio) in a single
 * turnkey DTF Production Bundle ZIP with White Shirt & Black Shirt 300 DPI PNGs & PSDs.
 */
export async function exportAllDesignsProductionZip(params: {
  items: Array<{
    design: DesignAsset;
    settings: HalftoneSettings;
    widthInches: number;
    whiteOverrides: Record<string, LayerOverride>;
    blackOverrides: Record<string, LayerOverride>;
  }>;
  onProgress?: (label: string) => void;
}): Promise<void> {
  const zip = new JSZip();

  for (let idx = 0; idx < params.items.length; idx++) {
    const item = params.items[idx];
    const safeSlug = sanitizePathSegment(item.design.fileSlug, `design_${idx + 1}`);
    const folder = zip.folder(`${String(idx + 1).padStart(2, '0')}_${safeSlug}`)!;

    params.onProgress?.(`Rendering ${item.design.shortName} (White Shirt · 300 DPI)...`);
    const whiteResult = await renderDtfTransfer({
      design: item.design,
      variation: 'white',
      settings: item.settings,
      widthInches: item.widthInches,
      dpi: 300,
      layerOverrides: item.whiteOverrides,
      skipUnderbase: true,
    });
    try {
      folder.file(
        `${safeSlug}_WhiteShirt_300DPI.png`,
        await canvasToPngBlobAtDpi(whiteResult.compositeCanvas, 300)
      );
      folder.file(
        `${safeSlug}_WhiteShirt_300DPI_Layered.psd`,
        buildPsdBlob(whiteResult, 300)
      );

      const wLayers = folder.folder('WhiteShirt_Layers_300DPI')!;
      for (let i = 0; i < whiteResult.layers.length; i++) {
        const layer = whiteResult.layers[i];
        wLayers.file(
          `${String(i + 1).padStart(2, '0')}_${sanitizePathSegment(layer.id, 'layer')}_300DPI.png`,
          await canvasToPngBlobAtDpi(layer.canvas, 300)
        );
      }
    } finally {
      releaseDtfResult(whiteResult);
    }

    params.onProgress?.(`Rendering ${item.design.shortName} (Black Shirt · 300 DPI)...`);
    const blackResult = await renderDtfTransfer({
      design: item.design,
      variation: 'black',
      settings: item.settings,
      widthInches: item.widthInches,
      dpi: 300,
      layerOverrides: item.blackOverrides,
      skipUnderbase: true,
    });
    try {
      folder.file(
        `${safeSlug}_BlackShirt_300DPI.png`,
        await canvasToPngBlobAtDpi(blackResult.compositeCanvas, 300)
      );
      folder.file(
        `${safeSlug}_BlackShirt_300DPI_Layered.psd`,
        buildPsdBlob(blackResult, 300)
      );

      const bLayers = folder.folder('BlackShirt_Layers_300DPI')!;
      for (let i = 0; i < blackResult.layers.length; i++) {
        const layer = blackResult.layers[i];
        bLayers.file(
          `${String(i + 1).padStart(2, '0')}_${sanitizePathSegment(layer.id, 'layer')}_300DPI.png`,
          await canvasToPngBlobAtDpi(layer.canvas, 300)
        );
      }
    } finally {
      releaseDtfResult(blackResult);
    }

    folder.file(
      'DTF_Print_Specifications.txt',
      buildSpecSheetText({
        design: item.design,
        widthInches: whiteResult.metrics.widthInches,
        heightInches: whiteResult.metrics.heightInches,
        exportWidthPx: whiteResult.metrics.exportWidthPx,
        exportHeightPx: whiteResult.metrics.exportHeightPx,
        dpi: 300,
        settings: item.settings,
        whiteResult,
        blackResult,
      })
    );
  }

  params.onProgress?.('Packaging full 300 DPI production bundle...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(zipBlob, 'EZ_DTF_Studio_All_Designs_300DPI_Bundle.zip');
}
