import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FolderCheck,
  FolderOpen,
  History,
  Loader2,
  Printer,
  RotateCcw,
  Send,
  Trash2,
  Unlink,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DesignAsset,
  GarmentVariation,
  HalftoneSettings,
  LayerOverride,
} from '../dtf/types';
import {
  RIP_PRESETS,
  formatRipFilename,
  getPresetForSoftware,
  type RipJobRecord,
  type RipOutputFormat,
  type RipProfile,
} from '../dtf/ripTypes';
import {
  clearRipHotFolder,
  clearRipJobHistory,
  getRipHotFolderHandle,
  isHotFolderSupported,
  loadRipJobHistory,
  pickRipHotFolder,
  verifyFolderPermission,
} from '../dtf/ripStorage';
import { dispatchToRip, runRipPreflight } from '../dtf/ripEngine';

interface RipIntegrationModalProps {
  open: boolean;
  onClose: () => void;
  design: DesignAsset | null;
  variation: GarmentVariation;
  settings: HalftoneSettings;
  widthInches: number;
  heightInches: number;
  hasSemiTransparentPixels: boolean;
  layerOverrides: Record<string, LayerOverride>;
  profiles: RipProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onUpdateProfile: (profile: RipProfile) => void;
  onResetProfilePreset: (id: string) => void;
  jobs: RipJobRecord[];
  onJobsChange: (jobs: RipJobRecord[]) => void;
  onNotify: (msg: string) => void;
}

const DPI_OPTIONS: Array<300 | 360 | 600> = [300, 360, 600];

const FORMAT_SHORT_LABELS: Record<RipOutputFormat, string> = {
  png: 'PNG',
  'tiff-rgba': 'TIFF RGBA',
  'tiff-spot-white': 'TIFF + Spot',
  psd: 'PSD',
};

