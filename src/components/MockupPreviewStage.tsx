import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Focus,
  Maximize2,
  Move,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  MOCKUP_ZOOM_STEP,
  MockupZoomControls,
  clampMockupZoom,
} from './MockupZoomControls';
import { MatrixLoadingOverlay } from './MatrixLoadingOverlay';
import {
  APPAREL_CATALOG,
  DARK_FABRIC_SWATCHES,
  LIGHT_FABRIC_SWATCHES,
  PLACEMENT_META,
  formatPlacementShortSpec,
  getRecommendedPlacementWidthInches,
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

type ActiveCardGesture =
  | {
    kind: 'move';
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
  }
  | {
    kind: 'resize';
    centerClientX: number;
    centerClientY: number;
    startDist: number;
    startWidthInches: number;
    startCustomScale: number;
    maxWidthInches: number;
    maxCustomScale: number;
    usesWidthInches: boolean;
  }
  | {
    kind: 'rotate';
    centerClientX: number;
    centerClientY: number;
    startAngleRad: number;
    startRotationDeg: number;
  };

const CARD_SNAP_ANGLES = [-180, -135, -90, -45, 0, 45, 90, 135, 180];

interface MockupPreviewStageProps {
  designName: string;
  fileSlug: string;
  whiteResult: DtfRenderResult | null;
  blackResult: DtfRenderResult | null;
  settings: HalftoneSettings;
  widthInches: number;
  heightInches: number;
  onChangeWidthInches: (width: number) => void;
  onPreviewWidthInches?: (width: number | null) => void;
  unit: MeasurementUnit;
  apparelId: ApparelType;
  onChangeApparelId: (id: ApparelType) => void;
  garmentFit: GarmentFit;
  garmentSize: GarmentSize;
  onChangeGarmentFit: (fit: GarmentFit) => void;
  onChangeGarmentSize: (size: GarmentSize) => void;
  isRendering?: boolean;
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
  onPreviewWidthInches,
  unit,
  apparelId,
  onChangeApparelId,
  garmentFit,
  garmentSize,
  onChangeGarmentFit,
  onChangeGarmentSize,
  isRendering = false,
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
  const whiteStageRef = useRef<HTMLDivElement>(null);
  const blackStageRef = useRef<HTMLDivElement>(null);
  const latestBoundsRef = useRef<RenderedTransferBounds | null>(null);
  const [boundsByVariation, setBoundsByVariation] = useState<
    Record<GarmentVariation, RenderedTransferBounds | null>
  >({
    white: null,
    black: null,
  });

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
  const [activeGestureKind, setActiveGestureKind] = useState<ActiveCardGesture['kind'] | null>(
    null
  );
  const [snappedCenterX, setSnappedCenterX] = useState<boolean>(false);
  const [draftWidthInches, setDraftWidthInches] = useState<number | null>(null);
  const draftWidthRef = useRef<number | null>(null);
  const gestureRef = useRef<ActiveCardGesture | null>(null);
  const gestureRafRef = useRef<number | null>(null);
  const pendingGestureRef = useRef<{
    offset?: { x: number; y: number };
    snappedX?: boolean;
    widthInches?: number;
    customScale?: number;
    rotationDeg?: number;
  } | null>(null);

  const effectiveWidthInches = draftWidthInches ?? widthInches;
  const effectiveHeightInches =
    draftWidthInches !== null && widthInches > 0
      ? draftWidthInches * (heightInches / widthInches)
      : heightInches;

  useEffect(() => {
    if (activeGestureKind !== 'resize') {
      draftWidthRef.current = null;
      setDraftWidthInches(null);
    }
  }, [widthInches, activeGestureKind]);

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
      for (const target of ['white', 'black'] as GarmentVariation[]) {
        const el = target === 'white' ? whiteScrollRef.current : blackScrollRef.current;
        if (el && el.scrollWidth > 0 && el.scrollHeight > 0) {
          pendingScrollCenterRef.current[target] = {
            rx: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
            ry: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
          };
        }
      }
      setZoomByVariation((prev) => {
        const nextZoom = clampMockupZoom(updater(prev[v]));
        return {
          white: nextZoom,
          black: nextZoom,
        };
      });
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

  // Support direct mouse wheel zoom in/out inside each garment mockup window
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const [v, el] of [
      ['white', whiteScrollRef.current] as const,
      ['black', blackScrollRef.current] as const,
    ]) {
      if (!el) continue;
      const onWheel = (e: WheelEvent) => {
        if (e.deltaY === 0) return;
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
    const nextPlacement = nextSpec.placements.includes(placement)
      ? placement
      : nextSpec.defaultPlacement;
    if (!nextSpec.placements.includes(placement)) {
      setPlacement(nextPlacement);
    }
    setSleeveCloseup(Boolean(nextSpec.zones[nextPlacement]?.zoomCrop));
    if (
      !nextSpec.placements.includes(placement) ||
      nextSpec.supportsSizing !== activeApparel.supportsSizing
    ) {
      const nextSizeSpec = nextSpec.supportsSizing
        ? getGarmentSizeSpec(garmentFit, garmentSize)
        : null;
      onChangeWidthInches(
        getRecommendedPlacementWidthInches(nextSpec, nextPlacement, nextSizeSpec)
      );
    }
  };

  const handleSelectPlacement = (nextPlacement: PlacementPreset) => {
    setPlacement(nextPlacement);
    setOffset({ x: 0, y: 0 });
    setCustomScale(1);
    setSleeveCloseup(Boolean(activeApparel.zones[nextPlacement]?.zoomCrop));
    const targetFit: GarmentFit =
      nextPlacement === 'oversized' && activeApparel.supportsSizing
        ? 'oversized'
        : garmentFit;
    if (
      nextPlacement === 'oversized' &&
      activeApparel.supportsSizing &&
      garmentFit !== 'oversized'
    ) {
      onChangeGarmentFit('oversized');
    }
    const nextSizeSpec = activeApparel.supportsSizing
      ? getGarmentSizeSpec(targetFit, garmentSize)
      : null;
    onChangeWidthInches(
      getRecommendedPlacementWidthInches(activeApparel, nextPlacement, nextSizeSpec)
    );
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

  // Global window pointer listeners for smooth rAF-coalesced move / resize / rotate on mockup cards
  useEffect(() => {
    const flushPendingGesture = () => {
      const pending = pendingGestureRef.current;
      if (!pending) return;
      pendingGestureRef.current = null;
      if (pending.offset !== undefined) setOffset(pending.offset);
      if (pending.snappedX !== undefined) setSnappedCenterX(pending.snappedX);
      if (pending.widthInches !== undefined) {
        setDraftWidthInches(pending.widthInches);
        onPreviewWidthInches?.(pending.widthInches);
      }
      if (pending.customScale !== undefined) setCustomScale(pending.customScale);
      if (pending.rotationDeg !== undefined) setExtraRotationDeg(pending.rotationDeg);
    };

    const scheduleFlush = () => {
      if (gestureRafRef.current !== null) return;
      gestureRafRef.current = window.requestAnimationFrame(() => {
        gestureRafRef.current = null;
        flushPendingGesture();
      });
    };

    const handleWindowPointerMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g) return;

      if (g.kind === 'move') {
        const zoom = hasZoomCrop && sleeveCloseup && activeZone?.zoomCrop ? activeZone.zoomCrop.zoom : 1;
        const dx = (e.clientX - g.startClientX) / Math.max(1, g.rectW * zoom);
        const dy = (e.clientY - g.startClientY) / Math.max(1, g.rectH * zoom);

        let nextX = Math.max(g.minOffsetX, Math.min(g.maxOffsetX, g.startOffsetX + dx));
        const nextY = Math.max(g.minOffsetY, Math.min(g.maxOffsetY, g.startOffsetY + dy));

        let snapped = false;
        if (Math.abs(nextX) < 0.012 && g.minOffsetX <= 0 && g.maxOffsetX >= 0) {
          nextX = 0;
          snapped = true;
        }
        pendingGestureRef.current = {
          ...(pendingGestureRef.current ?? {}),
          snappedX: snapped,
          offset: {
            x: Math.round(nextX * 1000) / 1000,
            y: Math.round(nextY * 1000) / 1000,
          },
        };
        scheduleFlush();
      } else if (g.kind === 'resize') {
        const currDist = Math.hypot(
          e.clientX - g.centerClientX,
          e.clientY - g.centerClientY
        );
        const ratio = Math.max(0.2, currDist / Math.max(12, g.startDist));

        if (g.usesWidthInches) {
          const nextWidth = Math.max(
            0.5,
            Math.min(g.maxWidthInches, Math.round(g.startWidthInches * ratio * 10) / 10)
          );
          draftWidthRef.current = nextWidth;
          pendingGestureRef.current = {
            ...(pendingGestureRef.current ?? {}),
            widthInches: nextWidth,
          };
          scheduleFlush();
        } else {
          const nextScale = Math.max(
            0.25,
            Math.min(g.maxCustomScale, Math.round(g.startCustomScale * ratio * 100) / 100)
          );
          pendingGestureRef.current = {
            ...(pendingGestureRef.current ?? {}),
            customScale: nextScale,
          };
          scheduleFlush();
        }
      } else if (g.kind === 'rotate') {
        const currAngleRad = Math.atan2(
          e.clientY - g.centerClientY,
          e.clientX - g.centerClientX
        );
        const deltaDeg = ((currAngleRad - g.startAngleRad) * 180) / Math.PI;
        let nextDeg = g.startRotationDeg + deltaDeg;
        while (nextDeg > 180) nextDeg -= 360;
        while (nextDeg < -180) nextDeg += 360;

        for (const snap of CARD_SNAP_ANGLES) {
          if (Math.abs(nextDeg - snap) <= 3.5) {
            nextDeg = snap;
            break;
          }
        }
        pendingGestureRef.current = {
          ...(pendingGestureRef.current ?? {}),
          rotationDeg: Math.round(nextDeg),
        };
        scheduleFlush();
      }
    };

    const handleWindowPointerUp = () => {
      if (gestureRafRef.current !== null) {
        window.cancelAnimationFrame(gestureRafRef.current);
        gestureRafRef.current = null;
      }
      flushPendingGesture();
      if (draftWidthRef.current !== null) {
        const finalWidth = draftWidthRef.current;
        draftWidthRef.current = null;
        setDraftWidthInches(null);
        onPreviewWidthInches?.(null);
        onChangeWidthInches(finalWidth);
      }
      if (!gestureRef.current) return;
      gestureRef.current = null;
      setActiveGestureKind(null);
      setSnappedCenterX(false);
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      if (gestureRafRef.current !== null) {
        window.cancelAnimationFrame(gestureRafRef.current);
        gestureRafRef.current = null;
      }
      pendingGestureRef.current = null;
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [hasZoomCrop, sleeveCloseup, activeZone, onChangeWidthInches, onPreviewWidthInches]);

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
      widthInches: effectiveWidthInches,
      garmentFit,
      garmentSize,
      offsetXNorm: offset.x,
      offsetYNorm: offset.y,
      customScale: 1,
      extraRotationDeg,
      flipTransferX,
      flipTransferY,
      transferOpacity: transferOpacity / 100,
      fabricBlend,
      sleeveCloseup: hasZoomCrop && sleeveCloseup,
      fastInteractive: activeGestureKind !== null,
    });
    if (nextBounds) latestBoundsRef.current = nextBounds;
    setBoundsByVariation((prev) => ({ ...prev, white: nextBounds }));
  }, [
    activeApparel,
    whiteTemplate,
    activeLightSwatch,
    whiteResult,
    placement,
    effectiveWidthInches,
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
    activeGestureKind,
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
      widthInches: effectiveWidthInches,
      garmentFit,
      garmentSize,
      offsetXNorm: offset.x,
      offsetYNorm: offset.y,
      customScale: 1,
      extraRotationDeg,
      flipTransferX,
      flipTransferY,
      transferOpacity: transferOpacity / 100,
      fabricBlend,
      sleeveCloseup: hasZoomCrop && sleeveCloseup,
      fastInteractive: activeGestureKind !== null,
    });
    if (nextBounds) latestBoundsRef.current = nextBounds;
    setBoundsByVariation((prev) => ({ ...prev, black: nextBounds }));
  }, [
    activeApparel,
    blackTemplate,
    activeDarkSwatch,
    blackResult,
    placement,
    effectiveWidthInches,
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
    activeGestureKind,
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

  const startMoveGesture = (
    e: React.PointerEvent,
    v: GarmentVariation,
    fromTransformBox = false
  ) => {
    const stageEl = v === 'white' ? whiteStageRef.current : blackStageRef.current;
    if (loupeActive || !stageEl) return;
    if (e.pointerType === 'touch' && zoomByVariation[v] > 1 && !fromTransformBox) return;
    e.preventDefault();
    const rect = stageEl.getBoundingClientRect();
    const b = boundsByVariation[v] ?? latestBoundsRef.current;
    gestureRef.current = {
      kind: 'move',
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
    setActiveGestureKind('move');
  };

  const startResizeGesture = (e: React.PointerEvent, v: GarmentVariation) => {
    const stageEl = v === 'white' ? whiteStageRef.current : blackStageRef.current;
    const b = boundsByVariation[v] ?? latestBoundsRef.current;
    if (loupeActive || !stageEl || !b) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageEl.getBoundingClientRect();
    const centerClientX = rect.left + (b.cx / b.canvasW) * rect.width;
    const centerClientY = rect.top + (b.cy / b.canvasH) * rect.height;
    const startDist = Math.max(
      12,
      Math.hypot(e.clientX - centerClientX, e.clientY - centerClientY)
    );
    gestureRef.current = {
      kind: 'resize',
      centerClientX,
      centerClientY,
      startDist,
      startWidthInches: effectiveWidthInches,
      startCustomScale: customScale,
      maxWidthInches: Math.max(effectiveWidthInches, b.maxCanvasWidthInches),
      maxCustomScale: Math.max(customScale, b.maxCanvasCustomScale),
      usesWidthInches: true,
    };
    setActiveGestureKind('resize');
  };

  const startRotateGesture = (e: React.PointerEvent, v: GarmentVariation) => {
    const stageEl = v === 'white' ? whiteStageRef.current : blackStageRef.current;
    const b = boundsByVariation[v] ?? latestBoundsRef.current;
    if (loupeActive || !stageEl || !b) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageEl.getBoundingClientRect();
    const centerClientX = rect.left + (b.cx / b.canvasW) * rect.width;
    const centerClientY = rect.top + (b.cy / b.canvasH) * rect.height;
    const startAngleRad = Math.atan2(
      e.clientY - centerClientY,
      e.clientX - centerClientX
    );
    gestureRef.current = {
      kind: 'rotate',
      centerClientX,
      centerClientY,
      startAngleRad,
      startRotationDeg: extraRotationDeg,
    };
    setActiveGestureKind('rotate');
  };

  const handleStagePointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
    v: GarmentVariation
  ) => {
    if (!loupeActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setHoverInfo({ variation: v, nx, ny });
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
    const stageRef = isWhite ? whiteStageRef : blackStageRef;
    const activeTemplate = isWhite ? whiteTemplate : blackTemplate;
    const cardBounds = boundsByVariation[v];
    const isHovered = hoverInfo?.variation === v;
    const cardZoom = zoomByVariation[v];
    const vp = viewportSizeByVar[v];
    const boxLeftPct = cardBounds ? (cardBounds.cx / cardBounds.canvasW) * 100 : 50;
    const boxTopPct = cardBounds ? (cardBounds.cy / cardBounds.canvasH) * 100 : 50;
    const boxWidthPct = cardBounds ? (cardBounds.drawW / cardBounds.canvasW) * 100 : 0;
    const boxHeightPct = cardBounds ? (cardBounds.drawH / cardBounds.canvasH) * 100 : 0;
    const maxCustomScale = Math.max(
      2,
      cardBounds ? Math.ceil(cardBounds.maxCanvasCustomScale * 100) / 100 : 5,
      customScale
    );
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
          className={`relative overflow-hidden bg-[var(--bg-canvas-well)] ${viewMode === 'both'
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
            className="w-full h-full overflow-auto flex pt-12 pb-6 px-3 sm:pt-14 sm:pb-7 sm:px-4"
          >
            <div
              ref={stageRef}
              onPointerDown={(e) => startMoveGesture(e, v)}
              onPointerMove={(e) => handleStagePointerMove(e, v)}
              onPointerLeave={() => {
                setHoverInfo((prev) => (prev?.variation === v ? null : prev));
              }}
              className={`relative m-auto inline-block select-none rounded-lg shrink-0 ${cardZoom > 1 ? '' : 'touch-none'
                } ${loupeActive
                  ? 'cursor-none'
                  : activeGestureKind === 'move'
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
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

              {!loadingTemplates && templateError && !activeTemplate && (
                <div className="absolute inset-0 bg-[#101319]/90 rounded-lg p-4 flex items-center justify-center text-center text-xs text-red-300">
                  {templateError}
                </div>
              )}

              {/* Vertical Center Snap Alignment Guide */}
              {snappedCenterX && !loupeActive && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#3B82F6]/80"
                  style={{ boxShadow: '0 0 8px rgba(59, 130, 246, 0.7)' }}
                />
              )}

              {/* Interactive Artwork Transform Boundary (Move + 4 Corner Resize + Top Rotate) */}
              {!loupeActive && !loadingTemplates && cardBounds && cardBounds.drawW > 0 && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    startMoveGesture(e, v, true);
                  }}
                  className="absolute touch-none border-2 border-[#3B82F6] bg-[#3B82F6]/[0.04] hover:bg-[#3B82F6]/[0.08] transition-colors cursor-move"
                  style={{
                    left: `${boxLeftPct}%`,
                    top: `${boxTopPct}%`,
                    width: `${boxWidthPct}%`,
                    height: `${boxHeightPct}%`,
                    transform: `translate(-50%, -50%) rotate(${cardBounds.rotationDeg}deg)`,
                  }}
                >
                  {/* Top Rotation Stem & Handle */}
                  <div className="absolute left-1/2 -top-8 -translate-x-1/2 flex flex-col items-center">
                    <button
                      type="button"
                      aria-label="Rotate artwork"
                      data-tooltip="Drag to rotate artwork angle (snaps every 45°). Use Left/Right arrows for 5° steps."
                      onPointerDown={(e) => startRotateGesture(e, v)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          const step = e.key === 'ArrowRight' ? 5 : -5;
                          let next = extraRotationDeg + step;
                          while (next > 180) next -= 360;
                          while (next < -180) next += 360;
                          setExtraRotationDeg(next);
                        }
                      }}
                      className="w-5 h-5 rounded-full bg-white border-2 border-[#2563EB] text-[#2563EB] shadow-md flex items-center justify-center hover:scale-110 transition-transform cursor-grab active:cursor-grabbing"
                    >
                      <RotateCw className="w-2.5 h-2.5" />
                    </button>
                    <div className="w-[1.5px] h-2.5 bg-[#3B82F6]" />
                  </div>

                  {/* 4 Corner Proportional Resize Handles */}
                  {(
                    [
                      { id: 'nw', pos: '-top-2 -left-2', cursor: 'cursor-nwse-resize' },
                      { id: 'ne', pos: '-top-2 -right-2', cursor: 'cursor-nesw-resize' },
                      { id: 'sw', pos: '-bottom-2 -left-2', cursor: 'cursor-nesw-resize' },
                      { id: 'se', pos: '-bottom-2 -right-2', cursor: 'cursor-nwse-resize' },
                    ] as const
                  ).map((corner) => (
                    <button
                      key={corner.id}
                      type="button"
                      aria-label={`Resize artwork from ${corner.id} corner`}
                      data-tooltip="Drag corner handle to resize artwork proportionally, or use Arrow keys"
                      onPointerDown={(e) => startResizeGesture(e, v)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'ArrowUp' ||
                          e.key === 'ArrowRight' ||
                          e.key === 'ArrowDown' ||
                          e.key === 'ArrowLeft'
                        ) {
                          e.preventDefault();
                          const grow = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1;
                          onChangeWidthInches(
                            Math.max(0.5, Number((effectiveWidthInches + grow * 0.25).toFixed(2)))
                          );
                        }
                      }}
                      className={`absolute ${corner.pos} ${corner.cursor} w-4 h-4 rounded-sm bg-white border-2 border-[#2563EB] shadow-md hover:scale-125 transition-transform`}
                    />
                  ))}

                  {/* Live Readout Badge Below Artwork */}
                  <div className="pointer-events-none absolute left-1/2 -bottom-6 -translate-x-1/2 whitespace-nowrap">
                    <span className="px-1.5 py-0.5 rounded bg-[#0F172A]/90 border border-[#3B82F6]/60 text-[10px] font-mono-tabular text-white shadow">
                      {formatDims(effectiveWidthInches, effectiveHeightInches, unit, 1, 1)}
                      {extraRotationDeg !== 0 ? ` · ${extraRotationDeg}°` : ''}
                    </span>
                  </div>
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
          <MatrixLoadingOverlay
            active={Boolean(isRendering || loadingTemplates)}
            label={
              loadingTemplates
                ? `Loading ${activeApparel.label.toLowerCase()}...`
                : 'Updating design...'
            }
          />
        </div>

        {/* Card Footer: Placement Info + Save Mockup */}
        <div className="px-3 sm:px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] min-w-0 flex-1 truncate">
            {placement === 'full-front' || placement === 'full-back' || placement === 'oversized'
              ? `${PLACEMENT_META[placement].label} (${formatDims(effectiveWidthInches, effectiveHeightInches, unit, 1, 1)})`
              : formatPlacementShortSpec(placement, unit)}
            {activeApparel.supportsSizing && effectiveChestInches && activeSizeSpec
              ? ` · ${garmentSize} ${fitLabel} (${formatLength(effectiveChestInches, unit, 1, 1)} × ${formatLength(activeSizeSpec.lengthInches, unit, 1, 1)})`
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
                      {sz} ({formatCompactLength(sp.chestInches + (activeApparel.chestOffsetInches ?? 0), unit)}×{formatCompactLength(sp.lengthInches, unit)})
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
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm">
              <MatrixLoadingOverlay active label="Loading mockup..." />
            </div>
          }
        >
          <MockupMaximizeModal
            variation={maximizedVariation}
            onChangeVariation={setMaximizedVariation}
            apparel={activeApparel}
            whiteTemplate={whiteTemplate}
            blackTemplate={blackTemplate}
            loadingTemplates={loadingTemplates}
            isRendering={isRendering}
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
            onPreviewWidthInches={onPreviewWidthInches}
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
