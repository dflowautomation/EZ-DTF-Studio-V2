import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Focus,
  Maximize2,
  Move,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  MOCKUP_ZOOM_STEP,
  MockupZoomControls,
  clampMockupZoom,
} from './MockupZoomControls';
import {
  APPAREL_CATALOG,
  DARK_FABRIC_SWATCHES,
  LIGHT_FABRIC_SWATCHES,
  PLACEMENT_META,
  formatPlacementShortSpec,
  loadApparelTemplate,
  renderApparelMockupCanvas,
  type ApparelType,
  type LoadedApparelTemplate,
  type PlacementPreset,
  type RenderedTransferBounds,
} from '../dtf/apparelCatalog';

const MockupMaximizeModal = lazy(() =>
  import('./MockupMaximizeModal').then((m) => ({ default: m.MockupMaximizeModal }))
);
import {
  GARMENT_SIZES,
  formatCompactLength,
  formatDims,
  formatLength,
  getGarmentSizeSpec,
  type DtfRenderResult,
  type GarmentFit,
  type GarmentSize,
  type GarmentVariation,
  type HalftoneSettings,
  type MeasurementUnit,
} from '../dtf/types';

type MockupViewMode = 'both' | 'white' | 'black';

interface MockupPreviewStageProps {
  designName: string;
  fileSlug: string;
  whiteResult: DtfRenderResult | null;
  blackResult: DtfRenderResult | null;
  settings: HalftoneSettings;
  widthInches: number;
  heightInches: number;
  onChangeWidthInches: (width: number) => void;
  unit: MeasurementUnit;
  apparelId: ApparelType;
  onChangeApparelId: (id: ApparelType) => void;
  garmentFit: GarmentFit;
  garmentSize: GarmentSize;
  onChangeGarmentFit: (fit: GarmentFit) => void;
  onChangeGarmentSize: (size: GarmentSize) => void;
  onNotify: (msg: string) => void;
}