export const RipIntegrationModal: React.FC<RipIntegrationModalProps> = ({
  open,
  onClose,
  design,
  variation,
  settings,
  widthInches,
  heightInches,
  hasSemiTransparentPixels,
  layerOverrides,
  profiles,
  activeProfileId,
  onSelectProfile,
  onUpdateProfile,
  onResetProfilePreset,
  jobs,
  onJobsChange,
  onNotify,
}) => {
  const titleId = useId();
  const profileSelectId = useId();
  const formatSelectId = useId();
  const spotNameId = useId();
  const copiesId = useId();

  const [hasLiveHandle, setHasLiveHandle] = useState<boolean>(false);
  const [liveFolderName, setLiveFolderName] = useState<string | null>(null);
  const [checkingHandle, setCheckingHandle] = useState<boolean>(false);
  const [needsPermission, setNeedsPermission] = useState<boolean>(false);
  const [dispatching, setDispatching] = useState<boolean>(false);
  const [progressLabel, setProgressLabel] = useState<string>('');
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? RIP_PRESETS[0],
    [profiles, activeProfileId]
  );

  const formatOptions: Array<{
    id: RipOutputFormat;
    label: string;
    hint: string;
  }> = [
    {
      id: 'png',
      label: `${activeProfile.dpi} DPI PNG`,
      hint: 'Universal transparent transfer PNG (CADlink, AcroRIP)',
    },
    {
      id: 'tiff-rgba',
      label: `${activeProfile.dpi} DPI TIFF (RGBA)`,
      hint: 'Unflattened RGBA TIFF with embedded print DPI',
    },
    {
      id: 'tiff-spot-white',
      label: `${activeProfile.dpi} DPI TIFF + Spot White (${activeProfile.spotChannelName || 'W1'})`,
      hint: '5-channel TIFF with choked white underbase alpha channel',
    },
    {
      id: 'psd',
      label: `${activeProfile.dpi} DPI PSD`,
      hint: 'Layered Photoshop PSD with dedicated White Underbase layer',
    },
  ];

  const folderSupported = isHotFolderSupported();
  const isSpotFormat =
    activeProfile.format === 'tiff-spot-white' || activeProfile.format === 'psd';

  const isModifiedFromPreset = useMemo(() => {
    if (activeProfile.software === 'custom') return false;
    const preset = getPresetForSoftware(activeProfile.software);
    return (
      activeProfile.format !== preset.format ||
      activeProfile.dpi !== preset.dpi ||
      activeProfile.mirrorHorizontal !== preset.mirrorHorizontal ||
      activeProfile.whiteChokePx !== preset.whiteChokePx ||
      activeProfile.whiteDensityPct !== preset.whiteDensityPct ||
      activeProfile.spotChannelName !== preset.spotChannelName ||
      activeProfile.includeSidecarTicket !== preset.includeSidecarTicket ||
      activeProfile.copies !== preset.copies
    );
  }, [activeProfile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!dispatching) onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, dispatching, onClose]);

  useEffect(() => {
    if (!open) return;
    setDispatchError(null);
    let cancelled = false;

    if (!folderSupported) {
      setHasLiveHandle(false);
      setLiveFolderName(null);
      setNeedsPermission(false);
      return;
    }

    setCheckingHandle(true);
    getRipHotFolderHandle(activeProfile.id)
      .then(async (handle) => {
        if (cancelled) return;
        if (!handle) {
          setHasLiveHandle(false);
          setLiveFolderName(null);
          setNeedsPermission(false);
          return;
        }
        const permitted = await verifyFolderPermission(handle, false).catch(() => false);
        if (cancelled) return;
        setHasLiveHandle(true);
        setLiveFolderName(handle.name || activeProfile.linkedFolderName || 'Linked Folder');
        setNeedsPermission(!permitted);
      })
      .catch(() => {
        if (!cancelled) {
          setHasLiveHandle(false);
          setLiveFolderName(null);
          setNeedsPermission(false);
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingHandle(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeProfile.id, activeProfile.linkedFolderName, folderSupported]);

  const preflight = useMemo(
    () =>
      runRipPreflight({
        widthInches,
        heightInches,
        profile: activeProfile,
        hasSemiTransparentPixels,
        hotFolderConnected: hasLiveHandle,
      }),
    [widthInches, heightInches, activeProfile, hasSemiTransparentPixels, hasLiveHandle]
  );

  const previewFilename = useMemo(
    () =>
      formatRipFilename(activeProfile.filenameTemplate, {
        slug: design?.fileSlug ?? 'artwork',
        variation,
        widthInches,
        dpi: activeProfile.dpi,
        copies: activeProfile.copies,
        format: activeProfile.format,
      }),
    [
      activeProfile.filenameTemplate,
      activeProfile.dpi,
      activeProfile.copies,
      activeProfile.format,
      design?.fileSlug,
      variation,
      widthInches,
    ]
  );

  if (!open) return null;

  const patchProfile = (patch: Partial<RipProfile>) => {
    onUpdateProfile({
      ...activeProfile,
      ...patch,
    });
  };

  const handleConnectHotFolder = async () => {
    if (!folderSupported) return;
    setDispatchError(null);
    try {
      const picked = await pickRipHotFolder(activeProfile.id);
      if (!picked) return;
      setHasLiveHandle(true);
      setLiveFolderName(picked.name);
      setNeedsPermission(false);
      patchProfile({ linkedFolderName: picked.name });
      onNotify(`Linked Hot Folder "${picked.name}" to ${activeProfile.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect Hot Folder';
      setDispatchError(msg);
    }
  };

  const handleDisconnectHotFolder = async () => {
    setDispatchError(null);
    try {
      await clearRipHotFolder(activeProfile.id);
      setHasLiveHandle(false);
      setLiveFolderName(null);
      setNeedsPermission(false);
      patchProfile({ linkedFolderName: undefined });
      onNotify(`Disconnected Hot Folder for ${activeProfile.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to disconnect Hot Folder';
      setDispatchError(msg);
    }
  };

  const handleDispatch = async () => {
    if (!design || dispatching) return;
    setDispatching(true);
    setDispatchError(null);
    setProgressLabel('Preparing RIP output...');
    try {
      const record = await dispatchToRip({
        design,
        variation,
        settings,
        widthInches,
        layerOverrides,
        profile: activeProfile,
        onProgress: setProgressLabel,
      });
      onJobsChange(loadRipJobHistory());
      if (record.status === 'sent') {
        const dest =
          record.delivery === 'hot-folder'
            ? `Hot Folder (${liveFolderName || activeProfile.linkedFolderName || 'RIP'})`
            : 'Downloads';
        onNotify(`Sent ${record.filename} to ${dest}`);
      } else {
        const errMsg = record.errorMessage || 'RIP dispatch failed';
        setDispatchError(errMsg);
        onNotify(errMsg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to dispatch file to RIP';
      onJobsChange(loadRipJobHistory());
      setDispatchError(msg);
      onNotify(msg);
    } finally {
      setDispatching(false);
      setProgressLabel('');
    }
  };

  const handleClearHistory = () => {
    clearRipJobHistory();
    onJobsChange([]);
    onNotify('Cleared RIP job history');
  };

  const formatDurationLabel = (ts: number) => {
    try {
      return new Date(ts).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !dispatching) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[calc(100dvh-24px)] flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#2563EB]/15 border border-[#3B82F6]/30 text-[#3B82F6] flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Send to RIP Software
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {design
                  ? `${design.shortName} · ${variation === 'white' ? 'White Shirt' : 'Black Shirt'} Transfer`
                  : 'Configure RIP profile & Hot Folder output'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={dispatching}
            aria-label="Close Send to RIP dialog"
            data-tooltip="Close Send to RIP dialog (Esc)"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* 1. RIP Profile Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={profileSelectId}
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                Target RIP Software Profile
              </label>
              <button
                type="button"
                disabled={!isModifiedFromPreset || dispatching}
                data-tooltip="Restore default format, mirror, and underbase settings for this RIP preset"
                onClick={() => onResetProfilePreset(activeProfile.id)}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Preset</span>
              </button>
            </div>
            <select
              id={profileSelectId}
              value={activeProfile.id}
              disabled={dispatching}
              onChange={(e) => onSelectProfile(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs font-medium text-[var(--text-primary)] outline-none cursor-pointer"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.linkedFolderName ? ` — 📁 ${p.linkedFolderName}` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Hot Folder Connection Card */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {hasLiveHandle ? (
                  <FolderCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <FolderOpen className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                )}
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  RIP Hot Folder
                </span>
                {checkingHandle ? (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--bg-btn)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                    Checking...
                  </span>
                ) : hasLiveHandle ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 max-w-[220px] truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate">{liveFolderName || 'Connected'}</span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                    Download Fallback Mode
                  </span>
                )}
              </div>

              {folderSupported && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={dispatching}
                    data-tooltip="Choose a local Hot Folder watched by your RIP software"
                    onClick={handleConnectHotFolder}
                    className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#3B82F6]" />
                    <span>{hasLiveHandle ? 'Change Folder' : 'Connect Hot Folder'}</span>
                  </button>
                  {hasLiveHandle && (
                    <button
                      type="button"
                      disabled={dispatching}
                      data-tooltip="Unlink this Hot Folder and revert to browser download"
                      onClick={handleDisconnectHotFolder}
                      className="px-2 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Unlink className="w-3 h-3" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {!folderSupported ? (
              <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                Direct Hot Folder writing is unavailable in this browser (requires Chrome or Edge
                File System Access API). Files will download directly for manual import into your
                RIP queue.
              </p>
            ) : hasLiveHandle ? (
              <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                {needsPermission
                  ? 'Browser write permission will be requested when dispatching to this Hot Folder.'
                  : `Files write directly into "${liveFolderName}" for automatic RIP pickup.`}
              </p>
            ) : (
              <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                Link your RIP&apos;s watched Hot Folder for 1-click queue import, or dispatch now
                in Download Fallback Mode.
              </p>
            )}
          </div>

          {/* 3. Pre-Press Controls */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subbar)] p-3.5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Output Format */}
              <div className="space-y-1.5">
                <label
                  htmlFor={formatSelectId}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Output Format
                </label>
                <select
                  id={formatSelectId}
                  value={activeProfile.format}
                  disabled={dispatching}
                  onChange={(e) =>
                    patchProfile({ format: e.target.value as RipOutputFormat })
                  }
                  className="w-full px-2.5 py-1.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] outline-none cursor-pointer"
                >
                  {formatOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                  {formatOptions.find((o) => o.id === activeProfile.format)?.hint}
                </p>
              </div>

              {/* DPI Selector */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  Print Resolution (DPI)
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
                  {DPI_OPTIONS.map((dpi) => (
                    <button
                      key={dpi}
                      type="button"
                      disabled={dispatching}
                      data-tooltip={`Render RIP output at ${dpi} DPI`}
                      onClick={() => patchProfile({ dpi })}
                      className={`py-1.5 rounded text-xs font-mono-tabular transition-colors cursor-pointer ${
                        activeProfile.dpi === dpi
                          ? 'bg-[#2563EB] text-white font-medium'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {dpi}
                    </button>
                  ))}
                </div>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                  300 DPI is standard; 360/600 DPI matches Epson/Hoson heads
                </p>
              </div>
            </div>

            {/* Horizontal Mirror + Copies + Sidecar Ticket */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)] items-center">
              {/* Mirror Horizontal */}
              <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none sm:col-span-1">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Mirror Horizontal
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    Flip for DTF film
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={activeProfile.mirrorHorizontal}
                  disabled={dispatching}
                  onChange={(e) => patchProfile({ mirrorHorizontal: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer shrink-0"
                />
              </label>

              {/* Include JSON Job Ticket */}
              <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none sm:col-span-1">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    JSON Job Ticket
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    Sidecar metadata
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={activeProfile.includeSidecarTicket}
                  disabled={dispatching}
                  onChange={(e) => patchProfile({ includeSidecarTicket: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer shrink-0"
                />
              </label>

              {/* Copies */}
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <label
                  htmlFor={copiesId}
                  className="text-xs font-medium text-[var(--text-secondary)]"
                >
                  Copies
                </label>
                <input
                  id={copiesId}
                  type="number"
                  min={1}
                  max={99}
                  disabled={dispatching}
                  value={activeProfile.copies}
                  onChange={(e) => {
                    const parsed = Math.max(1, Math.min(99, Math.round(Number(e.target.value) || 1)));
                    patchProfile({ copies: parsed });
                  }}
                  className="w-16 px-2 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs font-mono-tabular text-center text-[var(--text-primary)] outline-none"
                />
              </div>
            </div>

            {/* Spot White / Underbase Controls (TIFF + Spot White & PSD) */}
            {isSpotFormat && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Spot White Underbase Settings
                  </span>
                  <span className="text-[10.5px] text-[var(--text-muted)]">
                    Active for {activeProfile.format === 'psd' ? 'PSD' : 'Spot TIFF'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-start">
                  {/* White Underbase Choke */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[var(--text-secondary)]">White Choke</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {activeProfile.whiteChokePx} px
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="White underbase choke pixels"
                      min={0}
                      max={4}
                      step={1}
                      disabled={dispatching}
                      value={activeProfile.whiteChokePx}
                      onChange={(e) =>
                        patchProfile({ whiteChokePx: Number(e.target.value) })
                      }
                      className="w-full studio-slider"
                    />
                    <div className="flex justify-between text-[10px] text-[var(--text-faint)] mt-0.5">
                      <span>0 px</span>
                      <span>4 px inward</span>
                    </div>
                  </div>

                  {/* White Ink Density */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[var(--text-secondary)]">White Density</span>
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {activeProfile.whiteDensityPct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="White ink density percentage"
                      min={50}
                      max={100}
                      step={5}
                      disabled={dispatching}
                      value={activeProfile.whiteDensityPct}
                      onChange={(e) =>
                        patchProfile({ whiteDensityPct: Number(e.target.value) })
                      }
                      className="w-full studio-slider"
                    />
                    <div className="flex justify-between text-[10px] text-[var(--text-faint)] mt-0.5">
                      <span>50%</span>
                      <span>100% solid</span>
                    </div>
                  </div>

                  {/* Spot Channel Name */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={spotNameId} className="text-[var(--text-secondary)]">
                        Spot Channel
                      </label>
                      <div className="flex items-center gap-1">
                        {(['W1', 'Spot1'] as const).map((presetName) => (
                          <button
                            key={presetName}
                            type="button"
                            disabled={dispatching}
                            onClick={() => patchProfile({ spotChannelName: presetName })}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular cursor-pointer transition-colors ${
                              activeProfile.spotChannelName === presetName
                                ? 'bg-[#2563EB] text-white'
                                : 'bg-[var(--bg-btn)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {presetName}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      id={spotNameId}
                      type="text"
                      maxLength={16}
                      disabled={dispatching}
                      value={activeProfile.spotChannelName}
                      onChange={(e) =>
                        patchProfile({ spotChannelName: e.target.value.trim() || 'W1' })
                      }
                      className="w-full px-2.5 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs font-mono-tabular text-[var(--text-primary)] outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Live Filename Preview */}
            <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <FileCode2 className="w-3.5 h-3.5" />
                <span>Output Filename</span>
              </span>
              <code className="px-2 py-1 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular text-[var(--text-primary)] max-w-full truncate">
                {previewFilename}
                {activeProfile.includeSidecarTicket ? ' + .json' : ''}
              </code>
            </div>
          </div>

          {/* 4. Pre-Flight Summary Bar */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-left">
              <div>
                <div className="text-[10.5px] text-[var(--text-muted)]">Print Size</div>
                <div className="text-xs font-mono-tabular font-medium text-[var(--text-primary)] mt-0.5">
                  {preflight.widthInches.toFixed(2)}&Prime; &times; {preflight.heightInches.toFixed(2)}&Prime; @{' '}
                  {preflight.dpi}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-[var(--text-muted)]">Dimensions</div>
                <div className="text-xs font-mono-tabular font-medium text-[var(--text-primary)] mt-0.5">
                  {preflight.pixelWidth} &times; {preflight.pixelHeight} px
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-[var(--text-muted)]">Orientation</div>
                <div className="text-xs font-medium text-[var(--text-primary)] mt-0.5">
                  {preflight.mirrorHorizontal ? 'Mirrored (Film)' : 'Normal (Right-Reading)'}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-[var(--text-muted)]">Delivery</div>
                <div
                  className={`text-xs font-medium mt-0.5 ${
                    preflight.hotFolderConnected ? 'text-emerald-500' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {preflight.hotFolderConnected ? 'Hot Folder Ready' : 'Browser Download'}
                </div>
              </div>
            </div>

            {preflight.hasSemiTransparentWarning && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Semi-transparent edge pixels detected. Consider enabling{' '}
                  <strong>Hard DTF Alpha</strong> in the Halftone panel to avoid white powder halos.
                </span>
              </div>
            )}

            {preflight.warnings
              .filter(
                (w) =>
                  !w.toLowerCase().includes('semi-transparent') &&
                  !w.toLowerCase().includes('hot folder') &&
                  !w.toLowerCase().includes('hot-folder')
              )
              .map((warning, idx) => (
                <div
                  key={`${warning}-${idx}`}
                  className="flex items-start gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-400"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{warning}</span>
                </div>
              ))}
          </div>

          {dispatchError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-400">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{dispatchError}</span>
            </div>
          )}

          {/* 5. Recent RIP Jobs List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <History className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>Recent RIP Jobs ({jobs.length})</span>
              </span>
              {jobs.length > 0 && (
                <button
                  type="button"
                  disabled={dispatching}
                  data-tooltip="Clear all logged RIP dispatch records"
                  onClick={handleClearHistory}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-red-400 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear History</span>
                </button>
              )}
            </div>

            {jobs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
                No RIP jobs dispatched yet. Configure your profile above and send a transfer.
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-item)]">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {job.status === 'sent' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                        )}
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          {job.designName}
                        </span>
                        <span className="px-1.5 py-0.2 rounded bg-[var(--bg-btn)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] shrink-0">
                          {job.variation === 'white' ? 'White' : 'Black'}
                        </span>
                        {job.copies > 1 && (
                          <span className="text-[10px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                            &times;{job.copies}
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] font-mono-tabular truncate mt-0.5 pl-5">
                        {job.widthInches.toFixed(1)}&Prime;&times;{job.heightInches.toFixed(1)}&Prime; @{' '}
                        {job.dpi} DPI &middot; {FORMAT_SHORT_LABELS[job.format]} &middot;{' '}
                        {job.delivery === 'hot-folder' ? 'Hot Folder' : 'Download'}
                        {job.errorMessage ? ` — ${job.errorMessage}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-[10px] font-semibold uppercase ${
                          job.status === 'sent' ? 'text-emerald-500' : 'text-red-400'
                        }`}
                      >
                        {job.status}
                      </div>
                      <div className="text-[10px] font-mono-tabular text-[var(--text-faint)]">
                        {formatDurationLabel(job.timestamp)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer / Primary Dispatch Action */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            {dispatching
              ? progressLabel || 'Rendering full-resolution RIP transfer...'
              : hasLiveHandle
                ? `Target: ${liveFolderName || activeProfile.linkedFolderName || 'Linked Hot Folder'}`
                : 'Target: Browser Downloads (fallback)'}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={dispatching}
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!design || dispatching}
              onClick={handleDispatch}
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              {dispatching ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{progressLabel || 'Sending...'}</span>
                </>
              ) : hasLiveHandle ? (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Send to RIP Hot Folder</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Download RIP File</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
