import { writePsd, type Layer, type Psd } from 'ag-psd';
import { renderDtfTransfer } from './dtfEngine';
import { canvasToPngBlobAtDpi } from './pngDpi';
import {
  appendRipJobRecord,
  getRipHotFolderHandle,
  isHotFolderSupported,
  verifyFolderPermission,
  writeFileToHotFolder,
} from './ripStorage';
import {
  formatRipFilename,
  type RipJobRecord,
  type RipPreflightReport,
  type RipProfile,
} from './ripTypes';
import { encodeCanvasToTiffBlob } from './tiffEncoder';
import type {
  DesignAsset,
  DtfRenderResult,
  GarmentVariation,
  HalftoneSettings,
  LayerOverride,
  RenderedLayer,
} from './types';

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function releaseDtfResult(result: DtfRenderResult): void {
  releaseCanvas(result.compositeCanvas);
  releaseCanvas(result.underbaseCanvas);
  releaseCanvas(result.croppedOriginalCanvas);
  for (const layer of result.layers) {
    releaseCanvas(layer.canvas);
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

function createJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rip_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function applyHorizontalMirror(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const width = Math.max(1, canvas.width);
  const height = Math.max(1, canvas.height);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
  }
  return out;
}

/**
 * Generates an 8-bit white underbase spot mask with fast morphological inward
 * erosion (`chokePx` in 0..4 px) and white ink density scaling (`densityPct`).
 */
export function buildChokedWhiteUnderbaseMask(
  underbaseCanvas: HTMLCanvasElement,
  chokePx: number,
  densityPct: number
): Uint8Array {
  const width = underbaseCanvas.width;
  const height = underbaseCanvas.height;
  if (width <= 0 || height <= 0) {
    return new Uint8Array(0);
  }

  const ctx =
    underbaseCanvas.getContext('2d', { willReadFrequently: true }) ??
    underbaseCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D context for white underbase mask.');
  }

  const data = ctx.getImageData(0, 0, width, height).data;
  const total = width * height;
  const alpha = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    alpha[i] = data[i * 4 + 3];
  }

  const radius = Math.max(0, Math.min(4, Math.round(Number.isFinite(chokePx) ? chokePx : 0)));
  const safeDensity = Math.max(0, Math.min(100, Number.isFinite(densityPct) ? densityPct : 100));
  const densityScale = safeDensity / 100;

  if (radius === 0) {
    if (densityScale === 1) {
      return alpha;
    }
    const scaled = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const a = alpha[i];
      if (a > 0) {
        scaled[i] = Math.round(a * densityScale);
      }
    }
    return scaled;
  }

  // Pass 1: horizontal min-filter
  const horiz = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const center = alpha[idx];
      if (center === 0) continue;

      let minVal = center;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let nx = x0; nx <= x1; nx++) {
        const v = alpha[row + nx];
        if (v < minVal) {
          minVal = v;
          if (minVal === 0) break;
        }
      }
      horiz[idx] = minVal;
    }
  }

  // Pass 2: vertical min-filter + density scaling
  const out = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const center = horiz[idx];
      if (center === 0) continue;

      let minVal = center;
      for (let ny = y0; ny <= y1; ny++) {
        const v = horiz[ny * width + x];
        if (v < minVal) {
          minVal = v;
          if (minVal === 0) break;
        }
      }
      out[idx] = densityScale === 1 ? minVal : Math.round(minVal * densityScale);
    }
  }

  return out;
}

