import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Focus,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { MatrixLoadingOverlay } from './MatrixLoadingOverlay';
import {
  MOCKUP_ZOOM_STEP,
  MockupZoomControls,
  clampMockupZoom,
} from './MockupZoomControls';
import {
  DARK_FABRIC_SWATCHES,
  LIGHT_FABRIC_SWATCHES,
  PLACEMENT_META,
  formatPlacementShortSpec,
  renderApparelMockupCanvas,
  type ApparelSpec,
  type LoadedApparelTemplate,
  type PlacementPreset,
  type RenderedTransferBounds,
} from '../dtf/apparelCatalog';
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

interface MockupMaximizeModalProps {
  variation: GarmentVariation;
  onChangeVariation: (v: GarmentVariation) => void;
  apparel: ApparelSpec;
  whiteTemplate: LoadedApparelTemplate | null;
  blackTemplate: LoadedApparelTemplate | null;
  loadingTemplates: boolean;
  isRendering?: boolean;
  whiteResult: DtfRenderResult | null;
  blackResult: DtfRenderResult | null;
  settings: HalftoneSettings;
  lightSwatchId: string;
  darkSwatchId: string;
  onChangeLightSwatchId: (id: string) => void;
  onChangeDarkSwatchId: (id: string) => void;
  placement: PlacementPreset;
  onSelectPlacement: (p: PlacementPreset) => void;
  sleeveCloseup: boolean;
  onToggleSleeveCloseup: () => void;
  widthInches: number;
  heightInches: number;
  onChangeWidthInches: (w: number) => void;
  unit: MeasurementUnit;
  garmentFit: GarmentFit;
  garmentSize: GarmentSize;
  onChangeGarmentFit: (fit: GarmentFit) => void;
  onChangeGarmentSize: (size: GarmentSize) => void;
  offset: { x: number; y: number };
  onChangeOffset: (next: { x: number; y: number }) => void;
  customScale: number;
  onChangeCustomScale: (scale: number) => void;
  extraRotationDeg: number;
  onChangeExtraRotationDeg: (deg: number) => void;
  flipTransferX: boolean;
  flipTransferY: boolean;
  onToggleFlipX: () => void;
  onToggleFlipY: () => void;
  transferOpacity: number;
  onChangeTransferOpacity: (v: number) => void;
  fabricBlend: boolean;
  onChangeFabricBlend: (v: boolean) => void;
  onResetTransform: () => void;
  onSaveMockup: (canvas: HTMLCanvasElement | null, v: GarmentVariation) => void;
  onMinimize: () => void;
}

type ActiveGesture =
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

const SNAP_ANGLES = [-180, -135, -90, -45, 0, 45, 90, 135, 180];

