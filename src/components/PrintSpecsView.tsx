import React from 'react';
import { Download, FileArchive, FileStack } from 'lucide-react';
import {
  formatDims,
  type DesignAsset,
  type GarmentVariation,
  type HalftoneSettings,
  type MeasurementUnit,
} from '../dtf/types';

export interface DesignSpecSummary {
  design: DesignAsset;
  widthInches: number;
  heightInches: number;
  exportWidthPx: number;
  exportHeightPx: number;
  settings: HalftoneSettings;
  whiteLayersCount: number;
  blackLayersCount: number;
  whiteInkPercent: number | null;
  blackInkPercent: number | null;
}

interface PrintSpecsViewProps {
  summaries: DesignSpecSummary[];
  unit: MeasurementUnit;
  exportingLabel: string | null;
  onExportDesignFile: (
    designId: string,
    variation: GarmentVariation,
    format: 'png' | 'psd'
  ) => void;
  onExportDesignBundle: (designId: string) => void;
  onExportAllBundle: () => void;
}

export const PrintSpecsView: React.FC<PrintSpecsViewProps> = ({
  summaries,
  unit,
  exportingLabel,
  onExportDesignFile,
  onExportDesignBundle,
  onExportAllBundle,
}) => {
  return (
    <main className="flex-1 bg-[var(--bg-app)] overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="max-w-[1180px] mx-auto space-y-6 sm:space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 sm:pb-6 border-b border-[var(--border-subtle)]">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
              DTF Production Sheet & 300 DPI Exports
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1.5 max-w-2xl">
              Every exported PNG embeds a 300 DPI physical resolution header (11,811 px/m) with preserved alpha transparency. Every PSD retains all separated layers for direct adjustment in Photoshop or Photopea.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(exportingLabel) || summaries.length === 0}
            data-tooltip="Download a single ZIP with 300 DPI PNGs and PSDs for every design"
            onClick={onExportAllBundle}
            className="w-full sm:w-auto px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <FileArchive className="w-4 h-4" />
            <span>Download Complete Production ZIP</span>
          </button>
        </div>

        {summaries.length === 0 ? (
          <div className="border border-dashed border-[var(--border-strong)] rounded-xl bg-[var(--bg-panel)] px-6 py-12 text-center">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              No artwork files loaded
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Open the Artwork panel to upload a design and generate 300 DPI production specs.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Stacked Production Cards (< md) */}
            <div className="md:hidden space-y-3">
              {summaries.map((item) => (
                <div
                  key={item.design.id}
                  className="border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-panel)] overflow-hidden"
                >
                  <div className="px-3.5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded bg-white p-1 border border-black/10 shrink-0 flex items-center justify-center">
                        <img
                          src={item.design.sourceUrl}
                          alt={item.design.name}
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {item.design.name}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                          {formatDims(item.widthInches, item.heightInches, unit)} · {item.exportWidthPx}×{item.exportHeightPx} px
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(exportingLabel)}
                      data-tooltip={`Download both White and Black shirt files for ${item.design.shortName}`}
                      onClick={() => onExportDesignBundle(item.design.id)}
                      className="px-2.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <FileArchive className="w-3.5 h-3.5" />
                      <span>ZIP</span>
                    </button>
                  </div>

                  <div className="divide-y divide-[var(--border-subtle)] text-xs">
                    {(
                      [
                        {
                          variation: 'white' as GarmentVariation,
                          label: 'White Shirt Variation',
                          layers: item.whiteLayersCount,
                        },
                        {
                          variation: 'black' as GarmentVariation,
                          label: 'Black Shirt Variation',
                          layers: item.blackLayersCount,
                        },
                      ] as const
                    ).map((row) => (
                      <div
                        key={row.variation}
                        className="px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text-primary)]">
                            {row.label}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                            {item.settings.enabled
                              ? `${item.settings.lpi} LPI · ${item.settings.angle}° · ${row.layers} layers`
                              : `Solid · ${row.layers} layers`}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={Boolean(exportingLabel)}
                            data-tooltip={`Download ${item.design.shortName} ${row.variation}-shirt 300 DPI PNG`}
                            onClick={() =>
                              onExportDesignFile(item.design.id, row.variation, 'png')
                            }
                            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PNG</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(exportingLabel)}
                            data-tooltip={`Download ${item.design.shortName} ${row.variation}-shirt layered 300 DPI PSD`}
                            onClick={() =>
                              onExportDesignFile(item.design.id, row.variation, 'psd')
                            }
                            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <FileStack className="w-3.5 h-3.5" />
                            <span>PSD</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop & Tablet High-Density Production Table (md+) */}
            <div className="hidden md:block border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-panel)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-muted)] bg-[var(--bg-subbar)]">
                      <th className="py-3 px-4">Artwork & Variation</th>
                      <th className="py-3 px-4">Actual Size ({unit})</th>
                      <th className="py-3 px-4">300 DPI Pixels</th>
                      <th className="py-3 px-4">Halftone Screen</th>
                      <th className="py-3 px-4 text-right">Layers</th>
                      <th className="py-3 px-4 text-right">Direct Export</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                    {summaries.map((item) => (
                      <React.Fragment key={item.design.id}>
                        {/* White Shirt Row */}
                        <tr className="hover:bg-[var(--bg-row-hover)] transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded bg-white p-1 border border-black/10 shrink-0 flex items-center justify-center">
                                <img
                                  src={item.design.sourceUrl}
                                  alt={item.design.name}
                                  referrerPolicy="no-referrer"
                                  className="max-w-full max-h-full object-contain"
                                />
                              </div>
                              <div>
                                <div className="font-medium text-[var(--text-primary)]">
                                  {item.design.name}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                  White Shirt Variation · Transparent background
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                            {formatDims(item.widthInches, item.heightInches, unit)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                            {item.exportWidthPx} × {item.exportHeightPx} px
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                            {item.settings.enabled
                              ? `${item.settings.lpi} LPI · ${item.settings.angle}° · ${item.settings.softnessVentilation}% open`
                              : 'Off'}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] text-right">
                            {item.whiteLayersCount}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={Boolean(exportingLabel)}
                                data-tooltip={`Download ${item.design.shortName} white-shirt 300 DPI PNG`}
                                onClick={() =>
                                  onExportDesignFile(item.design.id, 'white', 'png')
                                }
                                className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PNG</span>
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(exportingLabel)}
                                data-tooltip={`Download ${item.design.shortName} white-shirt layered 300 DPI PSD`}
                                onClick={() =>
                                  onExportDesignFile(item.design.id, 'white', 'psd')
                                }
                                className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <FileStack className="w-3.5 h-3.5" />
                                <span>PSD</span>
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Black Shirt Row */}
                        <tr className="hover:bg-[var(--bg-row-hover)] transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded bg-[#121418] p-1 border border-[#2F3646] shrink-0 flex items-center justify-center">
                                <img
                                  src={item.design.sourceUrl}
                                  alt={`${item.design.name} black shirt`}
                                  referrerPolicy="no-referrer"
                                  className={`max-w-full max-h-full object-contain ${item.design.kind !== 'full-color' ||
                                      item.settings.blackShirtColorStyle === 'crisp-white-silver'
                                      ? 'invert'
                                      : ''
                                    }`}
                                />
                              </div>
                              <div>
                                <div className="font-medium text-[var(--text-primary)]">
                                  {item.design.name}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                  Black Shirt Variation · Fabric-knockout halftone
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                            {formatDims(item.widthInches, item.heightInches, unit)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                            {item.exportWidthPx} × {item.exportHeightPx} px
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                            {item.settings.enabled
                              ? `${item.settings.lpi} LPI · ${item.settings.angle}° · ${item.settings.softnessVentilation}% open`
                              : 'Off'}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)] text-right">
                            {item.blackLayersCount}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={Boolean(exportingLabel)}
                                data-tooltip={`Download ${item.design.shortName} black-shirt 300 DPI PNG`}
                                onClick={() =>
                                  onExportDesignFile(item.design.id, 'black', 'png')
                                }
                                className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PNG</span>
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(exportingLabel)}
                                data-tooltip={`Download ${item.design.shortName} black-shirt layered 300 DPI PSD`}
                                onClick={() =>
                                  onExportDesignFile(item.design.id, 'black', 'psd')
                                }
                                className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <FileStack className="w-3.5 h-3.5" />
                                <span>PSD</span>
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(exportingLabel)}
                                data-tooltip={`Download both White and Black shirt files for ${item.design.shortName}`}
                                onClick={() => onExportDesignBundle(item.design.id)}
                                className="px-2.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <FileArchive className="w-3.5 h-3.5" />
                                <span>ZIP</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* DTF Pre-Press & Heat Press Guidelines */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
          <div className="border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-panel)] p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              1. RIP Software Setup
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-2 leading-relaxed">
              Import the 300 DPI transparent PNG directly into CADlink Digital Factory, AcroRIP, or Maintop. Set white underbase choke to 1–2 px and mirror horizontally before printing to matte PET film.
            </p>
          </div>
          <div className="border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-panel)] p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              2. Halftone Wash Durability
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-2 leading-relaxed">
              Hard 1-bit DTF alpha removes semi-transparent fade pixels so TPU adhesive powder bonds strictly to solid halftone dots. Keeping LPI between 34 and 44 maintains soft fabric drape across washes.
            </p>
          </div>
          <div className="border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-panel)] p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              3. Heat Press Application
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-2 leading-relaxed">
              Pre-press cotton or poly-cotton garments 5 seconds to remove moisture. Press at 305°F–315°F for 12–15 seconds with medium-firm pressure, cool completely, peel film, and repress 5 seconds with parchment.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
};
