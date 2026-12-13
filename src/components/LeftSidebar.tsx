import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Crop,
  Download,
  Eraser,
  Grip,
  HelpCircle,
  ImageMinus,
  Redo2,
  Shirt,
  Sliders,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  Wand2,
  X,
  PenTool,
} from 'lucide-react';
import { CANVAS_BG_SWATCHES } from '../dtf/prepStateTypes';
import {
  GARMENT_SIZES,
  formatCompactLength,
  formatLength,
  getGarmentSizeSpec,
  inchesToUnit,
  unitToInches,
  type BlackShirtColorStyle,
  type BlackShirtIllustrationStyle,
  type BlackShirtTypographicStyle,
  type CanvasBgPreset,
  type DesignAsset,
  type DesignKind,
  type GarmentFit,
  type GarmentSize,
  type GarmentVariation,
  type HalftoneSettings,
  type MeasurementUnit,
  type PrepToolId,
} from '../dtf/types';

interface LeftSidebarProps {
  designs: DesignAsset[];
  activeDesignId: string;
  onSelectDesign: (id: string) => void;
  onUploadDesign: (file: File) => void;
  onDeleteDesign: (id: string) => void;
  variation: GarmentVariation;
  onChangeVariation: (variation: GarmentVariation) => void;
  onChangeDesignKind: (kind: DesignKind) => void;
  settings: HalftoneSettings;
  onChangeSettings: (patch: Partial<HalftoneSettings>) => void;
  widthInches: number;
  heightInches: number;
  exportWidthPx: number;
  exportHeightPx: number;
  onChangeWidthInches: (width: number) => void;
  unit: MeasurementUnit;
  activeApparelLabel: string;
  supportsGarmentSizing: boolean;
  chestOffsetInches: number;
  garmentFit: GarmentFit;
  garmentSize: GarmentSize;
  onChangeGarmentFit: (fit: GarmentFit) => void;
  onChangeGarmentSize: (size: GarmentSize) => void;
  // Printer Growth DTF Prep Left Side Panel controls
  activePrepTool: PrepToolId | null;
  onOpenPrepTool: (tool: PrepToolId) => void;
  canvasBgPreset: CanvasBgPreset;
  canvasBgCustomHex: string;
  onChangeCanvasBg: (preset: CanvasBgPreset, customHex?: string) => void;
  onOpenShirtColors: () => void;
  onFlattenToColor: (hexColor: string | null) => void;
  onToggleHardAlpha: (enabled: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDownloadVectorSvg: () => void;
  isByokConfigured?: boolean;
  activeToolPanel?: React.ReactNode;
  onCloseDrawer?: () => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  designs,
  activeDesignId,
  onSelectDesign,
  onUploadDesign,
  onDeleteDesign,
  variation,
  onChangeVariation,
  onChangeDesignKind,
  settings,
  onChangeSettings,
  widthInches,
  heightInches,
  exportWidthPx,
  exportHeightPx,
  onChangeWidthInches,
  unit,
  activeApparelLabel,
  supportsGarmentSizing,
  chestOffsetInches,
  garmentFit,
  garmentSize,
  onChangeGarmentFit,
  onChangeGarmentSize,
  activePrepTool,
  onOpenPrepTool,
  canvasBgPreset,
  canvasBgCustomHex,
  onChangeCanvasBg,
  onOpenShirtColors,
  onFlattenToColor,
  onToggleHardAlpha,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onDownloadVectorSvg,
  isByokConfigured = false,
  activeToolPanel,
  onCloseDrawer,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgColorPickerRef = useRef<HTMLInputElement>(null);
  const flattenColorPickerRef = useRef<HTMLInputElement>(null);

  const [flattenChoice, setFlattenChoice] = useState<'white' | 'black' | 'custom' | 'none'>('white');
  const [flattenCustomHex, setFlattenCustomHex] = useState<string>('#2563EB');
  const [showHardAlphaHelp, setShowHardAlphaHelp] = useState<boolean>(false);
  const widthInputId = useId();
  const heightDisplayId = useId();
  const rimWidthId = useId();

  const activeDesign = designs.find((d) => d.id === activeDesignId) ?? designs[0] ?? null;
  const activeSizeSpec = getGarmentSizeSpec(garmentFit, garmentSize);
  const effectiveChestInches = activeSizeSpec.chestInches + chestOffsetInches;

  const minDisplayWidth = unit === 'cm' ? 1.3 : 0.5;
  const stepDisplayWidth = unit === 'cm' ? 0.5 : 0.25;
  const displayWidthVal = Number(
    inchesToUnit(widthInches, unit).toFixed(unit === 'cm' ? 1 : 2)
  );
  const displayHeightVal = inchesToUnit(heightInches, unit).toFixed(
    unit === 'cm' ? 1 : 2
  );
  const [widthDraft, setWidthDraft] = useState<string>(String(displayWidthVal));

  useEffect(() => {
    setWidthDraft(String(displayWidthVal));
  }, [displayWidthVal]);

  const commitWidthDraft = () => {
    const v = parseFloat(widthDraft);
    if (Number.isFinite(v)) {
      const clampedInches = Math.max(0.5, unitToInches(v, unit));
      onChangeWidthInches(clampedInches);
      setWidthDraft(
        String(Number(inchesToUnit(clampedInches, unit).toFixed(unit === 'cm' ? 1 : 2)))
      );
    } else {
      setWidthDraft(String(displayWidthVal));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadDesign(file);
      e.target.value = '';
    }
  };

  const handleCommitFlatten = () => {
    if (!activeDesign) return;
    if (flattenChoice === 'white') onFlattenToColor('#FFFFFF');
    else if (flattenChoice === 'black') onFlattenToColor('#000000');
    else if (flattenChoice === 'custom') onFlattenToColor(flattenCustomHex);
    else onFlattenToColor(null);
  };

  const isExtraSubToolActive =
    activePrepTool === 'extra-menu' ||
    activePrepTool === 'sat-contrast' ||
    activePrepTool === 'recolor' ||
    activePrepTool === 'levels' ||
    activePrepTool === 'stray-pixels' ||
    activePrepTool === 'defringe' ||
    activePrepTool === 'cleanup-edges' ||
    activePrepTool === 'smooth-edge' ||
    activePrepTool === 'effects' ||
    activePrepTool === 'add-mark' ||
    activePrepTool === 'move-element';

  const rimThicknessMm = settings.blackShirtKeylineWidthMm ?? 1.1;
  const rimThicknessControl = (
    <div className="pt-2 pb-1 space-y-1.5 border-t border-[var(--border-subtle)]/70">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={rimWidthId} className="text-[var(--text-secondary)]">
          Rim Thickness
        </label>
        <span className="font-mono-tabular text-[var(--text-primary)]">
          {rimThicknessMm.toFixed(1)} mm
        </span>
      </div>
      <input
        id={rimWidthId}
        type="range"
        min={0.3}
        max={5.0}
        step={0.1}
        value={rimThicknessMm}
        onChange={(e) =>
          onChangeSettings({ blackShirtKeylineWidthMm: Number(e.target.value) })
        }
        className="w-full studio-slider"
      />
      <div className="flex justify-between text-[11px] text-[var(--text-faint)]">
        <span>Thin (0.3 mm)</span>
        <span>Bold (5.0 mm)</span>
      </div>
    </div>
  );

  return (
    <aside className="w-[min(320px,88vw)] lg:w-[288px] xl:w-[312px] h-full shrink-0 bg-[var(--bg-panel)] border-r border-[var(--border-subtle)] flex flex-col overflow-y-auto">
      {onCloseDrawer && (
        <div className="lg:hidden sticky top-0 z-10 px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--text-primary)] tracking-wide">
            Artwork & DTF Prep
          </span>
          <button
            type="button"
            aria-label="Close artwork panel"
            data-tooltip="Close artwork and DTF prep drawer"
            onClick={onCloseDrawer}
            className="p-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Section 1: Artwork Files + Undo/Redo */}
      <section className="p-4 border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-xs font-semibold text-[var(--text-secondary)] tracking-wide">
            Artwork Files
          </h2>
          <div className="flex items-center gap-1">
            {(canUndo || canRedo) && (
              <div className="flex items-center gap-0.5 mr-1">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={onUndo}
                  aria-label="Undo artwork edit"
                  data-tooltip="Undo the previous artwork prep edit"
                  className="p-1 rounded bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!canRedo}
                  onClick={onRedo}
                  aria-label="Redo artwork edit"
                  data-tooltip="Redo the undone artwork prep edit"
                  className="p-1 rounded bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-tooltip="Upload a PNG, JPG, or WebP artwork file for DTF prep"
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Add File</span>
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <div className="space-y-2">
          {designs.length === 0 ? (
            <div className="p-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-item)] text-center space-y-2">
              <p className="text-xs text-[var(--text-muted)]">No artwork files loaded.</p>
              <button
                type="button"
                data-tooltip="Upload a PNG, JPG, or WebP artwork file for DTF prep"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Add File</span>
              </button>
            </div>
          ) : (
            designs.map((design) => {
              const selected = design.id === activeDesignId;
              return (
                <div
                  key={design.id}
                  className={`w-full rounded-lg border transition-colors flex items-center gap-1 ${selected
                    ? 'bg-[var(--bg-selected)] border-[#3B82F6]/70 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]'
                    }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectDesign(design.id)}
                    data-tooltip={`Load "${design.shortName}" onto the studio and mockup stage`}
                    className="flex-1 min-w-0 text-left p-2 flex items-center gap-2.5 cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-md bg-white overflow-hidden shrink-0 flex items-center justify-center p-1 border border-black/10">
                      <img
                        src={design.sourceUrl}
                        alt={design.name}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium truncate leading-tight">
                        {design.shortName}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5 truncate">
                        {design.kind === 'typographic-graphic'
                          ? 'Graphic · Auto Halftone'
                          : design.kind === 'full-color'
                            ? 'Full-Color · Auto Halftone'
                            : 'Shaded · 45° Halftone'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label={`Delete ${design.shortName}`}
                    data-tooltip={`Remove "${design.shortName}" from Artwork Files`}
                    onClick={() => onDeleteDesign(design.id)}
                    className="mr-1.5 p-1.5 rounded-md text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {activeDesign?.vectorSvg && (
          <button
            type="button"
            onClick={onDownloadVectorSvg}
            data-tooltip="Download the AI-vectorized layered SVG file"
            className="mt-2.5 w-full py-1.5 px-2.5 rounded-md bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/40 text-emerald-400 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Vector SVG</span>
          </button>
        )}
      </section>

      {/* Section 2: AI Prep Tools (Printer Growth Side Panel) */}
      <section className="p-4 border-b border-[var(--border-subtle)] space-y-2 shrink-0">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-xs font-semibold text-[var(--text-secondary)] tracking-wide">
            AI Prep Tools
          </h2>
          <span className="text-[10px] font-mono-tabular text-[var(--text-faint)]">
            300 DPI Ready
          </span>
        </div>

        <button
          type="button"
          disabled={!activeDesign}
          onClick={() => onOpenPrepTool('ai-edit')}
          data-tooltip="Edit the full design or a masked region with your own Gemini or OpenRouter API key"
          className={`w-full px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors cursor-pointer disabled:opacity-45 ${activePrepTool === 'ai-edit'
            ? 'bg-[#2563EB] border-[#3B82F6] text-white'
            : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#3B82F6]/60'
            }`}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Wand2 className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            <span className="truncate">AI Image Edit</span>
          </span>
          <span className="inline-flex items-center gap-1.5 shrink-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide ${activePrepTool === 'ai-edit'
                ? 'bg-white/20 text-white'
                : isByokConfigured
                  ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                }`}
            >
              BYOK
            </span>
            <ChevronRight
              className={`w-3.5 h-3.5 transition-transform ${activePrepTool === 'ai-edit' ? 'opacity-90 rotate-90' : 'opacity-60'
                }`}
            />
          </span>
        </button>
        {activePrepTool === 'ai-edit' && activeToolPanel}
      </section>

      {/* Section 3: Background Preview + Semi-Transparent + Flatten */}
      <section className="p-4 border-b border-[var(--border-subtle)] space-y-3 shrink-0">
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Background Preview
            </h2>
            <button
              type="button"
              onClick={onOpenShirtColors}
              data-tooltip="Switch to Apparel Mockups to test 20 calibrated shirt colors"
              className="px-2 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
            >
              <Shirt className="w-3 h-3" />
              <span>Shirt Colors</span>
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {CANVAS_BG_SWATCHES.map((sw) => {
              const selected = canvasBgPreset === sw.id;
              return (
                <button
                  key={sw.id}
                  type="button"
                  aria-label={sw.label}
                  data-tooltip={`Set studio canvas background to ${sw.label.toLowerCase()}`}
                  onClick={() => onChangeCanvasBg(sw.id)}
                  className={`h-8 rounded-md border transition-all cursor-pointer ${sw.id === 'transparency' ? 'bg-transparency-grid' : ''
                    } ${selected
                      ? 'ring-2 ring-[#38BDF8] border-[#38BDF8] scale-[1.03]'
                      : 'border-[var(--border-strong)] hover:border-[#3B82F6]/70'
                    }`}
                  style={sw.hex ? { backgroundColor: sw.hex } : undefined}
                />
              );
            })}

            {/* Custom Color Swatch */}
            <button
              type="button"
              aria-label="Custom background preview color"
              data-tooltip="Pick any custom background color to test design contrast"
              onClick={() => bgColorPickerRef.current?.click()}
              className={`h-8 rounded-md border transition-all cursor-pointer ${canvasBgPreset === 'custom'
                ? 'ring-2 ring-[#38BDF8] border-[#38BDF8] scale-[1.03]'
                : 'border-[var(--border-strong)] hover:border-[#3B82F6]/70'
                }`}
              style={{
                background:
                  canvasBgPreset === 'custom'
                    ? canvasBgCustomHex
                    : 'conic-gradient(from 0deg, #ef4444, #f59e0b, #22c55e, #3b82f6, #a855f7, #ef4444)',
              }}
            />
            <input
              ref={bgColorPickerRef}
              type="color"
              value={canvasBgCustomHex}
              onChange={(e) => onChangeCanvasBg('custom', e.target.value)}
              className="sr-only"
              aria-label="Choose custom preview background color"
            />
          </div>
        </div>

        {/* Remove Semi-Transparent Pixels */}
        <div className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-item)] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer select-none min-w-0">
              <input
                type="checkbox"
                checked={settings.hardAlphaDTF}
                onChange={(e) => onToggleHardAlpha(e.target.checked)}
                className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer shrink-0"
              />
              <span className="leading-tight text-[11.5px]">Remove Semi-Transparent Pixels</span>
            </label>
            <button
              type="button"
              aria-label="About Remove Semi-Transparent Pixels"
              aria-expanded={showHardAlphaHelp}
              data-tooltip="Explain why hard 1-bit DTF alpha prevents white-ink edge halos"
              onClick={() => setShowHardAlphaHelp((v) => !v)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>
          {showHardAlphaHelp && (
            <p className="text-[10.5px] leading-snug text-[var(--text-muted)]">
              Enforces binary 0% / 100% alpha edges so DTF white underbase ink never prints hazy halos around soft edges.
            </p>
          )}
        </div>

        {/* Flatten Image to Color */}
        <div className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-item)] space-y-2">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">
            Flatten Image to Color
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Flatten onto white"
                data-tooltip="Select white as the flatten background color"
                onClick={() => setFlattenChoice('white')}
                className={`w-6 h-6 rounded border cursor-pointer bg-white ${flattenChoice === 'white'
                  ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                  : 'border-neutral-400/60'
                  }`}
              />
              <button
                type="button"
                aria-label="Flatten onto black"
                data-tooltip="Select black as the flatten background color"
                onClick={() => setFlattenChoice('black')}
                className={`w-6 h-6 rounded border cursor-pointer bg-black ${flattenChoice === 'black'
                  ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                  : 'border-neutral-500/70'
                  }`}
              />
              <button
                type="button"
                aria-label="Flatten onto custom color"
                data-tooltip="Pick a custom color to flatten transparent areas onto"
                onClick={() => {
                  setFlattenChoice('custom');
                  flattenColorPickerRef.current?.click();
                }}
                className={`w-6 h-6 rounded border cursor-pointer ${flattenChoice === 'custom'
                  ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                  : 'border-[var(--border-strong)]'
                  }`}
                style={{
                  background:
                    flattenChoice === 'custom'
                      ? flattenCustomHex
                      : 'conic-gradient(from 0deg, #ef4444, #f59e0b, #22c55e, #3b82f6, #a855f7, #ef4444)',
                }}
              />
              <input
                ref={flattenColorPickerRef}
                type="color"
                value={flattenCustomHex}
                onChange={(e) => {
                  setFlattenCustomHex(e.target.value);
                  setFlattenChoice('custom');
                }}
                className="sr-only"
                aria-label="Custom flatten color"
              />
              <button
                type="button"
                aria-label="Keep transparent (no flatten)"
                data-tooltip="Keep transparency without adding a solid backing color"
                onClick={() => setFlattenChoice('none')}
                className={`w-6 h-6 rounded border cursor-pointer bg-transparency-grid ${flattenChoice === 'none'
                  ? 'ring-2 ring-[#38BDF8] border-[#38BDF8]'
                  : 'border-[var(--border-strong)]'
                  }`}
              />
            </div>

            <button
              type="button"
              disabled={!activeDesign}
              onClick={handleCommitFlatten}
              data-tooltip="Flatten the artwork onto the selected background color and save"
              className="px-2.5 py-1 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Commit</span>
            </button>
          </div>
        </div>
      </section>

      {/* Section 4: Direct DTF Prep Tools (4K Upscale, Vectorize SVG, Background Remove, Eraser, Crop, Brighten, Extra Features) */}
      <section className="p-4 border-b border-[var(--border-subtle)] space-y-1.5 shrink-0">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
          Artwork Prep Tools
        </div>

        {(
          [
            {
              id: 'ai-upscale',
              label: '4K Upscale',
              icon: Sparkles,
              iconClass: 'text-fuchsia-400',
              badge: 'Local',
              tip: 'Upscale artwork locally up to 4K for crisp 300 DPI DTF prints (no API key needed)',
              active: activePrepTool === 'ai-upscale',
            },
            {
              id: 'ai-vector',
              label: 'Vectorize SVG',
              icon: PenTool,
              iconClass: 'text-cyan-400',
              badge: 'Local',
              tip: 'Convert artwork or a selection into layered SVG paths locally in your browser (no API key needed)',
              active: activePrepTool === 'ai-vector',
            },
            {
              id: 'bg-remove',
              label: 'Background Remove',
              icon: ImageMinus,
              tip: 'Remove backgrounds by color, auto flood-fill, outer edge choke, or AI cutout',
              active: activePrepTool === 'bg-remove',
            },
            {
              id: 'eraser',
              label: 'Eraser',
              icon: Eraser,
              tip: 'Erase parts of the design, halftone dots, or distress borders directly on canvas',
              active: activePrepTool === 'eraser',
            },
            {
              id: 'add-halftone',
              label: 'Add Halftone',
              icon: Grip,
              tip: 'Manually add halftone dots by picking a color or brushing an area (full area or faded edges)',
              active: activePrepTool === 'add-halftone',
            },
            {
              id: 'crop',
              label: 'Crop',
              icon: Crop,
              tip: 'Auto-crop empty space, manually crop a box, or add transparent margins',
              active: activePrepTool === 'crop',
            },
            {
              id: 'brighten',
              label: 'Brighten Design',
              icon: Sun,
              tip: 'Lift overall brightness and white point with live before/after comparison',
              active: activePrepTool === 'brighten',
            },
            {
              id: 'extra-menu',
              label: 'Extra Features',
              icon: Sliders,
              tip: 'Open Color, Clean Up, 17 Effects, Add Mark, and Move Element tools',
              active: isExtraSubToolActive,
            },
          ] as Array<{
            id: PrepToolId;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            iconClass?: string;
            badge?: string;
            tip: string;
            active: boolean;
          }>
        ).map((item) => {
          const Icon = item.icon;
          return (
            <React.Fragment key={item.id}>
              <button
                type="button"
                disabled={!activeDesign}
                onClick={() => onOpenPrepTool(item.id)}
                data-tooltip={item.tip}
                className={`w-full px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors cursor-pointer disabled:opacity-45 ${item.active
                  ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                  : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-hover)]'
                  }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${item.iconClass ?? 'opacity-85'}`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  {item.badge && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide ${item.active
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                        }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  <ChevronRight
                    className={`w-3.5 h-3.5 transition-transform ${item.active ? 'opacity-90 rotate-90' : 'opacity-60'
                      }`}
                  />
                </span>
              </button>
              {item.active && activeToolPanel}
            </React.Fragment>
          );
        })}
      </section>

      {/* Section 5: Garment Variation */}
      <section className="p-4 border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-[var(--text-secondary)] tracking-wide">
            Shirt Variation
          </h2>
          <span className="text-[11px] text-[var(--text-muted)]">2 outputs ready</span>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-lg border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => onChangeVariation('white')}
            data-tooltip="Optimize separation and knockout for light garments"
            className={`py-2 px-3 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${variation === 'white'
              ? 'bg-[#2563EB] text-white'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
          >
            <span
              className="w-3 h-3 rounded-sm bg-[#F4F5F7] border border-neutral-400/60 shrink-0"
              aria-hidden="true"
            />
            <span>White Shirt</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeVariation('black')}
            data-tooltip="Optimize ink contrast and halftone knockout for dark garments"
            className={`py-2 px-3 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${variation === 'black'
              ? 'bg-[#2563EB] text-white'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
          >
            <span
              className="w-3 h-3 rounded-sm bg-[#121418] border border-neutral-500/70 shrink-0"
              aria-hidden="true"
            />
            <span>Black Shirt</span>
          </button>
        </div>

        {/* Separation Profile Switcher for Uploaded Designs */}
        {activeDesign?.isCustomUpload && (
          <div className="mt-3">
            <div className="text-[11px] text-[var(--text-muted)] mb-1.5">
              DTF Separation Profile
            </div>
            <div
              className="grid grid-cols-3 gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]"
              role="group"
              aria-label="DTF Separation Profile"
            >
              {(
                [
                  { id: 'full-color', label: 'Full Color' },
                  { id: 'typographic-graphic', label: 'Logo / Type' },
                  { id: 'shaded-illustration', label: 'Shaded Ink' },
                ] as Array<{ id: DesignKind; label: string }>
              ).map((profile) => {
                const active = activeDesign.kind === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    data-tooltip={`Use ${profile.label} automatic color & halftone separation`}
                    onClick={() => onChangeDesignKind(profile.id)}
                    className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${active
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                  >
                    {profile.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Black Shirt Ink Adaptation Options */}
        {variation === 'black' && activeDesign?.kind === 'typographic-graphic' && (
          <div className="mt-3.5 space-y-2">
            <div className="text-[11px] text-[var(--text-muted)]">Black-Shirt Ink Adaptation</div>
            {(
              [
                {
                  id: 'inverted-white',
                  label: 'Crisp White + Slate',
                  desc:
                    activeDesign.id === 'happy-movers'
                      ? 'Navy becomes soft halftoned white; black fabric knocks through'
                      : 'Dark graphic ink becomes soft halftoned white; black fabric knocks through',
                },
                {
                  id: 'vivid-royal',
                  label: 'Vivid Royal + White Rim',
                  desc:
                    activeDesign.id === 'happy-movers'
                      ? 'Bright cobalt ink with crisp outer contour & white bar text'
                      : 'Vivid lifted color (or cobalt ink) with crisp outer white contour',
                },
                {
                  id: 'athletic-silver',
                  label: 'Athletic Silver-Grey',
                  desc: 'Muted soft-hand silver print with slate accent',
                },
              ] as Array<{ id: BlackShirtTypographicStyle; label: string; desc: string }>
            ).map((opt) => {
              const active = settings.blackShirtTypographicStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-tooltip={`Apply ${opt.label} ink adaptation for dark shirts`}
                  onClick={() =>
                    onChangeSettings({
                      blackShirtTypographicStyle: opt.id,
                      blackShirtKeyline: opt.id === 'vivid-royal',
                    })
                  }
                  className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${active
                    ? 'bg-[var(--bg-selected)] border-[#3B82F6]/70 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                    }`}
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>{opt.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#3B82F6]" />}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
            {(settings.blackShirtKeyline ||
              settings.blackShirtTypographicStyle === 'vivid-royal') &&
              rimThicknessControl}
          </div>
        )}

        {variation === 'black' && activeDesign?.kind === 'shaded-illustration' && (
          <div className="mt-3.5 space-y-2">
            <div className="text-[11px] text-[var(--text-muted)]">
              {activeDesign.id === 'twin-masks'
                ? 'Black-Shirt Mask Separation'
                : 'Black-Shirt Shaded Separation'}
            </div>
            {(
              [
                {
                  id: 'knockout-soft',
                  label: 'Fabric-Knockout Halftone',
                  desc:
                    activeDesign.id === 'twin-masks'
                      ? 'White highlights taper into black fabric; zero heavy black ink in mouths'
                      : 'White highlights taper into black fabric; deep shadows knock out cleanly',
                },
                {
                  id: 'full-ink-halftone',
                  label: 'Full White Base + Ink',
                  desc:
                    activeDesign.id === 'twin-masks'
                      ? 'Solid white mask base with halftoned dark ink shading on top'
                      : 'Solid white base with halftoned dark ink shading on top',
                },
                {
                  id: 'silver-tint-knockout',
                  label: 'Athletic Silver Knockout',
                  desc: 'Metallic silver-white halftone highlights tapering smoothly into dark fabric',
                },
              ] as Array<{ id: BlackShirtIllustrationStyle; label: string; desc: string }>
            ).map((opt) => {
              const active = settings.blackShirtIllustrationStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-tooltip={`Use ${opt.label} separation on dark shirts`}
                  onClick={() => onChangeSettings({ blackShirtIllustrationStyle: opt.id })}
                  className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${active
                    ? 'bg-[var(--bg-selected)] border-[#3B82F6]/70 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                    }`}
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>{opt.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#3B82F6]" />}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}

            <label className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <span>Outer White Silhouette Rim</span>
              <input
                type="checkbox"
                checked={settings.blackShirtKeyline}
                onChange={(e) => onChangeSettings({ blackShirtKeyline: e.target.checked })}
                className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
              />
            </label>
            {settings.blackShirtKeyline && rimThicknessControl}
          </div>
        )}

        {variation === 'black' && activeDesign?.kind === 'full-color' && (
          <div className="mt-3.5 space-y-2">
            <div className="text-[11px] text-[var(--text-muted)]">Black-Shirt Color &amp; Halftone</div>
            {(
              [
                {
                  id: 'knockout-halftone',
                  label: 'Fabric-Knockout Halftone',
                  desc: 'White areas print crisp white; midtones halftone into black cotton; dark/black areas knock out cleanly',
                },
                {
                  id: 'vivid-lift',
                  label: 'Vivid Dark-Lift + White Rim',
                  desc: 'Auto-lifts dark colors & shadows into bright printable ink with crisp white contour',
                },
                {
                  id: 'crisp-white-silver',
                  label: 'Crisp White + Silver Halftone',
                  desc: 'Adapts artwork to crisp halftoned white & metallic silver-slate for dark shirts',
                },
              ] as Array<{ id: BlackShirtColorStyle; label: string; desc: string }>
            ).map((opt) => {
              const active = settings.blackShirtColorStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-tooltip={`Apply ${opt.label} adaptation for dark shirts`}
                  onClick={() =>
                    onChangeSettings({
                      blackShirtColorStyle: opt.id,
                      blackShirtKeyline:
                        opt.id === 'knockout-halftone' || opt.id === 'vivid-lift',
                    })
                  }
                  className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${active
                    ? 'bg-[var(--bg-selected)] border-[#3B82F6]/70 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                    }`}
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>{opt.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#3B82F6]" />}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}

            <label className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <span>Outer White Separation Rim</span>
              <input
                type="checkbox"
                checked={settings.blackShirtKeyline}
                onChange={(e) => onChangeSettings({ blackShirtKeyline: e.target.checked })}
                className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
              />
            </label>
            {(settings.blackShirtKeyline ||
              settings.blackShirtColorStyle === 'vivid-lift') &&
              rimThicknessControl}
          </div>
        )}

        {variation === 'white' && (
          <p className="mt-3 text-[11px] text-[var(--text-muted)] leading-relaxed">
            Background is 100% transparent. White highlights knock out directly to the white garment so no excess white ink stiffens the cotton.
          </p>
        )}
      </section>

      {/* Section 6: Actual Print Size (300 DPI) */}
      <section className="p-4 shrink-0">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-[var(--text-secondary)] tracking-wide">
            Actual Size · 300 DPI
          </h2>
          <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
            11811 px/m
          </span>
        </div>

        {supportsGarmentSizing ? (
          <div className="mb-3 space-y-2.5">
            <div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1.5">
                <span>Apparel Fit</span>
                <span className="font-mono-tabular text-[var(--text-secondary)]">
                  {activeApparelLabel} · {formatLength(effectiveChestInches, unit, 1, 1)} × {formatLength(activeSizeSpec.lengthInches, unit, 1, 1)}
                </span>
              </div>
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]"
                role="group"
                aria-label="Apparel fit selection"
              >
                {(
                  [
                    { id: 'standard', label: 'Standard' },
                    { id: 'oversized', label: 'Oversized' },
                  ] as Array<{ id: GarmentFit; label: string }>
                ).map((opt) => {
                  const selected = garmentFit === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-tooltip={
                        opt.id === 'standard'
                          ? 'Use classic regular-fit garment proportions and print widths'
                          : 'Use wider boxy oversized-fit garment proportions and print widths'
                      }
                      onClick={() => onChangeGarmentFit(opt.id)}
                      className={`py-1.5 px-2 rounded text-xs transition-colors whitespace-nowrap cursor-pointer ${selected
                        ? 'bg-[#2563EB] text-white font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1.5">
                <span>Apparel Size (XS–3XL)</span>
                <span className="font-mono-tabular text-[var(--text-secondary)]">
                  {garmentSize} · {formatCompactLength(effectiveChestInches, unit)}×{formatCompactLength(activeSizeSpec.lengthInches, unit)}
                </span>
              </div>
              <div className="space-y-1">
                <div className="grid grid-cols-4 gap-1">
                  {GARMENT_SIZES.slice(0, 4).map((sz) => {
                    const spec = getGarmentSizeSpec(garmentFit, sz);
                    const selected = garmentSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        data-tooltip={`Set size ${sz} (${formatLength(spec.chestInches + chestOffsetInches, unit, 1, 1)} × ${formatLength(spec.lengthInches, unit, 1, 1)} shirt · ${formatCompactLength(spec.printWidthInches, unit)} print)`}
                        onClick={() => onChangeGarmentSize(sz)}
                        className={`py-1.5 px-1 rounded-md border text-center transition-colors cursor-pointer ${selected
                          ? 'bg-[var(--bg-selected)] border-[#3B82F6] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                          }`}
                      >
                        <div className="text-xs font-semibold leading-tight">{sz}</div>
                        <div className="text-[9.5px] font-mono-tabular text-[var(--text-muted)] mt-0.5 whitespace-nowrap">
                          {formatCompactLength(spec.chestInches + chestOffsetInches, unit)}×{formatCompactLength(spec.lengthInches, unit)}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {GARMENT_SIZES.slice(4).map((sz) => {
                    const spec = getGarmentSizeSpec(garmentFit, sz);
                    const selected = garmentSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        data-tooltip={`Set size ${sz} (${formatLength(spec.chestInches + chestOffsetInches, unit, 1, 1)} × ${formatLength(spec.lengthInches, unit, 1, 1)} shirt · ${formatCompactLength(spec.printWidthInches, unit)} print)`}
                        onClick={() => onChangeGarmentSize(sz)}
                        className={`py-1.5 px-1 rounded-md border text-center transition-colors cursor-pointer ${selected
                          ? 'bg-[var(--bg-selected)] border-[#3B82F6] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                          }`}
                      >
                        <div className="text-xs font-semibold leading-tight">{sz}</div>
                        <div className="text-[9.5px] font-mono-tabular text-[var(--text-muted)] mt-0.5 whitespace-nowrap">
                          {formatCompactLength(spec.chestInches + chestOffsetInches, unit)}×{formatCompactLength(spec.lengthInches, unit)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mb-3 space-y-2.5">
            <div className="px-3 py-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-item)]">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                <span>One Size ({activeApparelLabel})</span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-faint)]">N/A</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-snug">
                Standard & Oversized XS–3XL sizing applies to apparel tops only.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(activeApparelLabel === 'Cap'
                ? [
                  { label: 'Cap Front', width: 4.25 },
                  { label: 'Cap Side', width: 2.5 },
                ]
                : [
                  { label: 'Beanie Cuff', width: 3.5 },
                  { label: 'Beanie Crown', width: 4.5 },
                ]
              ).map((preset) => {
                const isActive = Math.abs(widthInches - preset.width) < 0.05;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    data-tooltip={`Set print width to ${formatCompactLength(preset.width, unit)} for ${preset.label.toLowerCase()}`}
                    onClick={() => onChangeWidthInches(preset.width)}
                    className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${isActive
                      ? 'bg-[var(--bg-selected)] border-[#3B82F6]/70 text-[var(--text-primary)]'
                      : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                      }`}
                  >
                    <div className="text-[11px] font-medium whitespace-nowrap">{preset.label}</div>
                    <div className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                      {formatCompactLength(preset.width, unit)} wide
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 mb-3">
          <div>
            <label
              htmlFor={widthInputId}
              className="block text-[11px] text-[var(--text-muted)] mb-1"
            >
              Width ({unit})
            </label>
            <input
              id={widthInputId}
              type="number"
              min={minDisplayWidth}
              step={stepDisplayWidth}
              value={widthDraft}
              onChange={(e) => {
                setWidthDraft(e.target.value);
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) {
                  const inVal = unitToInches(v, unit);
                  if (inVal >= 0.5) {
                    onChangeWidthInches(inVal);
                  }
                }
              }}
              onBlur={commitWidthDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-full bg-[var(--bg-app)] border border-[var(--border-subtle)] focus:border-[#3B82F6] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--text-primary)] outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={heightDisplayId}
              className="block text-[11px] text-[var(--text-muted)] mb-1"
            >
              Height ({unit})
            </label>
            <input
              id={heightDisplayId}
              type="text"
              readOnly
              value={displayHeightVal}
              className="w-full bg-[var(--bg-item)] border border-[var(--border-subtle)] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--text-muted)] outline-none cursor-default"
            />
          </div>
        </div>

        <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Export Pixels</span>
            <span className="font-mono-tabular text-[var(--text-secondary)]">
              {exportWidthPx} × {exportHeightPx} px
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Print Density</span>
            <span className="font-mono-tabular text-[var(--text-secondary)]">300 DPI exact</span>
          </div>
        </div>
      </section>
    </aside>
  );
};
