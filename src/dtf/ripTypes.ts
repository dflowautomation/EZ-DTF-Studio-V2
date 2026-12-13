import type { GarmentVariation } from './types';

export type RipSoftwareId =
  | 'cadlink'
  | 'acrorip'
  | 'maintop'
  | 'printexp'
  | 'flexi'
  | 'onyx'
  | 'custom';

export type RipOutputFormat = 'png' | 'tiff-rgba' | 'tiff-spot-white' | 'psd';

export interface RipProfile {
  id: string;
  name: string;
  software: RipSoftwareId;
  format: RipOutputFormat;
  dpi: 300 | 360 | 600;
  mirrorHorizontal: boolean;
  whiteChokePx: number;
  whiteDensityPct: number;
  spotChannelName: string;
  includeSidecarTicket: boolean;
  copies: number;
  filenameTemplate: string;
  linkedFolderName?: string;
}

export interface RipPreflightReport {
  widthInches: number;
  heightInches: number;
  pixelWidth: number;
  pixelHeight: number;
  dpi: number;
  format: RipOutputFormat;
  mirrorHorizontal: boolean;
  hasSemiTransparentWarning: boolean;
  hotFolderSupported: boolean;
  hotFolderConnected: boolean;
  warnings: string[];
}

export interface RipJobRecord {
  id: string;
  timestamp: number;
  designName: string;
  variation: GarmentVariation;
  widthInches: number;
  heightInches: number;
  dpi: number;
  copies: number;
  format: RipOutputFormat;
  profileId: string;
  profileName: string;
  filename: string;
  delivery: 'hot-folder' | 'download';
  status: 'sent' | 'failed';
  errorMessage?: string;
}

export const DEFAULT_RIP_FILENAME_TEMPLATE = '{slug}_{variation}_{width}in_{dpi}DPI';

export const RIP_PRESETS: RipProfile[] = [
  {
    id: 'cadlink',
    name: 'CADlink Digital Factory DTF',
    software: 'cadlink',
    format: 'png',
    dpi: 300,
    mirrorHorizontal: false,
    whiteChokePx: 1,
    whiteDensityPct: 100,
    spotChannelName: 'W1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  },
  {
    id: 'acrorip',
    name: 'AcroRIP (v9 / v10 / v11)',
    software: 'acrorip',
    format: 'png',
    dpi: 300,
    mirrorHorizontal: true,
    whiteChokePx: 2,
    whiteDensityPct: 100,
    spotChannelName: 'W1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  },
  {
    id: 'maintop',
    name: 'Maintop DTF',
    software: 'maintop',
    format: 'tiff-spot-white',
    dpi: 300,
    mirrorHorizontal: true,
    whiteChokePx: 2,
    whiteDensityPct: 100,
    spotChannelName: 'W1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  },
  {
    id: 'printexp',
    name: 'PrintExp (Hoson)',
    software: 'printexp',
    format: 'tiff-spot-white',
    dpi: 300,
    mirrorHorizontal: true,
    whiteChokePx: 2,
    whiteDensityPct: 100,
    spotChannelName: 'W1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  },
  {
    id: 'flexi',
    name: 'SAi Flexi / PhotoPRINT',
    software: 'flexi',
    format: 'tiff-spot-white',
    dpi: 300,
    mirrorHorizontal: false,
    whiteChokePx: 1,
    whiteDensityPct: 100,
    spotChannelName: 'Spot1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  },
  {
    id: 'onyx',
    name: 'Onyx / Caldera',
    software: 'onyx',
    format: 'tiff-spot-white',
    dpi: 300,
    mirrorHorizontal: false,
    whiteChokePx: 1,
    whiteDensityPct: 100,
    spotChannelName: 'Spot1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  },
];

export function createDefaultRipProfiles(): RipProfile[] {
  return RIP_PRESETS.map((preset) => ({ ...preset }));
}

export function getPresetForSoftware(software: RipSoftwareId): RipProfile {
  const matched = RIP_PRESETS.find((preset) => preset.software === software);
  if (matched) {
    return { ...matched };
  }
  return {
    id: 'custom',
    name: 'Custom RIP Profile',
    software: 'custom',
    format: 'png',
    dpi: 300,
    mirrorHorizontal: false,
    whiteChokePx: 1,
    whiteDensityPct: 100,
    spotChannelName: 'W1',
    includeSidecarTicket: false,
    copies: 1,
    filenameTemplate: DEFAULT_RIP_FILENAME_TEMPLATE,
  };
}

function sanitizeFilenameSegment(value: string, fallback = 'export'): string {
  const cleaned = value
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/[\x00-\x1f<>:"|?*]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || fallback;
}

function getExtensionForRipFormat(format: RipOutputFormat): string {
  switch (format) {
    case 'png':
      return '.png';
    case 'tiff-rgba':
    case 'tiff-spot-white':
      return '.tif';
    case 'psd':
      return '.psd';
  }
}

export function formatRipFilename(
  template: string,
  vars: {
    slug: string;
    variation: GarmentVariation;
    widthInches: number;
    dpi: number;
    copies: number;
    format: RipOutputFormat;
  }
): string {
  const safeSlug = sanitizeFilenameSegment(vars.slug, 'design');
  const variationLabel = vars.variation === 'white' ? 'WhiteShirt' : 'BlackShirt';
  const safeWidth = Math.max(0.1, Number.isFinite(vars.widthInches) ? vars.widthInches : 10);
  const widthLabel = safeWidth.toFixed(1).replace('.', 'p');
  const safeDpi = Math.max(72, Math.round(Number.isFinite(vars.dpi) ? vars.dpi : 300));
  const safeCopies = Math.max(1, Math.min(99, Math.round(Number.isFinite(vars.copies) ? vars.copies : 1)));

  const rawTemplate = template && template.trim() ? template.trim() : DEFAULT_RIP_FILENAME_TEMPLATE;
  const hasCopiesToken = /\{copies\}/i.test(rawTemplate);

  let stem = rawTemplate
    .replace(/\{slug\}/gi, safeSlug)
    .replace(/\{variation\}/gi, variationLabel)
    .replace(/\{width\}/gi, widthLabel)
    .replace(/\{dpi\}/gi, String(safeDpi))
    .replace(/\{copies\}/gi, String(safeCopies));

  // Strip any user-entered image extension so the final extension matches vars.format
  stem = stem.replace(/\.(png|tiff?|psd)$/i, '');

  if (!hasCopiesToken && safeCopies > 1) {
    stem = `${stem}_x${safeCopies}`;
  }

  const sanitizedStem = sanitizeFilenameSegment(stem, `${safeSlug}_${variationLabel}_${widthLabel}in_${safeDpi}DPI`);
  return `${sanitizedStem}${getExtensionForRipFormat(vars.format)}`;
}
