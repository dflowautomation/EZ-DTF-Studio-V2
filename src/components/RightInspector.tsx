import React, { useId, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileStack,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  DotShape,
  GarmentVariation,
  HalftoneSettings,
  RenderedLayer,
  RenderMetrics,
} from '../dtf/types';

interface RightInspectorProps {
  variation: GarmentVariation;
  settings: HalftoneSettings;
  onChangeSettings: (patch: Partial<HalftoneSettings>) => void;
  onResetSettings: () => void;
  layers: RenderedLayer[];
  soloLayerId: string | null;
  onToggleLayerVisible: (layerId: string) => void;
  onChangeLayerOpacity: (layerId: string, opacity: number) => void;
  onToggleSoloLayer: (layerId: string) => void;
  onResetLayers: () => void;
  onDownloadSingleLayer: (layerId: string) => void;
  metrics: RenderMetrics | null;
  exportingLabel: string | null;
  onExportPng: () => void;
  onExportPsd: () => void;
  onExportBothShirtsZip: () => void;
  onOpenRipModal?: () => void;
  ripHotFolderConnected?: boolean;
  hasManualHalftones?: boolean;
  onCloseDrawer?: () => void;
}

const ANGLES = [45, 22.5, 30, 0];
const SHAPES: Array<{ id: DotShape; label: string }> = [
  { id: 'circle', label: 'Round' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'diamond', label: 'Diamond' },
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  variation,
  settings,
  onChangeSettings,
  onResetSettings,
  layers,
  soloLayerId,
  onToggleLayerVisible,
  onChangeLayerOpacity,
  onToggleSoloLayer,
  onResetLayers,
  onDownloadSingleLayer,
  metrics,
  exportingLabel,
  onExportPng,
  onExportPsd,
  onExportBothShirtsZip,
  onOpenRipModal,
  ripHotFolderConnected = false,
  hasManualHalftones = false,
  onCloseDrawer,
}) => {
  const controlsActive = settings.enabled || Boolean(hasManualHalftones);
  const [activeTab, setActiveTab] = useState<'halftone' | 'layers'>('halftone');
  const [expandedLayerId, setExpandedLayerId] = useState<string | null>(null);
  const lpiId = useId();
  const ventilationId = useId();
  const thresholdId = useId();

  // Photoshop-style display: topmost composited layer appears at the top of the list
  const displayLayers = [...layers].reverse();

  return (
    <aside className="w-[min(320px,88vw)] xl:w-[312px] h-full shrink-0 bg-[var(--bg-panel)] border-l border-[var(--border-subtle)] flex flex-col">
      {onCloseDrawer && (
        <div className="xl:hidden px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between shrink-0">
          <span className="text-xs font-semibold text-[var(--text-primary)] tracking-wide">
            Halftone, Layers & Export
          </span>
          <button
            type="button"
            aria-label="Close inspector panel"
            data-tooltip="Close halftone and export drawer"
            onClick={onCloseDrawer}
            className="p-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Inspector Tab Switcher */}
      <div className="p-3 border-b border-[var(--border-subtle)]">
        <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-lg border border-[var(--border-subtle)]">
          <button
            type="button"
            data-tooltip="Adjust halftone screen density, angle, and DTF safeguards"
            onClick={() => setActiveTab('halftone')}
            className={`py-1.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'halftone'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Halftone & Ink
          </button>
          <button
            type="button"
            data-tooltip="Inspect, toggle, solo, or download separated ink layers"
            onClick={() => setActiveTab('layers')}
            className={`py-1.5 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'layers'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Layers ({layers.length})
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'halftone' ? (
          <div className="space-y-5">
            {/* Master Halftone Toggle */}
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Dark-Area Halftone
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {hasManualHalftones
                    ? 'Controls auto & manual halftones live'
                    : 'Softens heavy ink on fabric'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.enabled}
                data-tooltip={
                  settings.enabled
                    ? 'Disable dark-area halftone screening'
                    : 'Enable dark-area halftone screening for softer hand-feel'
                }
                onClick={() => onChangeSettings({ enabled: !settings.enabled })}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  settings.enabled ? 'bg-[#2563EB]' : 'bg-[var(--toggle-off)]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    settings.enabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div
              inert={!controlsActive ? true : undefined}
              className={controlsActive ? 'space-y-4' : 'space-y-4 opacity-45 pointer-events-none'}
            >
              {/* LPI Frequency */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor={lpiId} className="text-[var(--text-secondary)]">
                    Screen Frequency
                  </label>
                  <span className="font-mono-tabular text-[var(--text-primary)]">
                    {settings.lpi} LPI
                  </span>
                </div>
                <input
                  id={lpiId}
                  type="range"
                  disabled={!controlsActive}
                  min={24}
                  max={54}
                  step={1}
                  value={settings.lpi}
                  onChange={(e) => onChangeSettings({ lpi: Number(e.target.value) })}
                  className="w-full studio-slider"
                />
                <div className="flex justify-between text-[11px] text-[var(--text-faint)] mt-1">
                  <span>24 LPI (Bold dots)</span>
                  <span>DTF ideal: 34–44</span>
                </div>
              </div>

              {/* Softness Ventilation */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor={ventilationId} className="text-[var(--text-secondary)]">
                    Soft-Hand Ventilation
                  </label>
                  <span className="font-mono-tabular text-[var(--text-primary)]">
                    {settings.softnessVentilation}%
                  </span>
                </div>
                <input
                  id={ventilationId}
                  type="range"
                  disabled={!controlsActive}
                  min={12}
                  max={55}
                  step={1}
                  value={settings.softnessVentilation}
                  onChange={(e) =>
                    onChangeSettings({ softnessVentilation: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
                <div className="flex justify-between text-[11px] text-[var(--text-faint)] mt-1">
                  <span>Denser ink</span>
                  <span>Softer breathability</span>
                </div>
              </div>

              {/* Darkness Threshold */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor={thresholdId} className="text-[var(--text-secondary)]">
                    Darkness Threshold
                  </label>
                  <span className="font-mono-tabular text-[var(--text-primary)]">
                    {settings.darkThreshold}%
                  </span>
                </div>
                <input
                  id={thresholdId}
                  type="range"
                  disabled={!controlsActive}
                  min={35}
                  max={85}
                  step={1}
                  value={settings.darkThreshold}
                  onChange={(e) =>
                    onChangeSettings({ darkThreshold: Number(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>

              {/* Screen Angle */}
              <div>
                <div className="text-xs text-[var(--text-secondary)] mb-1.5">Screen Angle</div>
                <div className="grid grid-cols-4 gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
                  {ANGLES.map((angle) => (
                    <button
                      key={angle}
                      type="button"
                      data-tooltip={`Set halftone screen rotation to ${angle}°`}
                      onClick={() => onChangeSettings({ angle })}
                      className={`py-1.5 rounded text-xs font-mono-tabular transition-colors cursor-pointer ${
                        settings.angle === angle
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {angle}°
                    </button>
                  ))}
                </div>
              </div>

              {/* Dot Geometry */}
              <div>
                <div className="text-xs text-[var(--text-secondary)] mb-1.5">Dot Geometry</div>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
                  {SHAPES.map((shape) => (
                    <button
                      key={shape.id}
                      type="button"
                      data-tooltip={`Use ${shape.label.toLowerCase()} halftone dots`}
                      onClick={() => onChangeSettings({ dotShape: shape.id })}
                      className={`py-1.5 rounded text-xs transition-colors cursor-pointer ${
                        settings.dotShape === shape.id
                          ? 'bg-[#2563EB] text-white font-medium'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {shape.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* DTF Quality Safeguards */}
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
              <label className="flex items-start justify-between gap-3 cursor-pointer select-none">
                <div>
                  <div className="text-xs text-[var(--text-primary)] font-medium">
                    Protect Fine Edges & Text
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    Keeps thin lettering and outlines solid while halftoning heavy dark fills
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.protectFineEdges}
                  onChange={(e) =>
                    onChangeSettings({ protectFineEdges: e.target.checked })
                  }
                  className="mt-0.5 w-4 h-4 accent-[#2563EB] rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer select-none">
                <div>
                  <div className="text-xs text-[var(--text-primary)] font-medium">
                    Hard DTF Alpha
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    Eliminates semi-transparent pixels that cause white underbase powder halos
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.hardAlphaDTF}
                  onChange={(e) =>
                    onChangeSettings({ hardAlphaDTF: e.target.checked })
                  }
                  className="mt-0.5 w-4 h-4 accent-[#2563EB] rounded cursor-pointer shrink-0"
                />
              </label>

              <button
                type="button"
                data-tooltip="Restore recommended halftone defaults for this artwork"
                onClick={onResetSettings}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors pt-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Halftone Defaults</span>
              </button>
            </div>
          </div>
        ) : (
          /* Layers Panel */
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[var(--text-muted)]">
                Preserved in PSD & Layer PNGs
              </span>
              <button
                type="button"
                data-tooltip="Restore default visibility and opacity for all layers"
                onClick={onResetLayers}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Reset Stack
              </button>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              {displayLayers.map((layer) => {
                const isSolo = soloLayerId === layer.id;
                const isExpanded = expandedLayerId === layer.id;
                const effectivelyVisible = soloLayerId
                  ? isSolo
                  : layer.visible;

                return (
                  <div key={layer.id} className="py-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Toggle visibility for ${layer.name}`}
                        data-tooltip={
                          effectivelyVisible
                            ? `Hide ${layer.name} layer`
                            : `Show ${layer.name} layer`
                        }
                        onClick={() => onToggleLayerVisible(layer.id)}
                        className={`p-1 rounded transition-colors cursor-pointer shrink-0 ${
                          effectivelyVisible
                            ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            : 'text-[var(--text-faint)] hover:text-[var(--text-secondary)]'
                        }`}
                      >
                        {effectivelyVisible ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <span
                        className="w-3.5 h-3.5 rounded-sm border border-neutral-500/50 shrink-0"
                        style={{ backgroundColor: layer.swatchHex }}
                        aria-hidden="true"
                      />

                      <button
                        type="button"
                        data-tooltip={
                          isExpanded
                            ? `Collapse ${layer.name} opacity controls`
                            : `Expand ${layer.name} details and opacity slider`
                        }
                        onClick={() =>
                          setExpandedLayerId(isExpanded ? null : layer.id)
                        }
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div
                          className={`text-xs font-medium truncate ${
                            effectivelyVisible ? 'text-[var(--text-primary)]' : 'text-[var(--text-faint)]'
                          }`}
                        >
                          {layer.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular mt-0.5 truncate">
                          {layer.hasHalftone ? 'Halftoned' : 'Solid'} ·{' '}
                          {layer.coveragePercent.toFixed(1)}% ink
                        </div>
                      </button>

                      <button
                        type="button"
                        data-tooltip={
                          isSolo
                            ? `Exit solo mode for ${layer.name}`
                            : `Isolate ${layer.name} to inspect it alone`
                        }
                        onClick={() => onToggleSoloLayer(layer.id)}
                        className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${
                          isSolo
                            ? 'bg-[#2563EB] text-white'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active)]'
                        }`}
                      >
                        Solo
                      </button>

                      <button
                        type="button"
                        aria-label={`Download ${layer.name} PNG`}
                        data-tooltip={`Download ${layer.name} as a 300 DPI transparent PNG`}
                        onClick={() => onDownloadSingleLayer(layer.id)}
                        disabled={Boolean(exportingLabel)}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="mt-2.5 pl-7 pr-1 space-y-2">
                        <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                          {layer.role}
                        </p>
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
                            <span>Layer Opacity</span>
                            <span className="font-mono-tabular text-[var(--text-primary)]">
                              {layer.opacity}%
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label={`${layer.name} opacity`}
                            min={0}
                            max={100}
                            step={5}
                            value={layer.opacity}
                            onChange={(e) =>
                              onChangeLayerOpacity(layer.id, Number(e.target.value))
                            }
                            className="w-full studio-slider"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Pinned Export Dock */}
      <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] space-y-3">
        {metrics && (
          <div className="grid grid-cols-3 gap-2 pb-3 border-b border-[var(--border-subtle)] text-left">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Ink Area</div>
              <div className="text-xs font-mono-tabular text-[var(--text-primary)] font-medium mt-0.5">
                {metrics.totalInkPercent.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Open Fabric</div>
              <div className="text-xs font-mono-tabular text-[var(--text-primary)] font-medium mt-0.5">
                {metrics.openFabricPercent.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Output</div>
              <div className="text-xs font-mono-tabular text-[var(--text-primary)] font-medium mt-0.5">
                300 DPI
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={Boolean(exportingLabel)}
          data-tooltip={`Export the ${variation === 'white' ? 'white-shirt' : 'black-shirt'} transfer as a print-ready 300 DPI PNG`}
          onClick={onExportPng}
          className="w-full py-2.5 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>
            Download 300 DPI PNG ({variation === 'white' ? 'White' : 'Black'} Shirt)
          </span>
        </button>

        {onOpenRipModal && (
          <button
            type="button"
            disabled={Boolean(exportingLabel)}
            data-tooltip="Configure RIP profile, spot white channel, and send directly to your RIP Hot Folder"
            onClick={onOpenRipModal}
            className="w-full py-2 px-3 rounded-lg bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] disabled:opacity-60 text-[var(--text-primary)] text-xs font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>Send to RIP</span>
            {ripHotFolderConnected && (
              <span
                aria-label="Hot Folder connected"
                className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
              />
            )}
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={Boolean(exportingLabel)}
            data-tooltip="Export an editable 300 DPI Photoshop PSD with separated ink layers"
            onClick={onExportPsd}
            className="py-2 px-3 rounded-lg bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] disabled:opacity-60 text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileStack className="w-3.5 h-3.5" />
            <span>Layered PSD</span>
          </button>
          <button
            type="button"
            disabled={Boolean(exportingLabel)}
            data-tooltip="Download a ZIP containing both White and Black shirt PNGs and PSDs"
            onClick={onExportBothShirtsZip}
            className="py-2 px-3 rounded-lg bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] disabled:opacity-60 text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileArchive className="w-3.5 h-3.5" />
            <span>Both Shirts ZIP</span>
          </button>
        </div>

        {exportingLabel && (
          <div className="text-[11px] text-[var(--text-secondary)] text-center font-mono-tabular truncate">
            {exportingLabel}
          </div>
        )}
      </div>
    </aside>
  );
};