function buildWhiteUnderbaseLayerCanvas(
  spotWhiteMask: Uint8Array,
  width: number,
  height: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(width, height);
  const px = img.data;
  const total = Math.min(spotWhiteMask.length, width * height);
  for (let i = 0; i < total; i++) {
    const alpha = spotWhiteMask[i];
    if (alpha > 0) {
      const o = i * 4;
      px[o] = 255;
      px[o + 1] = 255;
      px[o + 2] = 255;
      px[o + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildRipPsdBlob(params: {
  compositeCanvas: HTMLCanvasElement;
  layers: Array<{ layer: RenderedLayer; canvas: HTMLCanvasElement }>;
  whiteUnderbaseCanvas?: HTMLCanvasElement;
  spotChannelName: string;
  dpi: number;
}): Blob {
  const { compositeCanvas, layers, whiteUnderbaseCanvas, spotChannelName, dpi } = params;
  const width = compositeCanvas.width;
  const height = compositeCanvas.height;

  const children: Layer[] = [];
  if (whiteUnderbaseCanvas) {
    const cleanSpot = spotChannelName.trim() || 'W1';
    children.push({
      name: `White Underbase (${cleanSpot})`,
      hidden: false,
      opacity: 1,
      left: 0,
      top: 0,
      canvas: whiteUnderbaseCanvas,
    });
  }

  for (const entry of layers) {
    children.push({
      name: entry.layer.name,
      hidden: !entry.layer.visible,
      opacity: Math.max(0, Math.min(1, entry.layer.opacity / 100)),
      left: 0,
      top: 0,
      canvas: entry.canvas,
    });
  }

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
    canvas: compositeCanvas,
    children,
  };

  const buffer = writePsd(psd);
  return new Blob([buffer], { type: 'application/octet-stream' });
}

export function runRipPreflight(params: {
  widthInches: number;
  heightInches: number;
  profile: RipProfile;
  hasSemiTransparentPixels: boolean;
  hotFolderConnected: boolean;
}): RipPreflightReport {
  const {
    widthInches,
    heightInches,
    profile,
    hasSemiTransparentPixels,
    hotFolderConnected,
  } = params;

  const safeW = Number.isFinite(widthInches) && widthInches > 0 ? widthInches : 10;
  const safeH = Number.isFinite(heightInches) && heightInches > 0 ? heightInches : 10;
  const dpi = profile.dpi;
  const pixelWidth = Math.max(1, Math.round(safeW * dpi));
  const pixelHeight = Math.max(1, Math.round(safeH * dpi));
  const hotFolderSupported = isHotFolderSupported();

  const warnings: string[] = [];
  if (hasSemiTransparentPixels) {
    warnings.push(
      'Semi-transparent edge pixels detected — may cause white adhesive halos on film. Enable Hard Alpha DTF or increase white choke.'
    );
  }
  if (!hotFolderSupported) {
    warnings.push(
      'Direct hot-folder writing is unavailable in this browser; output will use standard file download.'
    );
  } else if (!hotFolderConnected) {
    warnings.push(
      'No RIP hot folder linked for this profile — output will download to your browser Downloads folder.'
    );
  }
  if (dpi >= 600 && pixelWidth * pixelHeight > 30_000_000) {
    warnings.push(
      '600 DPI at this print size creates a very large raster and may take longer to encode.'
    );
  }
  if (
    (profile.format === 'tiff-spot-white' || profile.format === 'psd') &&
    profile.whiteDensityPct < 70
  ) {
    warnings.push(
      'White underbase density below 70% may reduce opacity on dark garments.'
    );
  }

  return {
    widthInches: safeW,
    heightInches: safeH,
    pixelWidth,
    pixelHeight,
    dpi,
    format: profile.format,
    mirrorHorizontal: profile.mirrorHorizontal,
    hasSemiTransparentWarning: hasSemiTransparentPixels,
    hotFolderSupported,
    hotFolderConnected,
    warnings,
  };
}

export async function dispatchToRip(params: {
  design: DesignAsset;
  variation: GarmentVariation;
  settings: HalftoneSettings;
  widthInches: number;
  layerOverrides: Record<string, LayerOverride>;
  profile: RipProfile;
  onProgress?: (label: string) => void;
}): Promise<RipJobRecord> {
  const {
    design,
    variation,
    settings,
    widthInches,
    layerOverrides,
    profile,
    onProgress,
  } = params;

  const needsUnderbase =
    profile.format === 'tiff-spot-white' || profile.format === 'psd';

  onProgress?.(`Rendering ${profile.dpi} DPI transfer for ${profile.name}...`);
  const result = await renderDtfTransfer({
    design,
    variation,
    settings,
    widthInches,
    dpi: profile.dpi,
    layerOverrides,
    skipUnderbase: !needsUnderbase,
  });

  const tempCanvases: HTMLCanvasElement[] = [];
  const trackTemp = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
    tempCanvases.push(canvas);
    return canvas;
  };

  try {
    let compositeCanvas = result.compositeCanvas;
    let underbaseCanvas = result.underbaseCanvas;

    if (profile.mirrorHorizontal) {
      onProgress?.('Mirroring artwork horizontally for PET film...');
      compositeCanvas = trackTemp(applyHorizontalMirror(result.compositeCanvas));
      if (needsUnderbase) {
        underbaseCanvas = trackTemp(applyHorizontalMirror(result.underbaseCanvas));
      }
    }

    let spotWhiteMask: Uint8Array | undefined;
    if (needsUnderbase) {
      onProgress?.(
        `Generating white underbase (${profile.whiteChokePx}px choke, ${profile.whiteDensityPct}% density)...`
      );
      spotWhiteMask = buildChokedWhiteUnderbaseMask(
        underbaseCanvas,
        profile.whiteChokePx,
        profile.whiteDensityPct
      );
    }

    onProgress?.(`Encoding ${profile.format.toUpperCase()} output...`);
    let outputBlob: Blob;
    if (profile.format === 'png') {
      outputBlob = await canvasToPngBlobAtDpi(compositeCanvas, profile.dpi);
    } else if (profile.format === 'tiff-rgba') {
      outputBlob = encodeCanvasToTiffBlob({
        compositeCanvas,
        dpi: profile.dpi,
      });
    } else if (profile.format === 'tiff-spot-white') {
      outputBlob = encodeCanvasToTiffBlob({
        compositeCanvas,
        spotWhiteMask,
        dpi: profile.dpi,
        spotChannelName: profile.spotChannelName,
      });
    } else {
      const psdLayers = result.layers.map((layer) => ({
        layer,
        canvas: profile.mirrorHorizontal
          ? trackTemp(applyHorizontalMirror(layer.canvas))
          : layer.canvas,
      }));
      const whiteUnderbaseCanvas = spotWhiteMask
        ? trackTemp(
            buildWhiteUnderbaseLayerCanvas(
              spotWhiteMask,
              compositeCanvas.width,
              compositeCanvas.height
            )
          )
        : undefined;
      outputBlob = buildRipPsdBlob({
        compositeCanvas,
        layers: psdLayers,
        whiteUnderbaseCanvas,
        spotChannelName: profile.spotChannelName,
        dpi: profile.dpi,
      });
    }

    const safeCopies = Math.max(
      1,
      Math.min(99, Math.round(Number.isFinite(profile.copies) ? profile.copies : 1))
    );
    const filename = formatRipFilename(profile.filenameTemplate, {
      slug: design.fileSlug || design.shortName || 'design',
      variation,
      widthInches: result.metrics.widthInches,
      dpi: profile.dpi,
      copies: safeCopies,
      format: profile.format,
    });

    let ticketBlob: Blob | null = null;
    const ticketFilename = `${filename}.json`;
    if (profile.includeSidecarTicket) {
      const ticket = {
        schema: 'ez-dtf-rip-ticket/v1',
        createdAt: new Date().toISOString(),
        designId: design.id,
        designName: design.name,
        variation,
        widthInches: Number(result.metrics.widthInches.toFixed(3)),
        heightInches: Number(result.metrics.heightInches.toFixed(3)),
        pixelWidth: compositeCanvas.width,
        pixelHeight: compositeCanvas.height,
        dpi: profile.dpi,
        format: profile.format,
        mirrorHorizontal: profile.mirrorHorizontal,
        whiteChokePx: needsUnderbase ? profile.whiteChokePx : 0,
        whiteDensityPct: needsUnderbase ? profile.whiteDensityPct : 100,
        spotChannelName: needsUnderbase ? profile.spotChannelName : null,
        copies: safeCopies,
        outputFilename: filename,
        profileId: profile.id,
        profileName: profile.name,
        software: profile.software,
      };
      ticketBlob = new Blob([JSON.stringify(ticket, null, 2)], {
        type: 'application/json',
      });
    }

    const handle = isHotFolderSupported()
      ? await getRipHotFolderHandle(profile.id)
      : null;

    if (handle) {
      onProgress?.(`Verifying write access to "${handle.name}"...`);
      const hasPermission = await verifyFolderPermission(handle, true);
      if (!hasPermission) {
        const msg = `Write permission was denied for RIP hot folder "${handle.name}". Reconnect the folder or disconnect it to use browser download.`;
        appendRipJobRecord({
          id: createJobId(),
          timestamp: Date.now(),
          designName: design.name,
          variation,
          widthInches: result.metrics.widthInches,
          heightInches: result.metrics.heightInches,
          dpi: profile.dpi,
          copies: safeCopies,
          format: profile.format,
          profileId: profile.id,
          profileName: profile.name,
          filename,
          delivery: 'hot-folder',
          status: 'failed',
          errorMessage: msg,
        });
        throw new Error(msg);
      }

      try {
        onProgress?.(`Writing ${filename} to "${handle.name}"...`);
        await writeFileToHotFolder(handle, filename, outputBlob);
        if (ticketBlob) {
          await writeFileToHotFolder(handle, ticketFilename, ticketBlob);
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? `Failed writing to RIP hot folder "${handle.name}": ${err.message}`
            : `Failed writing to RIP hot folder "${handle.name}".`;
        appendRipJobRecord({
          id: createJobId(),
          timestamp: Date.now(),
          designName: design.name,
          variation,
          widthInches: result.metrics.widthInches,
          heightInches: result.metrics.heightInches,
          dpi: profile.dpi,
          copies: safeCopies,
          format: profile.format,
          profileId: profile.id,
          profileName: profile.name,
          filename,
          delivery: 'hot-folder',
          status: 'failed',
          errorMessage: msg,
        });
        throw new Error(msg);
      }

      const record: RipJobRecord = {
        id: createJobId(),
        timestamp: Date.now(),
        designName: design.name,
        variation,
        widthInches: result.metrics.widthInches,
        heightInches: result.metrics.heightInches,
        dpi: profile.dpi,
        copies: safeCopies,
        format: profile.format,
        profileId: profile.id,
        profileName: profile.name,
        filename,
        delivery: 'hot-folder',
        status: 'sent',
      };
      appendRipJobRecord(record);
      return record;
    }

    onProgress?.(`Downloading ${filename}...`);
    triggerDownload(outputBlob, filename);
    if (ticketBlob) {
      window.setTimeout(() => triggerDownload(ticketBlob, ticketFilename), 150);
    }

    const record: RipJobRecord = {
      id: createJobId(),
      timestamp: Date.now(),
      designName: design.name,
      variation,
      widthInches: result.metrics.widthInches,
      heightInches: result.metrics.heightInches,
      dpi: profile.dpi,
      copies: safeCopies,
      format: profile.format,
      profileId: profile.id,
      profileName: profile.name,
      filename,
      delivery: 'download',
      status: 'sent',
    };
    appendRipJobRecord(record);
    return record;
  } finally {
    for (const c of tempCanvases) {
      releaseCanvas(c);
    }
    releaseDtfResult(result);
  }
}