export const MockupPreviewStage: React.FC<MockupPreviewStageProps> = ({
  designName,
  fileSlug,
  whiteResult,
  blackResult,
  settings,
  widthInches,
  heightInches,
  onChangeWidthInches,
  unit,
  apparelId,
  onChangeApparelId,
  garmentFit,
  garmentSize,
  onChangeGarmentFit,
  onChangeGarmentSize,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<MockupViewMode>('both');
  const [maximizedVariation, setMaximizedVariation] = useState<GarmentVariation | null>(null);
  const [placement, setPlacement] = useState<PlacementPreset>('full-front');
  const [sleeveCloseup, setSleeveCloseup] = useState<boolean>(false);
  const [lightSwatchId, setLightSwatchId] = useState<string>('pure-white');
  const [darkSwatchId, setDarkSwatchId] = useState<string>('pitch-black');
  const [transferOpacity, setTransferOpacity] = useState<number>(100);
  const [fabricBlend, setFabricBlend] = useState<boolean>(true);
  const [loupeActive, setLoupeActive] = useState<boolean>(false);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [customScale, setCustomScale] = useState<number>(1);
  const [extraRotationDeg, setExtraRotationDeg] = useState<number>(0);
  const [flipTransferX, setFlipTransferX] = useState<boolean>(false);
  const [flipTransferY, setFlipTransferY] = useState<boolean>(false);
  const [showMobileOptions, setShowMobileOptions] = useState<boolean>(false);
  const [loadingTemplates, setLoadingTemplates] = useState<boolean>(true);
  const [templateError, setTemplateError] = useState<string | null>(null);

  const [whiteTemplate, setWhiteTemplate] = useState<LoadedApparelTemplate | null>(null);
  const [blackTemplate, setBlackTemplate] = useState<LoadedApparelTemplate | null>(null);

  const whiteCanvasRef = useRef<HTMLCanvasElement>(null);
  const blackCanvasRef = useRef<HTMLCanvasElement>(null);
  const whiteLoupeRef = useRef<HTMLCanvasElement>(null);
  const blackLoupeRef = useRef<HTMLCanvasElement>(null);
  const whiteScrollRef = useRef<HTMLDivElement>(null);
  const blackScrollRef = useRef<HTMLDivElement>(null);
  const latestBoundsRef = useRef<RenderedTransferBounds | null>(null);

  const [zoomByVariation, setZoomByVariation] = useState<Record<GarmentVariation, number>>({
    white: 1,
    black: 1,
  });
  const [viewportSizeByVar, setViewportSizeByVar] = useState<
    Record<GarmentVariation, { availW: number; availH: number }>
  >({
    white: { availW: 0, availH: 0 },
    black: { availW: 0, availH: 0 },
  });
  const pendingScrollCenterRef = useRef<
    Record<GarmentVariation, { rx: number; ry: number } | null>
  >({
    white: null,
    black: null,
  });

  const [hoverInfo, setHoverInfo] = useState<{
    variation: GarmentVariation;
    nx: number;
    ny: number;
  } | null>(null);
  const [isDraggingTransfer, setIsDraggingTransfer] = useState<boolean>(false);
  const dragRafRef = useRef<number | null>(null);
  const pendingOffsetRef = useRef<{ x: number; y: number } | null>(null);

  const dragStateRef = useRef<{
    dragging: boolean;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
    minOffsetX: number;
    maxOffsetX: number;
    minOffsetY: number;
    maxOffsetY: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  const activeApparel = useMemo(
    () => APPAREL_CATALOG.find((a) => a.id === apparelId) ?? APPAREL_CATALOG[0],
    [apparelId]
  );

  const activeLightSwatch =
    LIGHT_FABRIC_SWATCHES.find((s) => s.id === lightSwatchId) ?? LIGHT_FABRIC_SWATCHES[0];
  const activeDarkSwatch =
    DARK_FABRIC_SWATCHES.find((s) => s.id === darkSwatchId) ?? DARK_FABRIC_SWATCHES[0];

  const activeZone = activeApparel.zones[placement];
  const hasZoomCrop = Boolean(activeZone?.zoomCrop);
  const isFullTorsoPlacement =
    activeApparel.supportsSizing &&
    (placement === 'full-front' || placement === 'full-back' || placement === 'oversized');
  const activeSizeSpec = activeApparel.supportsSizing
    ? getGarmentSizeSpec(garmentFit, garmentSize)
    : null;
  const effectiveChestInches = activeSizeSpec
    ? activeSizeSpec.chestInches + (activeApparel.chestOffsetInches ?? 0)
    : null;
  const fitLabel = garmentFit === 'standard' ? 'Standard' : 'Oversized';

  const handleResetTransform = useCallback(() => {
    setOffset({ x: 0, y: 0 });
    setCustomScale(1);
    setExtraRotationDeg(0);
    setFlipTransferX(false);
    setFlipTransferY(false);
  }, []);

  const setVariationZoom = useCallback(
    (v: GarmentVariation, updater: (prev: number) => number) => {
      const el = v === 'white' ? whiteScrollRef.current : blackScrollRef.current;
      if (el && el.scrollWidth > 0 && el.scrollHeight > 0) {
        pendingScrollCenterRef.current[v] = {
          rx: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
          ry: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
        };
      }
      setZoomByVariation((prev) => ({
        ...prev,
        [v]: clampMockupZoom(updater(prev[v])),
      }));
    },
    []
  );

  // Measure each garment viewport (minus exact CSS padding) so 100% Fit never overflows
  useEffect(() => {
    const entries: Array<[GarmentVariation, HTMLDivElement | null]> = [
      ['white', whiteScrollRef.current],
      ['black', blackScrollRef.current],
    ];
    const observer = new ResizeObserver(() => {
      setViewportSizeByVar((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const [v, el] of entries) {
          if (!el) continue;
          const cs = window.getComputedStyle(el);
          const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
          const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
          const availW = Math.max(120, el.clientWidth - padX);
          const availH = Math.max(120, el.clientHeight - padY);
          if (prev[v].availW !== availW || prev[v].availH !== availH) {
            next[v] = { availW, availH };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
    for (const [, el] of entries) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [viewMode]);

  // Keep viewport centered around the previous focal point after zooming
  useLayoutEffect(() => {
    for (const v of ['white', 'black'] as GarmentVariation[]) {
      const pending = pendingScrollCenterRef.current[v];
      if (!pending) continue;
      pendingScrollCenterRef.current[v] = null;
      const el = v === 'white' ? whiteScrollRef.current : blackScrollRef.current;
      if (!el) continue;
      el.scrollLeft = Math.max(0, pending.rx * el.scrollWidth - el.clientWidth / 2);
      el.scrollTop = Math.max(0, pending.ry * el.scrollHeight - el.clientHeight / 2);
    }
  }, [zoomByVariation]);

  // Support Ctrl/Cmd + mouse wheel zoom on each garment window without hijacking normal scroll
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const [v, el] of [
      ['white', whiteScrollRef.current] as const,
      ['black', blackScrollRef.current] as const,
    ]) {
      if (!el) continue;
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? MOCKUP_ZOOM_STEP : -MOCKUP_ZOOM_STEP;
        setVariationZoom(v, (prev) => prev + delta);
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      cleanups.push(() => el.removeEventListener('wheel', onWheel));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [viewMode, setVariationZoom]);

  // When switching apparel, keep the same placement if valid, otherwise use apparel's default
  const handleSelectApparel = (nextId: ApparelType) => {
    const nextSpec = APPAREL_CATALOG.find((a) => a.id === nextId) ?? APPAREL_CATALOG[0];
    onChangeApparelId(nextId);
    setOffset({ x: 0, y: 0 });
    setCustomScale(1);
    if (!nextSpec.placements.includes(placement)) {
      setPlacement(nextSpec.defaultPlacement);
      setSleeveCloseup(Boolean(nextSpec.zones[nextSpec.defaultPlacement]?.zoomCrop));
    } else {
      setSleeveCloseup(Boolean(nextSpec.zones[placement]?.zoomCrop));
    }
  };

  const handleSelectPlacement = (nextPlacement: PlacementPreset) => {
    setPlacement(nextPlacement);
    setOffset({ x: 0, y: 0 });
    setCustomScale(1);
    setSleeveCloseup(Boolean(activeApparel.zones[nextPlacement]?.zoomCrop));
    if (
      nextPlacement === 'oversized' &&
      activeApparel.supportsSizing &&
      garmentFit !== 'oversized'
    ) {
      onChangeGarmentFit('oversized');
    }
  };

  // Load light & dark studio templates for active apparel & angle placement
  useEffect(() => {
    let cancelled = false;
    setLoadingTemplates(true);
    setTemplateError(null);
    setWhiteTemplate(null);
    setBlackTemplate(null);

    Promise.all([
      loadApparelTemplate(activeApparel, 'white', placement),
      loadApparelTemplate(activeApparel, 'black', placement),
    ])
      .then(([wt, bt]) => {
        if (cancelled) return;
        setWhiteTemplate(wt);
        setBlackTemplate(bt);
        setLoadingTemplates(false);
      })
      .catch((err) => {
        console.error('Failed to load apparel templates:', err);
        if (!cancelled) {
          setLoadingTemplates(false);
          const msg = `Could not load ${activeApparel.label.toLowerCase()} template image.`;
          setTemplateError(msg);
          onNotify(msg);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeApparel, placement, onNotify]);

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingOffsetRef.current = null;
    };
  }, []);

  // Render White / Light Garment Mockup Canvas
  useEffect(() => {
    if (maximizedVariation) return;
    if (!whiteTemplate || !whiteCanvasRef.current) return;
    const nextBounds = renderApparelMockupCanvas({
      target: whiteCanvasRef.current,
      apparel: activeApparel,
      template: whiteTemplate,
      variation: 'white',
      swatch: activeLightSwatch,
      transfer: whiteResult?.compositeCanvas ?? null,
      placement,
      widthInches,
      garmentFit,
      garmentSize,
      offsetXNorm: offset.x,
      offsetYNorm: offset.y,
      customScale: isFullTorsoPlacement ? 1 : customScale,
      extraRotationDeg,
      flipTransferX,
      flipTransferY,
      transferOpacity: transferOpacity / 100,
      fabricBlend,
      sleeveCloseup: hasZoomCrop && sleeveCloseup,
      fastInteractive: isDraggingTransfer,
    });
    if (nextBounds) latestBoundsRef.current = nextBounds;
  }, [
    activeApparel,
    whiteTemplate,
    activeLightSwatch,
    whiteResult,
    placement,
    widthInches,
    garmentFit,
    garmentSize,
    offset,
    customScale,
    isFullTorsoPlacement,
    extraRotationDeg,
    flipTransferX,
    flipTransferY,
    transferOpacity,
    fabricBlend,
    sleeveCloseup,
    hasZoomCrop,
    viewMode,
    maximizedVariation,
    isDraggingTransfer,
  ]);

  // Render Black / Dark Garment Mockup Canvas
  useEffect(() => {
    if (maximizedVariation) return;
    if (!blackTemplate || !blackCanvasRef.current) return;
    const nextBounds = renderApparelMockupCanvas({
      target: blackCanvasRef.current,
      apparel: activeApparel,
      template: blackTemplate,
      variation: 'black',
      swatch: activeDarkSwatch,
      transfer: blackResult?.compositeCanvas ?? null,
      placement,
      widthInches,
      garmentFit,
      garmentSize,
      offsetXNorm: offset.x,
      offsetYNorm: offset.y,
      customScale: isFullTorsoPlacement ? 1 : customScale,
      extraRotationDeg,
      flipTransferX,
      flipTransferY,
      transferOpacity: transferOpacity / 100,
      fabricBlend,
      sleeveCloseup: hasZoomCrop && sleeveCloseup,
      fastInteractive: isDraggingTransfer,
    });
    if (nextBounds) latestBoundsRef.current = nextBounds;
  }, [
    activeApparel,
    blackTemplate,
    activeDarkSwatch,
    blackResult,
    placement,
    widthInches,
    garmentFit,
    garmentSize,
    offset,
    customScale,
    isFullTorsoPlacement,
    extraRotationDeg,
    flipTransferX,
    flipTransferY,
    transferOpacity,
    fabricBlend,
    sleeveCloseup,
    hasZoomCrop,
    viewMode,
    maximizedVariation,
    isDraggingTransfer,
  ]);

  // Update 4.5x Fabric + Halftone Magnifier Loupe on hover
  useEffect(() => {
    if (!loupeActive || !hoverInfo) return;
    const srcCanvas =
      hoverInfo.variation === 'white' ? whiteCanvasRef.current : blackCanvasRef.current;
    const destCanvas =
      hoverInfo.variation === 'white' ? whiteLoupeRef.current : blackLoupeRef.current;
    if (!srcCanvas || !destCanvas) return;

    const size = 188;
    destCanvas.width = size;
    destCanvas.height = size;
    const ctx = destCanvas.getContext('2d');
    if (!ctx) return;

    const sampleSpan = 160;
    const sx = Math.max(
      0,
      Math.min(
        srcCanvas.width - sampleSpan,
        Math.round(hoverInfo.nx * srcCanvas.width - sampleSpan / 2)
      )
    );
    const sy = Math.max(
      0,
      Math.min(
        srcCanvas.height - sampleSpan,
        Math.round(hoverInfo.ny * srcCanvas.height - sampleSpan / 2)
      )
    );

    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(srcCanvas, sx, sy, sampleSpan, sampleSpan, 0, 0, size, size);
  }, [
    loupeActive,
    hoverInfo,
    whiteResult,
    blackResult,
    transferOpacity,
    fabricBlend,
    lightSwatchId,
    darkSwatchId,
    apparelId,
    placement,
    garmentFit,
    garmentSize,
    sleeveCloseup,
    offset,
    customScale,
    extraRotationDeg,
    flipTransferX,
    flipTransferY,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (loupeActive || e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const b = latestBoundsRef.current;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingTransfer(true);
    dragStateRef.current = {
      dragging: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffsetX: b ? b.effectiveOffsetX : offset.x,
      startOffsetY: b ? b.effectiveOffsetY : offset.y,
      minOffsetX: b ? b.minOffsetX : -0.5,
      maxOffsetX: b ? b.maxOffsetX : 0.5,
      minOffsetY: b ? b.minOffsetY : -0.5,
      maxOffsetY: b ? b.maxOffsetY : 0.5,
      rectW: rect.width,
      rectH: rect.height,
    };
  };

  const handlePointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
    v: GarmentVariation
  ) => {
    if (loupeActive) {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      setHoverInfo({ variation: v, nx, ny });
    }

    const drag = dragStateRef.current;
    if (drag?.dragging) {
      const zoom = hasZoomCrop && sleeveCloseup && activeZone?.zoomCrop ? activeZone.zoomCrop.zoom : 1;
      const dx = (e.clientX - drag.startClientX) / Math.max(1, drag.rectW * zoom);
      const dy = (e.clientY - drag.startClientY) / Math.max(1, drag.rectH * zoom);
      pendingOffsetRef.current = {
        x: Math.round(Math.max(drag.minOffsetX, Math.min(drag.maxOffsetX, drag.startOffsetX + dx)) * 1000) / 1000,
        y: Math.round(Math.max(drag.minOffsetY, Math.min(drag.maxOffsetY, drag.startOffsetY + dy)) * 1000) / 1000,
      };
      if (dragRafRef.current === null) {
        dragRafRef.current = window.requestAnimationFrame(() => {
          dragRafRef.current = null;
          const next = pendingOffsetRef.current;
          pendingOffsetRef.current = null;
          if (next) setOffset(next);
        });
      }
    }
  };

  const handlePointerUp = () => {
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    if (pendingOffsetRef.current) {
      setOffset(pendingOffsetRef.current);
      pendingOffsetRef.current = null;
    }
    if (dragStateRef.current) {
      dragStateRef.current.dragging = false;
    }
    setIsDraggingTransfer(false);
  };

  const downloadCanvasPng = useCallback(
    (canvas: HTMLCanvasElement | null, filename: string, label: string) => {
      if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
        onNotify('Mockup canvas is not ready yet.');
        return;
      }
      canvas.toBlob((blob) => {
        if (!blob) {
          onNotify(`Failed to encode ${label} — please retry.`);
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        onNotify(`Saved ${label}`);
      }, 'image/png');
    },
    [onNotify]
  );

  const handleDownloadDualProof = () => {
    if (!whiteTemplate || !blackTemplate) {
      onNotify('Garment templates are not loaded yet.');
      return;
    }
    const wc = whiteCanvasRef.current;
    const bc = blackCanvasRef.current;
    if (!wc || !bc) return;

    const gap = 36;
    const pad = 40;
    const headerH = 72;
    const outW = wc.width + bc.width + gap + pad * 2;
    const outH = Math.max(wc.height, bc.height) + pad * 2 + headerH;

    const merged = document.createElement('canvas');
    merged.width = outW;
    merged.height = outH;
    const ctx = merged.getContext('2d')!;
    ctx.fillStyle = '#0E1014';
    ctx.fillRect(0, 0, outW, outH);

    const sizeTag = activeApparel.supportsSizing
      ? ` · ${garmentSize} ${fitLabel}`
      : ' · One Size';
    const sizeSlug = activeApparel.supportsSizing
      ? `_${garmentSize}_${garmentFit}`
      : '';

    ctx.fillStyle = '#F3F4F6';
    ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `${designName} — ${activeApparel.label}${sizeTag} (${PLACEMENT_META[placement].label})`,
      pad,
      pad + 26
    );

    ctx.fillStyle = '#9CA3AF';
    ctx.font = '400 18px "JetBrains Mono", monospace';
    ctx.fillText(
      `${activeLightSwatch.label} vs ${activeDarkSwatch.label}  ·  ${formatDims(widthInches, heightInches, unit)} @ 300 DPI  ·  ${settings.enabled ? `${settings.lpi} LPI ${settings.angle}°` : 'Solid'}  ·  Opacity ${transferOpacity}%`,
      pad,
      pad + 56
    );

    ctx.drawImage(wc, pad, pad + headerH);
    ctx.drawImage(bc, pad + wc.width + gap, pad + headerH);

    downloadCanvasPng(
      merged,
      `${fileSlug}_${activeApparel.id}${sizeSlug}_${placement}_Dual_Mockup_Proof.png`,
      `${activeApparel.label} Dual Mockup Proof PNG`
    );
  };

  const renderGarmentCard = (v: GarmentVariation) => {
    const isWhite = v === 'white';
    const result = isWhite ? whiteResult : blackResult;
    const swatches = isWhite ? LIGHT_FABRIC_SWATCHES : DARK_FABRIC_SWATCHES;
    const activeSwatch = isWhite ? activeLightSwatch : activeDarkSwatch;
    const canvasRef = isWhite ? whiteCanvasRef : blackCanvasRef;
    const loupeRef = isWhite ? whiteLoupeRef : blackLoupeRef;
    const scrollRef = isWhite ? whiteScrollRef : blackScrollRef;
    const activeTemplate = isWhite ? whiteTemplate : blackTemplate;
    const isHovered = hoverInfo?.variation === v;
    const cardZoom = zoomByVariation[v];
    const vp = viewportSizeByVar[v];
    let zoomedStyle: React.CSSProperties | undefined;
    if (activeTemplate && vp.availW > 0 && vp.availH > 0) {
      const ar = activeTemplate.width / Math.max(1, activeTemplate.height);
      const fitH = Math.min(vp.availH, vp.availW / ar);
      const fitW = fitH * ar;
      zoomedStyle = {
        width: `${Math.floor(fitW * cardZoom)}px`,
        height: `${Math.floor(fitH * cardZoom)}px`,
      };
    }

    return (
      <div
        key={v}
        className="flex flex-col min-w-0 border border-[var(--border-subtle)] rounded-xl bg-[var(--bg-card)] overflow-hidden"
      >
        {/* Card Header: Apparel Tone + Active Color + 10 Calibrated Cotton Swatches */}
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-[var(--border-subtle)] space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {isWhite
                ? `Light ${activeApparel.label}`
                : `Dark ${activeApparel.label}`}
              {activeApparel.supportsSizing && (
                <span className="ml-2 text-xs font-normal font-mono-tabular text-[var(--text-muted)]">
                  {garmentSize} {fitLabel}
                </span>
              )}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular whitespace-nowrap">
              {activeSwatch.label} · {activeSwatch.hex}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={`${v} ${activeApparel.label} color swatches`}
            >
              {swatches.map((swatch) => {
                const selected = swatch.id === activeSwatch.id;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    data-tooltip={`Set fabric color to ${swatch.label} (${swatch.hex})`}
                    aria-label={`${swatch.label} fabric color`}
                    onClick={() =>
                      isWhite ? setLightSwatchId(swatch.id) : setDarkSwatchId(swatch.id)
                    }
                    className={`w-6 h-6 rounded-md transition-transform cursor-pointer shrink-0 ${selected
                        ? 'ring-2 ring-[#3B82F6] ring-offset-2 ring-offset-[var(--bg-card)] scale-105'
                        : 'border border-neutral-500/45 hover:scale-105'
                      }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>

            {result && (
              <div className="hidden sm:block text-[11px] text-[var(--text-muted)] font-mono-tabular whitespace-nowrap shrink-0">
                {result.metrics.totalInkPercent.toFixed(1)}% ink ·{' '}
                {result.metrics.openFabricPercent.toFixed(0)}% open
              </div>
            )}
          </div>
        </div>

        {/* Interactive Studio Garment Canvas */}
        <div
          className={`relative overflow-hidden bg-[var(--bg-canvas-well)] ${
            viewMode === 'both'
              ? 'h-[min(360px,54dvh)] sm:h-[min(460px,60dvh)] lg:h-[min(540px,64dvh)] xl:h-[min(600px,68dvh)]'
              : 'h-[min(400px,58dvh)] sm:h-[min(540px,64dvh)] lg:h-[min(640px,68dvh)] xl:h-[min(700px,72dvh)]'
          }`}
        >
          <MockupZoomControls
            zoom={cardZoom}
            onZoomIn={() => setVariationZoom(v, (prev) => prev + MOCKUP_ZOOM_STEP)}
            onZoomOut={() => setVariationZoom(v, (prev) => prev - MOCKUP_ZOOM_STEP)}
            onResetZoom={() => setVariationZoom(v, () => 1)}
            ariaScope={`${isWhite ? 'Light' : 'Dark'} ${activeApparel.label}`}
            className="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 z-10"
          />

          <button
            type="button"
            onClick={() => setMaximizedVariation(v)}
            data-tooltip={`Open ${isWhite ? 'Light' : 'Dark'} ${activeApparel.label} in full modal view to resize and edit`}
            aria-label={`Maximize ${isWhite ? 'Light' : 'Dark'} ${activeApparel.label} preview`}
            className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 z-10 px-2 sm:px-2.5 py-1.5 rounded-md bg-[var(--bg-panel)]/90 hover:bg-[var(--bg-btn-hover)] backdrop-blur-xs border border-[var(--border-strong)] hover:border-[#3B82F6] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>Maximize</span>
          </button>

          <div
            ref={scrollRef}
            className="w-full h-full overflow-auto flex pt-12 pb-3 px-3 sm:pt-14 sm:pb-4 sm:px-4"
          >
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={(e) => handlePointerMove(e, v)}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => {
                if (!dragStateRef.current?.dragging) {
                  setHoverInfo((prev) => (prev?.variation === v ? null : prev));
                }
              }}
              className={`relative m-auto inline-block select-none overflow-hidden rounded-lg shrink-0 ${loupeActive ? 'cursor-none' : 'cursor-grab active:cursor-grabbing'
                }`}
            >
              <canvas
                ref={canvasRef}
                style={zoomedStyle}
                className={
                  zoomedStyle
                    ? 'block rounded-lg'
                    : `block w-auto h-auto max-w-full object-contain rounded-lg ${viewMode === 'both'
                        ? 'max-h-[520px] xl:max-h-[580px]'
                        : 'max-h-[640px] xl:max-h-[700px]'
                      }`
                }
              />

            {loadingTemplates && (
              <div className="absolute inset-0 bg-[#101319]/80 flex items-center justify-center text-xs text-neutral-300">
                Loading {activeApparel.label.toLowerCase()} template...
              </div>
            )}

            {!loadingTemplates && templateError && !activeTemplate && (
              <div className="absolute inset-0 bg-[#101319]/90 p-4 flex items-center justify-center text-center text-xs text-red-300">
                {templateError}
              </div>
            )}

            {/* 4.5x Live Fabric + Halftone Magnifier Loupe */}
            {loupeActive && isHovered && hoverInfo && !loadingTemplates && (
              <div
                className="absolute pointer-events-none rounded-full border-2 border-[#3B82F6] shadow-2xl overflow-hidden bg-[#101319]"
                style={{
                  width: 188,
                  height: 188,
                  left: `calc(${hoverInfo.nx * 100}% - 94px)`,
                  top: `calc(${hoverInfo.ny * 100}% - 94px)`,
                }}
              >
                <canvas
                  ref={loupeRef}
                  className="w-full h-full block"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div className="absolute inset-x-0 bottom-2 text-center">
                  <span className="bg-black/80 text-white text-[10px] font-mono-tabular px-2 py-0.5 rounded">
                    4.5× · {settings.lpi} LPI · {transferOpacity}%
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

        {/* Card Footer: Placement Info + Save Mockup */}
        <div className="px-3 sm:px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] min-w-0 flex-1 truncate">
            {placement === 'full-front' || placement === 'full-back' || placement === 'oversized'
              ? `${PLACEMENT_META[placement].label} (${formatDims(widthInches, heightInches, unit, 1, 1)})`
              : formatPlacementShortSpec(placement, unit)}
            {activeApparel.supportsSizing && effectiveChestInches
              ? ` · ${garmentSize} ${fitLabel} (${formatLength(effectiveChestInches, unit, 1, 1)} chest)`
              : ' · One Size'}
            {hasZoomCrop && sleeveCloseup ? ' · 2.3× Sleeve Zoom' : ''}
          </div>
          <button
            type="button"
            disabled={loadingTemplates || !activeTemplate}
            data-tooltip={`Save this ${activeSwatch.label} ${activeApparel.label} mockup as PNG`}
            onClick={() => {
              const sizeSlug = activeApparel.supportsSizing
                ? `_${garmentSize}_${garmentFit}`
                : '';
              downloadCanvasPng(
                canvasRef.current,
                `${fileSlug}_${activeApparel.id}${sizeSlug}_${placement}_${activeSwatch.id}_Mockup.png`,
                `${activeApparel.label} (${activeSwatch.label}) Mockup PNG`
              );
            }}
            className="px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Save Mockup</span>
          </button>
        </div>
      </div>
    );
  };

  const hasCustomTransform =
    Math.abs(offset.x) > 0.005 ||
    Math.abs(offset.y) > 0.005 ||
    (!isFullTorsoPlacement && Math.abs(customScale - 1) > 0.01) ||
    Math.abs(extraRotationDeg) > 0 ||
    flipTransferX ||
    flipTransferY;

  return (
    <main className="flex-1 bg-[var(--bg-app)] flex flex-col min-w-0 min-h-0 overflow-hidden">
      {/* Row 1: Apparel Selection (All 8 visible in portrait & landscape) + View Mode */}
      <div className="px-2.5 sm:px-5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2 lg:gap-3 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 w-full lg:w-auto lg:min-w-0">
          <span className="text-xs font-medium text-[var(--text-muted)] whitespace-nowrap hidden md:inline">
            Apparel
          </span>
          <div
            className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)] w-full lg:w-auto"
            role="tablist"
            aria-label="Apparel template selector"
          >
            {APPAREL_CATALOG.map((item) => {
              const selected = item.id === apparelId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-tooltip={`Preview artwork on a ${item.label.toLowerCase()} template`}
                  onClick={() => handleSelectApparel(item.id)}
                  className={`px-1.5 sm:px-2.5 py-1.5 sm:py-1 rounded text-[11px] sm:text-xs text-center transition-colors truncate sm:whitespace-nowrap sm:shrink-0 cursor-pointer ${selected
                      ? 'bg-[#2563EB] text-white font-medium'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dual / Light / Dark View Mode + Mobile Options Toggle */}
        <div className="flex items-center justify-between lg:justify-end gap-2 w-full lg:w-auto shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)] shrink-0">
            {(
              [
                {
                  id: 'both',
                  label: 'Both Colors',
                  shortLabel: 'Both',
                  tip: 'Show light and dark garment previews side by side',
                },
                {
                  id: 'white',
                  label: 'Light',
                  shortLabel: 'Light',
                  tip: 'Focus exclusively on the light garment preview',
                },
                {
                  id: 'black',
                  label: 'Dark',
                  shortLabel: 'Dark',
                  tip: 'Focus exclusively on the dark garment preview',
                },
              ] as Array<{ id: MockupViewMode; label: string; shortLabel: string; tip: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                data-tooltip={mode.tip}
                onClick={() => setViewMode(mode.id)}
                className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap cursor-pointer ${viewMode === mode.id
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                <span className="sm:hidden">{mode.shortLabel}</span>
                <span className="hidden sm:inline">{mode.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowMobileOptions((v) => !v)}
            data-tooltip={
              showMobileOptions
                ? 'Hide size, opacity, loupe, and proof export options'
                : 'Show size, opacity, fabric fold, loupe, and proof export options'
            }
            className={`lg:hidden px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${showMobileOptions
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              Options
              {activeApparel.supportsSizing ? ` · ${garmentSize}` : ''}
            </span>
            {showMobileOptions ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Row 2: Placement Selector (always visible & wrapped cleanly) + Desktop Tools */}
      <div className="px-2.5 sm:px-5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <span className="text-xs text-[var(--text-muted)] whitespace-nowrap hidden sm:inline">
            Placement
          </span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
            {activeApparel.placements.map((pId) => {
              const meta = PLACEMENT_META[pId];
              const active = placement === pId;
              return (
                <button
                  key={pId}
                  type="button"
                  data-tooltip={`Position transfer on ${meta.label.toLowerCase()} zone`}
                  onClick={() => handleSelectPlacement(pId)}
                  className={`px-2 sm:px-2.5 py-1 rounded text-[11px] sm:text-xs transition-colors whitespace-nowrap cursor-pointer ${active
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>

          {hasZoomCrop && (
            <button
              type="button"
              data-tooltip={
                sleeveCloseup
                  ? 'Return to full garment view'
                  : 'Zoom 2.3× onto the sleeve print zone'
              }
              onClick={() => setSleeveCloseup((v) => !v)}
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${sleeveCloseup
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
            >
              <Focus className="w-3.5 h-3.5" />
              <span>Sleeve Close-Up</span>
            </button>
          )}

          {hasCustomTransform && (
            <button
              type="button"
              data-tooltip="Reset artwork position, scale, rotation, and flip"
              onClick={handleResetTransform}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Transform</span>
            </button>
          )}
        </div>

        <div className={`${showMobileOptions ? 'flex' : 'hidden lg:flex'} flex-wrap items-center gap-2 shrink-0`}>
          <button
            type="button"
            data-tooltip={
              loupeActive
                ? 'Disable the 4.5× fabric halftone magnifier'
                : 'Hover over garments to inspect halftone dots at 4.5×'
            }
            onClick={() => setLoupeActive((v) => !v)}
            className={`px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${loupeActive
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Fabric Loupe</span>
          </button>

          {viewMode === 'both' && (
            <button
              type="button"
              disabled={loadingTemplates || !whiteTemplate || !blackTemplate}
              data-tooltip="Download a combined side-by-side light and dark proof PNG"
              onClick={handleDownloadDualProof}
              className="px-3 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Dual Proof PNG</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 3: Synced Garment Size (Tops Only) + Transfer Opacity & Fabric Fold Strip */}
      <div
        className={`${showMobileOptions ? 'flex' : 'hidden lg:flex'
          } px-2.5 sm:px-5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas-well)] flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs shrink-0`}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {activeApparel.supportsSizing && (
            <div className="flex flex-wrap items-center gap-2 sm:pr-4 sm:border-r border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] whitespace-nowrap">Size</span>
              <div className="flex items-center gap-0.5 p-0.5 bg-[var(--bg-app)] rounded border border-[var(--border-subtle)]">
                {(['standard', 'oversized'] as GarmentFit[]).map((fit) => (
                  <button
                    key={fit}
                    type="button"
                    data-tooltip={
                      fit === 'standard'
                        ? 'Switch mockup proportions to standard regular fit'
                        : 'Switch mockup proportions to wider oversized fit'
                    }
                    onClick={() => onChangeGarmentFit(fit)}
                    className={`px-2 py-0.5 rounded text-[11px] transition-colors whitespace-nowrap cursor-pointer ${garmentFit === fit
                        ? 'bg-[#2563EB] text-white font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                  >
                    {fit === 'standard' ? 'Standard' : 'Oversized'}
                  </button>
                ))}
              </div>
              <select
                aria-label="Garment size"
                value={garmentSize}
                onChange={(e) => onChangeGarmentSize(e.target.value as GarmentSize)}
                className="bg-[var(--bg-panel)] border border-[var(--border-strong)] focus:border-[#3B82F6] rounded px-2 py-1 text-[11px] font-mono-tabular text-[var(--text-primary)] outline-none cursor-pointer"
              >
                {GARMENT_SIZES.map((sz) => {
                  const sp = getGarmentSizeSpec(garmentFit, sz);
                  return (
                    <option key={sz} value={sz}>
                      {sz} ({formatCompactLength(sp.printWidthInches, unit)})
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <label htmlFor="mockup-opacity-slider" className="text-[var(--text-muted)] whitespace-nowrap">
              Transfer Opacity
            </label>
            <input
              id="mockup-opacity-slider"
              type="range"
              min={50}
              max={100}
              step={1}
              value={transferOpacity}
              onChange={(e) => setTransferOpacity(Number(e.target.value))}
              className="w-24 studio-slider"
            />
            <span className="font-mono-tabular text-[var(--text-primary)] w-9 text-right">
              {transferOpacity}%
            </span>
          </div>

          <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={fabricBlend}
              onChange={(e) => setFabricBlend(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#2563EB] rounded cursor-pointer"
            />
            <span>Fabric Fold Lighting</span>
          </label>
        </div>

        <div className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] whitespace-nowrap">
          <Move className="w-3.5 h-3.5 text-[var(--text-faint)]" />
          <span>
            {loupeActive
              ? 'Hover over either garment to inspect halftone dots on fabric'
              : 'Drag directly on either garment to adjust print placement'}
          </span>
        </div>
      </div>

      {/* Main Garment Mockup Proof Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2.5 sm:p-4 lg:p-5 pb-6">
        <div
          className={`mx-auto ${viewMode === 'both'
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4 lg:gap-5 max-w-[1320px]'
              : 'max-w-[680px]'
            }`}
        >
          {(viewMode === 'both' || viewMode === 'white') && renderGarmentCard('white')}
          {(viewMode === 'both' || viewMode === 'black') && renderGarmentCard('black')}
        </div>
      </div>

      {/* Maximized Interactive Mockup Modal */}
      {maximizedVariation !== null && (
        <Suspense fallback={null}>
          <MockupMaximizeModal
            variation={maximizedVariation}
            onChangeVariation={setMaximizedVariation}
            apparel={activeApparel}
            whiteTemplate={whiteTemplate}
            blackTemplate={blackTemplate}
            loadingTemplates={loadingTemplates}
            whiteResult={whiteResult}
            blackResult={blackResult}
            settings={settings}
            lightSwatchId={lightSwatchId}
            darkSwatchId={darkSwatchId}
            onChangeLightSwatchId={setLightSwatchId}
            onChangeDarkSwatchId={setDarkSwatchId}
            placement={placement}
            onSelectPlacement={handleSelectPlacement}
            sleeveCloseup={sleeveCloseup}
            onToggleSleeveCloseup={() => setSleeveCloseup((v) => !v)}
            widthInches={widthInches}
            heightInches={heightInches}
            onChangeWidthInches={onChangeWidthInches}
            unit={unit}
            garmentFit={garmentFit}
            garmentSize={garmentSize}
            onChangeGarmentFit={onChangeGarmentFit}
            onChangeGarmentSize={onChangeGarmentSize}
            offset={offset}
            onChangeOffset={setOffset}
            customScale={customScale}
            onChangeCustomScale={setCustomScale}
            extraRotationDeg={extraRotationDeg}
            onChangeExtraRotationDeg={setExtraRotationDeg}
            flipTransferX={flipTransferX}
            flipTransferY={flipTransferY}
            onToggleFlipX={() => setFlipTransferX((v) => !v)}
            onToggleFlipY={() => setFlipTransferY((v) => !v)}
            transferOpacity={transferOpacity}
            onChangeTransferOpacity={setTransferOpacity}
            fabricBlend={fabricBlend}
            onChangeFabricBlend={setFabricBlend}
            onResetTransform={handleResetTransform}
            onSaveMockup={(canvas, v) => {
              const swatch = v === 'white' ? activeLightSwatch : activeDarkSwatch;
              const sizeSlug = activeApparel.supportsSizing
                ? `_${garmentSize}_${garmentFit}`
                : '';
              downloadCanvasPng(
                canvas,
                `${fileSlug}_${activeApparel.id}${sizeSlug}_${placement}_${swatch.id}_Mockup.png`,
                `${activeApparel.label} (${swatch.label}) Mockup PNG`
              );
            }}
            onMinimize={() => setMaximizedVariation(null)}
          />
        </Suspense>
      )}
    </main>
  );
};