export const MockupMaximizeModal: React.FC<MockupMaximizeModalProps> = ({
  variation,
  onChangeVariation,
  apparel,
  whiteTemplate,
  blackTemplate,
  loadingTemplates,
  isRendering = false,
  whiteResult,
  blackResult,
  settings,
  lightSwatchId,
  darkSwatchId,
  onChangeLightSwatchId,
  onChangeDarkSwatchId,
  placement,
  onSelectPlacement,
  sleeveCloseup,
  onToggleSleeveCloseup,
  widthInches,
  heightInches,
  onChangeWidthInches,
  unit,
  garmentFit,
  garmentSize,
  onChangeGarmentFit,
  onChangeGarmentSize,
  offset,
  onChangeOffset,
  customScale,
  onChangeCustomScale,
  extraRotationDeg,
  onChangeExtraRotationDeg,
  flipTransferX,
  flipTransferY,
  onToggleFlipX,
  onToggleFlipY,
  transferOpacity,
  onChangeTransferOpacity,
  fabricBlend,
  onChangeFabricBlend,
  onResetTransform,
  onSaveMockup,
  onMinimize,
}) => {
  const isWhite = variation === 'white';
  const activeTemplate = isWhite ? whiteTemplate : blackTemplate;
  const activeResult = isWhite ? whiteResult : blackResult;
  const swatches = isWhite ? LIGHT_FABRIC_SWATCHES : DARK_FABRIC_SWATCHES;
  const activeSwatchId = isWhite ? lightSwatchId : darkSwatchId;
  const activeSwatch = swatches.find((s) => s.id === activeSwatchId) ?? swatches[0];

  const activeZone = apparel.zones[placement];
  const hasZoomCrop = Boolean(activeZone?.zoomCrop);
  const fitLabel = garmentFit === 'standard' ? 'Standard' : 'Oversized';

  const isFullTorsoPlacement =
    apparel.supportsSizing &&
    (placement === 'full-front' || placement === 'full-back' || placement === 'oversized');

  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [loupeActive, setLoupeActive] = useState<boolean>(false);
  const [showMobileControls, setShowMobileControls] = useState<boolean>(false);
  const [bounds, setBounds] = useState<RenderedTransferBounds | null>(null);
  const [activeGestureKind, setActiveGestureKind] = useState<ActiveGesture['kind'] | null>(null);
  const [snappedCenterX, setSnappedCenterX] = useState<boolean>(false);
  const [hoverPos, setHoverPos] = useState<{ nx: number; ny: number } | null>(null);
  const [modalZoom, setModalZoom] = useState<number>(1);
  const [draftWidthInches, setDraftWidthInches] = useState<number | null>(null);
  const [viewportSize, setViewportSize] = useState<{ availW: number; availH: number }>({
    availW: 0,
    availH: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<ActiveGesture | null>(null);
  const pendingScrollCenterRef = useRef<{ rx: number; ry: number } | null>(null);
  const draftWidthRef = useRef<number | null>(null);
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

  const commitDraftWidth = useCallback(() => {
    if (draftWidthRef.current !== null) {
      const finalWidth = draftWidthRef.current;
      draftWidthRef.current = null;
      setDraftWidthInches(null);
      onChangeWidthInches(finalWidth);
    }
  }, [onChangeWidthInches]);

  useEffect(() => {
    if (activeGestureKind !== 'resize') {
      draftWidthRef.current = null;
      setDraftWidthInches(null);
    }
  }, [widthInches, activeGestureKind]);

  const updateModalZoom = useCallback((updater: (prev: number) => number) => {
    const el = scrollContainerRef.current;
    if (el && el.scrollWidth > 0 && el.scrollHeight > 0) {
      pendingScrollCenterRef.current = {
        rx: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
        ry: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
      };
    }
    setModalZoom((prev) => clampMockupZoom(updater(prev)));
  }, []);

  // Measure modal scroll viewport (minus exact CSS padding) so 100% Fit never overflows
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const cs = window.getComputedStyle(el);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const availW = Math.max(140, el.clientWidth - padX);
      const availH = Math.max(140, el.clientHeight - padY);
      setViewportSize((prev) =>
        prev.availW === availW && prev.availH === availH ? prev : { availW, availH }
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep focal center stable when zooming in or out inside the modal
  useLayoutEffect(() => {
    const pending = pendingScrollCenterRef.current;
    if (!pending) return;
    pendingScrollCenterRef.current = null;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, pending.rx * el.scrollWidth - el.clientWidth / 2);
    el.scrollTop = Math.max(0, pending.ry * el.scrollHeight - el.clientHeight / 2);
  }, [modalZoom]);

  // Support direct mouse wheel zoom in/out on the maximized modal canvas
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? MOCKUP_ZOOM_STEP : -MOCKUP_ZOOM_STEP;
      updateModalZoom((prev) => prev + delta);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [updateModalZoom]);

  // Focus trap, initial focus, focus restoration & Escape key handling
  useEffect(() => {
    const previousFocused = document.activeElement as HTMLElement | null;
    const dialogEl = dialogRef.current;
    if (dialogEl) {
      const firstFocusable = dialogEl.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      (firstFocusable ?? dialogEl).focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onMinimize();
        return;
      }
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      const isTextInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      if (!isTextInput) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          updateModalZoom((prev) => prev + MOCKUP_ZOOM_STEP);
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          updateModalZoom((prev) => prev - MOCKUP_ZOOM_STEP);
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          updateModalZoom(() => 1);
          return;
        }
      }
      if (e.key === 'Tab' && dialogEl) {
        const focusables = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogEl.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialogEl.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (previousFocused && typeof previousFocused.focus === 'function') {
        previousFocused.focus();
      }
    };
  }, [onMinimize, updateModalZoom]);

  // Render high-res mockup inside modal & capture exact rendered transfer bounds
  useEffect(() => {
    if (!activeTemplate || !canvasRef.current) return;
    const nextBounds = renderApparelMockupCanvas({
      target: canvasRef.current,
      apparel,
      template: activeTemplate,
      variation,
      swatch: activeSwatch,
      transfer: activeResult?.compositeCanvas ?? null,
      placement,
      widthInches: effectiveWidthInches,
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
      fastInteractive: activeGestureKind !== null,
    });
    setBounds(nextBounds);
  }, [
    apparel,
    activeTemplate,
    variation,
    activeSwatch,
    activeResult,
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
    activeGestureKind,
  ]);

  // Update 4.5x Fabric Loupe inside modal
  useEffect(() => {
    if (!loupeActive || !hoverPos || !canvasRef.current || !loupeRef.current) return;
    const srcCanvas = canvasRef.current;
    const destCanvas = loupeRef.current;
    const size = 204;
    destCanvas.width = size;
    destCanvas.height = size;
    const ctx = destCanvas.getContext('2d');
    if (!ctx) return;

    const sampleSpan = 165;
    const sx = Math.max(
      0,
      Math.min(
        srcCanvas.width - sampleSpan,
        Math.round(hoverPos.nx * srcCanvas.width - sampleSpan / 2)
      )
    );
    const sy = Math.max(
      0,
      Math.min(
        srcCanvas.height - sampleSpan,
        Math.round(hoverPos.ny * srcCanvas.height - sampleSpan / 2)
      )
    );

    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(srcCanvas, sx, sy, sampleSpan, sampleSpan, 0, 0, size, size);
  }, [
    loupeActive,
    hoverPos,
    bounds,
    transferOpacity,
    fabricBlend,
    activeSwatch,
    variation,
  ]);

  // Global window pointer listeners for smooth rAF-coalesced drag / resize / rotate even if pointer exits handle
  useEffect(() => {
    const flushPendingGesture = () => {
      const pending = pendingGestureRef.current;
      if (!pending) return;
      pendingGestureRef.current = null;
      if (pending.offset !== undefined) onChangeOffset(pending.offset);
      if (pending.snappedX !== undefined) setSnappedCenterX(pending.snappedX);
      if (pending.widthInches !== undefined) setDraftWidthInches(pending.widthInches);
      if (pending.customScale !== undefined) onChangeCustomScale(pending.customScale);
      if (pending.rotationDeg !== undefined) onChangeExtraRotationDeg(pending.rotationDeg);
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
            2,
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

        for (const snap of SNAP_ANGLES) {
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
  }, [
    hasZoomCrop,
    sleeveCloseup,
    activeZone,
    onChangeOffset,
    onChangeWidthInches,
    onChangeCustomScale,
    onChangeExtraRotationDeg,
  ]);

  const startMoveGesture = (e: React.PointerEvent, fromTransformBox = false) => {
    if (loupeActive || !stageWrapperRef.current) return;
    if (e.pointerType === 'touch' && modalZoom > 1 && !fromTransformBox) {
      return;
    }
    e.preventDefault();
    const rect = stageWrapperRef.current.getBoundingClientRect();
    gestureRef.current = {
      kind: 'move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffsetX: bounds ? bounds.effectiveOffsetX : offset.x,
      startOffsetY: bounds ? bounds.effectiveOffsetY : offset.y,
      minOffsetX: bounds ? bounds.minOffsetX : -0.5,
      maxOffsetX: bounds ? bounds.maxOffsetX : 0.5,
      minOffsetY: bounds ? bounds.minOffsetY : -0.5,
      maxOffsetY: bounds ? bounds.maxOffsetY : 0.5,
      rectW: rect.width,
      rectH: rect.height,
    };
    setActiveGestureKind('move');
  };

  const startResizeGesture = (e: React.PointerEvent) => {
    if (loupeActive || !stageWrapperRef.current || !bounds) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageWrapperRef.current.getBoundingClientRect();
    const centerClientX = rect.left + (bounds.cx / bounds.canvasW) * rect.width;
    const centerClientY = rect.top + (bounds.cy / bounds.canvasH) * rect.height;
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
      maxWidthInches: Math.max(effectiveWidthInches, bounds ? bounds.maxCanvasWidthInches : 120),
      maxCustomScale: Math.max(customScale, bounds ? bounds.maxCanvasCustomScale : 5),
      usesWidthInches: isFullTorsoPlacement,
    };
    setActiveGestureKind('resize');
  };

  const startRotateGesture = (e: React.PointerEvent) => {
    if (loupeActive || !stageWrapperRef.current || !bounds) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageWrapperRef.current.getBoundingClientRect();
    const centerClientX = rect.left + (bounds.cx / bounds.canvasW) * rect.width;
    const centerClientY = rect.top + (bounds.cy / bounds.canvasH) * rect.height;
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

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    setHoverPos({ nx, ny });
  };

  const hasCustomTransform =
    Math.abs(offset.x) > 0.004 ||
    Math.abs(offset.y) > 0.004 ||
    (!isFullTorsoPlacement && Math.abs(customScale - 1) > 0.01) ||
    Math.abs(extraRotationDeg) > 0 ||
    flipTransferX ||
    flipTransferY;

  const boxLeftPct = bounds ? (bounds.cx / bounds.canvasW) * 100 : 50;
  const boxTopPct = bounds ? (bounds.cy / bounds.canvasH) * 100 : 50;
  const boxWidthPct = bounds ? (bounds.drawW / bounds.canvasW) * 100 : 0;
  const boxHeightPct = bounds ? (bounds.drawH / bounds.canvasH) * 100 : 0;

  const canvasMaxWidthInches = bounds
    ? Math.ceil(bounds.maxCanvasWidthInches * 10) / 10
    : 48;
  const sliderMaxWidthInches = Math.max(
    Math.ceil(canvasMaxWidthInches),
    Math.ceil(effectiveWidthInches),
    24
  );
  const maxCustomScale = Math.max(
    2,
    bounds ? Math.ceil(bounds.maxCanvasCustomScale * 100) / 100 : 5,
    customScale
  );
  const sliderMinOffsetX = Math.round((bounds?.minOffsetX ?? -0.5) * 100);
  const sliderMaxOffsetX = Math.round((bounds?.maxOffsetX ?? 0.5) * 100);
  const sliderMinOffsetY = Math.round((bounds?.minOffsetY ?? -0.5) * 100);
  const sliderMaxOffsetY = Math.round((bounds?.maxOffsetY ?? 0.5) * 100);
  const displayOffsetX = bounds ? bounds.effectiveOffsetX : offset.x;
  const displayOffsetY = bounds ? bounds.effectiveOffsetY : offset.y;

  let modalZoomStyle: React.CSSProperties | undefined;
  if (activeTemplate && viewportSize.availW > 0 && viewportSize.availH > 0) {
    const ar = activeTemplate.width / Math.max(1, activeTemplate.height);
    const fitH = Math.min(viewportSize.availH, viewportSize.availW / ar);
    const fitW = fitH * ar;
    modalZoomStyle = {
      width: `${Math.floor(fitW * modalZoom)}px`,
      height: `${Math.floor(fitH * modalZoom)}px`,
    };
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`Maximized ${isWhite ? 'Light' : 'Dark'} ${apparel.label} Mockup Editor`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onMinimize();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-1.5 sm:p-4 outline-none"
    >
      <div className="w-full max-w-[1380px] h-[calc(100dvh-12px)] sm:h-[calc(100dvh-32px)] bg-[var(--bg-panel)] border border-[var(--border-strong)] rounded-xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-2.5 sm:px-4 py-2 sm:py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center justify-between gap-1.5 sm:gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {isWhite ? `Light ${apparel.label}` : `Dark ${apparel.label}`}
              </h2>
              {apparel.supportsSizing && (
                <span className="text-xs font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                  · {garmentSize} {fitLabel}
                </span>
              )}
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                ·
                <span
                  className="inline-block w-3 h-3 rounded-sm border border-neutral-500/45"
                  style={{ backgroundColor: activeSwatch.hex }}
                />
                {activeSwatch.label}
              </span>
            </div>

            {/* Quick Light / Dark Garment Switcher */}
            <div className="flex items-center gap-0.5 p-0.5 bg-[var(--bg-app)] rounded-md border border-[var(--border-subtle)]">
              {(
                [
                  { id: 'white', label: 'Light' },
                  { id: 'black', label: 'Dark' },
                ] as Array<{ id: GarmentVariation; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-tooltip={`Switch maximized view to ${item.label.toLowerCase()} ${apparel.label.toLowerCase()}`}
                  onClick={() => onChangeVariation(item.id)}
                  className={`px-2.5 py-1 rounded text-xs transition-colors cursor-pointer ${
                    variation === item.id
                      ? 'bg-[#2563EB] text-white font-medium'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMobileControls((v) => !v)}
              data-tooltip={
                showMobileControls
                  ? 'Hide resize, position, and fabric controls'
                  : 'Show resize, position, and fabric controls'
              }
              className={`lg:hidden px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                showMobileControls
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Controls</span>
            </button>

            <button
              type="button"
              disabled={loupeActive}
              onClick={() => setShowGuides((v) => !v)}
              aria-label={showGuides ? 'Hide transform guides' : 'Show transform guides'}
              data-tooltip={
                loupeActive
                  ? 'Turn off Loupe to toggle on-canvas guides'
                  : showGuides
                  ? 'Hide on-canvas resize and rotation handles'
                  : 'Show on-canvas resize and rotation handles'
              }
              className={`px-2 sm:px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 ${
                showGuides && !loupeActive
                  ? 'bg-[var(--bg-active)] border-[var(--border-strong)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {showGuides ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">Guides</span>
            </button>

            <button
              type="button"
              aria-label={loupeActive ? 'Disable 4.5× fabric loupe' : 'Enable 4.5× fabric loupe'}
              data-tooltip={
                loupeActive
                  ? 'Turn off the 4.5× fabric halftone loupe'
                  : 'Inspect halftone dots on fabric at 4.5× zoom'
              }
              onClick={() => setLoupeActive((v) => !v)}
              className={`px-2 sm:px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                loupeActive
                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                  : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Loupe</span>
            </button>

            <button
              type="button"
              disabled={loadingTemplates || !activeTemplate}
              aria-label="Save maximized mockup as PNG"
              data-tooltip="Save this maximized garment mockup as a PNG image"
              onClick={() => onSaveMockup(canvasRef.current, variation)}
              className="px-2 sm:px-2.5 py-1.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Save PNG</span>
            </button>

            <button
              type="button"
              onClick={onMinimize}
              data-tooltip="Minimize and return to the side-by-side mockup preview (Esc)"
              className="px-2.5 sm:px-3 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Minimize</span>
            </button>
          </div>
        </div>

        {/* Modal Body: Interactive Studio Canvas + Manipulation Inspector */}
        <div className="flex-1 flex flex-col sm:flex-row min-h-0 overflow-hidden">
          {/* Left: Maximized Interactive Apparel Canvas */}
          <div className="flex-1 bg-[var(--bg-canvas-well)] flex flex-col min-w-0 min-h-0 relative">
            <MockupZoomControls
              zoom={modalZoom}
              onZoomIn={() => updateModalZoom((prev) => prev + MOCKUP_ZOOM_STEP)}
              onZoomOut={() => updateModalZoom((prev) => prev - MOCKUP_ZOOM_STEP)}
              onResetZoom={() => updateModalZoom(() => 1)}
              ariaScope={`maximized ${isWhite ? 'Light' : 'Dark'} ${apparel.label}`}
              className="absolute top-3 left-3 z-20"
            />

            <div
              ref={scrollContainerRef}
              className="flex-1 min-h-0 overflow-auto flex pt-12 pb-6 px-4 sm:pt-14 sm:pb-8 sm:px-8 lg:p-12"
            >
              <div
                ref={stageWrapperRef}
                onPointerDown={startMoveGesture}
                onPointerMove={handleStagePointerMove}
                onPointerLeave={() => setHoverPos(null)}
                className={`relative m-auto inline-block select-none rounded-xl shadow-xl shrink-0 ${
                  modalZoom > 1 ? '' : 'touch-none'
                } ${
                  loupeActive
                    ? 'cursor-none'
                    : activeGestureKind === 'move'
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                }`}
              >
                <canvas
                  ref={canvasRef}
                  style={modalZoomStyle}
                  className={
                    modalZoomStyle
                      ? 'block rounded-xl'
                      : `block w-auto h-auto max-w-full object-contain rounded-xl ${
                          showMobileControls
                            ? 'max-h-[44dvh] sm:max-h-[78dvh]'
                            : 'max-h-[65dvh] sm:max-h-[78dvh]'
                        }`
                  }
                />

                {/* Vertical Center Snap Alignment Guide */}
                {snappedCenterX && !loupeActive && (
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#3B82F6]/80"
                    style={{ boxShadow: '0 0 8px rgba(59, 130, 246, 0.7)' }}
                  />
                )}

                {/* Interactive Artwork Transform Frame (Move + 4 Corner Resize + Top Rotate) */}
                {showGuides && !loupeActive && !loadingTemplates && bounds && bounds.drawW > 0 && (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      startMoveGesture(e, true);
                    }}
                    className="absolute touch-none border-2 border-[#3B82F6] bg-[#3B82F6]/[0.04] hover:bg-[#3B82F6]/[0.08] transition-colors cursor-move"
                    style={{
                      left: `${boxLeftPct}%`,
                      top: `${boxTopPct}%`,
                      width: `${boxWidthPct}%`,
                      height: `${boxHeightPct}%`,
                      transform: `translate(-50%, -50%) rotate(${bounds.rotationDeg}deg)`,
                    }}
                  >
                    {/* Top Rotation Stem & Handle */}
                    <div className="absolute left-1/2 -top-9 -translate-x-1/2 flex flex-col items-center">
                      <button
                        type="button"
                        aria-label="Rotate artwork"
                        data-tooltip="Drag to rotate artwork angle (snaps every 45°). Use Left/Right arrows for 5° steps."
                        onPointerDown={startRotateGesture}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                            e.preventDefault();
                            const step = e.key === 'ArrowRight' ? 5 : -5;
                            let next = extraRotationDeg + step;
                            while (next > 180) next -= 360;
                            while (next < -180) next += 360;
                            onChangeExtraRotationDeg(next);
                          }
                        }}
                        className="w-6 h-6 rounded-full bg-white border-2 border-[#2563EB] text-[#2563EB] shadow-md flex items-center justify-center hover:scale-110 transition-transform cursor-grab active:cursor-grabbing"
                      >
                        <RotateCw className="w-3 h-3" />
                      </button>
                      <div className="w-[1.5px] h-3 bg-[#3B82F6]" />
                    </div>

                    {/* 4 Corner Proportional Resize Handles */}
                    {(
                      [
                        { id: 'nw', pos: '-top-2.5 -left-2.5 sm:-top-2 sm:-left-2', cursor: 'cursor-nwse-resize' },
                        { id: 'ne', pos: '-top-2.5 -right-2.5 sm:-top-2 sm:-right-2', cursor: 'cursor-nesw-resize' },
                        { id: 'sw', pos: '-bottom-2.5 -left-2.5 sm:-bottom-2 sm:-left-2', cursor: 'cursor-nesw-resize' },
                        { id: 'se', pos: '-bottom-2.5 -right-2.5 sm:-bottom-2 sm:-right-2', cursor: 'cursor-nwse-resize' },
                      ] as const
                    ).map((corner) => (
                      <button
                        key={corner.id}
                        type="button"
                        aria-label={`Resize artwork from ${corner.id} corner`}
                        data-tooltip="Drag corner handle to resize artwork proportionally, or use Arrow keys"
                        onPointerDown={startResizeGesture}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'ArrowUp' ||
                            e.key === 'ArrowRight' ||
                            e.key === 'ArrowDown' ||
                            e.key === 'ArrowLeft'
                          ) {
                            e.preventDefault();
                            const grow = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1;
                            if (isFullTorsoPlacement) {
                              onChangeWidthInches(
                                Math.max(2, Number((widthInches + grow * 0.25).toFixed(2)))
                              );
                            } else {
                              onChangeCustomScale(
                                Math.max(0.25, Math.min(maxCustomScale, Number((customScale + grow * 0.05).toFixed(2))))
                              );
                            }
                          }
                        }}
                        className={`absolute ${corner.pos} ${corner.cursor} w-5 h-5 sm:w-4 sm:h-4 rounded-sm bg-white border-2 border-[#2563EB] shadow-md hover:scale-125 transition-transform`}
                      />
                    ))}

                    {/* Live Readout Badge Below Artwork */}
                    <div className="pointer-events-none absolute left-1/2 -bottom-7 -translate-x-1/2 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-[#0F172A]/90 border border-[#3B82F6]/60 text-[10px] font-mono-tabular text-white shadow">
                        {isFullTorsoPlacement
                          ? formatDims(effectiveWidthInches, effectiveHeightInches, unit, 1, 1)
                          : `${Math.round(customScale * 100)}%`}
                        {extraRotationDeg !== 0 ? ` · ${extraRotationDeg}°` : ''}
                      </span>
                    </div>
                  </div>
                )}

                {/* 4.5x Live Fabric + Halftone Magnifier Loupe */}
                {loupeActive && hoverPos && !loadingTemplates && (
                  <div
                    className="absolute pointer-events-none rounded-full border-2 border-[#3B82F6] shadow-2xl overflow-hidden bg-[#101319]"
                    style={{
                      width: 204,
                      height: 204,
                      left: `calc(${hoverPos.nx * 100}% - 102px)`,
                      top: `calc(${hoverPos.ny * 100}% - 102px)`,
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

            {/* Subtle Bottom Canvas Hint Bar */}
            <div className="hidden md:flex px-3 sm:px-5 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] text-[var(--text-muted)] shrink-0">
              <span>
                {loupeActive
                  ? 'Hover over the garment to inspect halftone dots at 4.5×'
                  : 'Drag artwork to reposition · Drag corners to resize · Drag top handle to rotate'}
              </span>
              <span className="font-mono-tabular">
                {isFullTorsoPlacement
                  ? `${PLACEMENT_META[placement].label} · ${formatDims(effectiveWidthInches, effectiveHeightInches, unit, 1, 1)} @ 300 DPI`
                  : `${formatPlacementShortSpec(placement, unit)} · ${Math.round(customScale * 100)}% scale`}
              </span>
            </div>
            <MatrixLoadingOverlay
              active={Boolean(isRendering || loadingTemplates)}
              label={
                loadingTemplates
                  ? `Loading ${apparel.label.toLowerCase()}...`
                  : 'Updating design...'
              }
            />
          </div>

          {/* Right: Artwork Manipulation Sidebar */}
          <aside
            className={`${
              showMobileControls ? 'flex' : 'hidden lg:flex'
            } w-full sm:w-[272px] lg:w-[320px] shrink-0 border-t sm:border-t-0 sm:border-l border-[var(--border-subtle)] bg-[var(--bg-panel)] flex-col max-h-[42dvh] sm:max-h-none overflow-y-auto`}
          >
            <div className="p-4 space-y-5">
              {/* 1. Resize & Scale */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {isFullTorsoPlacement ? 'Print Size (300 DPI)' : 'Artwork Scale'}
                  </h3>
                  <span className="text-xs font-mono-tabular font-medium text-[var(--text-primary)]">
                    {isFullTorsoPlacement
                      ? formatLength(effectiveWidthInches, unit, 1, 1)
                      : `${Math.round(customScale * 100)}%`}
                  </span>
                </div>

                {isFullTorsoPlacement ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrease print width"
                        data-tooltip={`Reduce print width by ${formatCompactLength(0.5, unit)}`}
                        onClick={() =>
                          onChangeWidthInches(Math.max(2, Math.round((widthInches - 0.5) * 10) / 10))
                        }
                        className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        aria-label="Print width"
                        min={2}
                        max={sliderMaxWidthInches}
                        step={0.1}
                        value={effectiveWidthInches}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          draftWidthRef.current = v;
                          setDraftWidthInches(v);
                        }}
                        onPointerUp={commitDraftWidth}
                        onKeyUp={commitDraftWidth}
                        onBlur={commitDraftWidth}
                        className="flex-1 studio-slider"
                      />
                      <button
                        type="button"
                        aria-label="Increase print width"
                        data-tooltip={`Increase print width by ${formatCompactLength(0.5, unit)}`}
                        onClick={() =>
                          onChangeWidthInches(Math.round((widthInches + 0.5) * 10) / 10)
                        }
                        className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      <span>{formatLength(2, unit, 0, 0)}</span>
                      <span className="text-[var(--text-secondary)]">
                        {formatDims(effectiveWidthInches, effectiveHeightInches, unit, 1, 1)}
                      </span>
                      <span>{formatLength(sliderMaxWidthInches, unit, 0, 0)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrease scale"
                        data-tooltip="Shrink artwork scale by 5%"
                        onClick={() =>
                          onChangeCustomScale(Math.max(0.25, Math.round((customScale - 0.05) * 100) / 100))
                        }
                        className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        aria-label="Artwork scale"
                        min={25}
                        max={Math.round(maxCustomScale * 100)}
                        step={1}
                        value={Math.round(customScale * 100)}
                        onChange={(e) => onChangeCustomScale(Number(e.target.value) / 100)}
                        className="flex-1 studio-slider"
                      />
                      <button
                        type="button"
                        aria-label="Increase scale"
                        data-tooltip="Enlarge artwork scale by 5%"
                        onClick={() =>
                          onChangeCustomScale(Math.min(maxCustomScale, Math.round((customScale + 0.05) * 100) / 100))
                        }
                        className="w-7 h-7 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      <span>25%</span>
                      <button
                        type="button"
                        data-tooltip="Reset artwork scale back to 100%"
                        onClick={() => onChangeCustomScale(1)}
                        className="text-[#3B82F6] hover:underline cursor-pointer"
                      >
                        Reset 100%
                      </button>
                      <span>{Math.round(maxCustomScale * 100)}%</span>
                    </div>
                  </div>
                )}

                {apparel.supportsSizing && (
                  <div className="pt-1 flex items-center gap-2">
                    <div className="flex items-center gap-0.5 p-0.5 bg-[var(--bg-app)] rounded border border-[var(--border-subtle)] flex-1">
                      {(['standard', 'oversized'] as GarmentFit[]).map((fit) => (
                        <button
                          key={fit}
                          type="button"
                          data-tooltip={
                            fit === 'standard'
                              ? 'Use standard regular-fit garment proportions'
                              : 'Use wider boxy oversized-fit proportions'
                          }
                          onClick={() => onChangeGarmentFit(fit)}
                          className={`flex-1 py-1 rounded text-[11px] transition-colors cursor-pointer ${
                            garmentFit === fit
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
                      className="bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] rounded px-2 py-1.5 text-[11px] font-mono-tabular text-[var(--text-primary)] outline-none cursor-pointer"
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
              </section>

              <hr className="border-[var(--border-subtle)]" />

              {/* 2. Position & Alignment */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Position & Alignment
                  </h3>
                  <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    X {Math.round(displayOffsetX * 100)}% · Y {Math.round(displayOffsetY * 100)}%
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] w-4">X</span>
                    <input
                      type="range"
                      aria-label="Horizontal position"
                      min={sliderMinOffsetX}
                      max={sliderMaxOffsetX}
                      disabled={sliderMaxOffsetX <= sliderMinOffsetX}
                      step={1}
                      value={Math.round(displayOffsetX * 100)}
                      onChange={(e) =>
                        onChangeOffset({ x: Number(e.target.value) / 100, y: displayOffsetY })
                      }
                      className="flex-1 studio-slider"
                    />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] w-4">Y</span>
                    <input
                      type="range"
                      aria-label="Vertical position"
                      min={sliderMinOffsetY}
                      max={sliderMaxOffsetY}
                      disabled={sliderMaxOffsetY <= sliderMinOffsetY}
                      step={1}
                      value={Math.round(displayOffsetY * 100)}
                      onChange={(e) =>
                        onChangeOffset({ x: displayOffsetX, y: Number(e.target.value) / 100 })
                      }
                      className="flex-1 studio-slider"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    data-tooltip="Align artwork to horizontal center"
                    onClick={() => onChangeOffset({ x: 0, y: offset.y })}
                    className="py-1.5 px-2 rounded-md bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <AlignCenterHorizontal className="w-3.5 h-3.5" />
                    <span>Center X</span>
                  </button>
                  <button
                    type="button"
                    data-tooltip="Align artwork to vertical center"
                    onClick={() => onChangeOffset({ x: offset.x, y: 0 })}
                    className="py-1.5 px-2 rounded-md bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <AlignCenterVertical className="w-3.5 h-3.5" />
                    <span>Center Y</span>
                  </button>
                  <button
                    type="button"
                    data-tooltip="Center artwork on both X and Y axes"
                    onClick={() => onChangeOffset({ x: 0, y: 0 })}
                    className="py-1.5 px-2 rounded-md bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Both</span>
                  </button>
                </div>
              </section>

              <hr className="border-[var(--border-subtle)]" />

              {/* 3. Rotate & Flip */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Rotate & Flip
                  </h3>
                  <span className="text-xs font-mono-tabular font-medium text-[var(--text-primary)]">
                    {extraRotationDeg}°
                  </span>
                </div>

                <input
                  type="range"
                  aria-label="Rotation angle"
                  min={-180}
                  max={180}
                  step={1}
                  value={extraRotationDeg}
                  onChange={(e) => onChangeExtraRotationDeg(Number(e.target.value))}
                  className="w-full studio-slider"
                />

                <div className="grid grid-cols-3 gap-1.5">
                  {([-90, 0, 90] as const).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      data-tooltip={
                        deg === 0
                          ? 'Reset artwork rotation to 0°'
                          : `Rotate artwork to ${deg > 0 ? `+${deg}` : deg}°`
                      }
                      onClick={() => onChangeExtraRotationDeg(deg)}
                      className={`py-1 rounded-md border text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                        extraRotationDeg === deg
                          ? 'bg-[var(--bg-active)] border-[#3B82F6] text-[var(--text-primary)] font-medium'
                          : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {deg > 0 ? `+${deg}°` : `${deg}°`}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-tooltip="Mirror artwork horizontally left to right"
                    onClick={onToggleFlipX}
                    className={`py-1.5 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      flipTransferX
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>Flip H</span>
                  </button>
                  <button
                    type="button"
                    data-tooltip="Flip artwork vertically upside down"
                    onClick={onToggleFlipY}
                    className={`py-1.5 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      flipTransferY
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'bg-[var(--bg-item)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    <span>Flip V</span>
                  </button>
                </div>
              </section>

              <hr className="border-[var(--border-subtle)]" />

              {/* 4. Placement & Fabric */}
              <section className="space-y-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Placement & Fabric
                </h3>

                <div className="flex flex-wrap gap-1.5">
                  {apparel.placements.map((pId) => {
                    const active = placement === pId;
                    return (
                      <button
                        key={pId}
                        type="button"
                        data-tooltip={`Move print zone to ${PLACEMENT_META[pId].label.toLowerCase()}`}
                        onClick={() => onSelectPlacement(pId)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#2563EB] border-[#2563EB] text-white font-medium'
                            : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {PLACEMENT_META[pId].label}
                      </button>
                    );
                  })}
                </div>

                {hasZoomCrop && (
                  <button
                    type="button"
                    data-tooltip={
                      sleeveCloseup
                        ? 'Exit sleeve zoom and view full garment'
                        : 'Zoom 2.3× onto the sleeve print zone'
                    }
                    onClick={onToggleSleeveCloseup}
                    className={`w-full py-1.5 px-2.5 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      sleeveCloseup
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'bg-[var(--bg-item)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Focus className="w-3.5 h-3.5" />
                    <span>Sleeve Close-Up (2.3×)</span>
                  </button>
                )}

                {/* 10 Calibrated Cotton Swatches */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">Fabric Color</span>
                    <span className="font-mono-tabular text-[var(--text-secondary)]">
                      {activeSwatch.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {swatches.map((swatch) => {
                      const selected = swatch.id === activeSwatch.id;
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          data-tooltip={`Set fabric color to ${swatch.label} (${swatch.hex})`}
                          aria-label={`${swatch.label} fabric color`}
                          onClick={() =>
                            isWhite
                              ? onChangeLightSwatchId(swatch.id)
                              : onChangeDarkSwatchId(swatch.id)
                          }
                          className={`h-7 rounded-md transition-transform cursor-pointer ${
                            selected
                              ? 'ring-2 ring-[#3B82F6] ring-offset-2 ring-offset-[var(--bg-panel)] scale-[1.03]'
                              : 'border border-neutral-500/45 hover:scale-[1.03]'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Transfer Opacity & Fold Lighting */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-muted)]">Transfer Opacity</span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {transferOpacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Transfer opacity"
                    min={50}
                    max={100}
                    step={1}
                    value={transferOpacity}
                    onChange={(e) => onChangeTransferOpacity(Number(e.target.value))}
                    className="w-full studio-slider"
                  />

                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={fabricBlend}
                      onChange={(e) => onChangeFabricBlend(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#2563EB] rounded cursor-pointer"
                    />
                    <span>Fabric Fold Lighting</span>
                  </label>
                </div>
              </section>

              {/* Reset Transforms */}
              <div className="pt-1">
                <button
                  type="button"
                  disabled={!hasCustomTransform}
                  data-tooltip="Reset artwork position, scale, rotation, and flip to defaults"
                  onClick={onResetTransform}
                  className="w-full py-2 px-3 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Position, Scale & Rotation</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
