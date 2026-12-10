import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const HOVER_DELAY_MS = 2000;
const VIEWPORT_MARGIN = 10;
const TOOLTIP_OFFSET = 9;

interface TooltipState {
  text: string;
  anchorRect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  };
}

function getButtonDescription(btn: HTMLButtonElement): string | null {
  const custom = btn.getAttribute('data-tooltip')?.trim();
  if (custom) return custom;

  const aria = btn.getAttribute('aria-label')?.trim();
  if (aria) return aria;

  const text = btn.textContent?.replace(/\s+/g, ' ').trim();
  return text || null;
}

export const ButtonHoverTooltip: React.FC = () => {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    placement: 'top' | 'bottom';
    arrowOffsetX: number;
  } | null>(null);

  const activeButtonRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const tooltipElRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const clearPending = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const dismiss = () => {
      clearPending();
      activeButtonRef.current = null;
      setTooltip(null);
      setCoords(null);
    };

    const handlePointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button') as HTMLButtonElement | null;

      if (!btn) {
        if (activeButtonRef.current) dismiss();
        return;
      }

      // Already tracking this exact button (e.g. moving across icon & label inside it)
      if (btn === activeButtonRef.current) return;

      clearPending();
      setTooltip(null);
      setCoords(null);
      activeButtonRef.current = btn;

      const text = getButtonDescription(btn);
      if (!text) return;

      timerRef.current = window.setTimeout(() => {
        if (activeButtonRef.current !== btn || !btn.isConnected) return;
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        // Re-read description right when displaying in case button toggle state changed
        const latestText = getButtonDescription(btn);
        if (!latestText) return;

        setTooltip({
          text: latestText,
          anchorRect: {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        });
      }, HOVER_DELAY_MS);
    };

    const handlePointerOut = (e: PointerEvent) => {
      if (!activeButtonRef.current) return;
      const related = e.relatedTarget as HTMLElement | null;
      const nextBtn = related?.closest('button') as HTMLButtonElement | null;
      if (nextBtn === activeButtonRef.current) return;
      dismiss();
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button') as HTMLButtonElement | null;
      if (!btn || btn === activeButtonRef.current) return;
      clearPending();
      setTooltip(null);
      setCoords(null);
      activeButtonRef.current = btn;
      const text = getButtonDescription(btn);
      if (!text) return;
      timerRef.current = window.setTimeout(() => {
        if (activeButtonRef.current !== btn || !btn.isConnected) return;
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        const latestText = getButtonDescription(btn);
        if (!latestText) return;
        setTooltip({
          text: latestText,
          anchorRect: {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        });
      }, HOVER_DELAY_MS);
    };

    const handleFocusOut = (e: FocusEvent) => {
      if (!activeButtonRef.current) return;
      const related = e.relatedTarget as HTMLElement | null;
      const nextBtn = related?.closest('button') as HTMLButtonElement | null;
      if (nextBtn === activeButtonRef.current) return;
      dismiss();
    };

    document.addEventListener('pointerover', handlePointerOver, true);
    document.addEventListener('pointerout', handlePointerOut, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismiss, true);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('blur', dismiss);
    window.addEventListener('resize', dismiss);

    return () => {
      clearPending();
      document.removeEventListener('pointerover', handlePointerOver, true);
      document.removeEventListener('pointerout', handlePointerOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismiss, true);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('resize', dismiss);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tooltip || !tooltipElRef.current) return;

    const tipRect = tooltipElRef.current.getBoundingClientRect();
    const { anchorRect } = tooltip;
    const anchorCenterX = anchorRect.left + anchorRect.width / 2;

    const spaceAbove = anchorRect.top;
    const placement: 'top' | 'bottom' =
      spaceAbove >= tipRect.height + TOOLTIP_OFFSET + VIEWPORT_MARGIN ? 'top' : 'bottom';

    const top =
      placement === 'top'
        ? anchorRect.top - tipRect.height - TOOLTIP_OFFSET
        : anchorRect.bottom + TOOLTIP_OFFSET;

    const rawLeft = anchorCenterX - tipRect.width / 2;
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(window.innerWidth - tipRect.width - VIEWPORT_MARGIN, rawLeft)
    );

    const arrowOffsetX = Math.max(
      12,
      Math.min(tipRect.width - 12, anchorCenterX - clampedLeft)
    );

    setCoords({
      left: clampedLeft,
      top: Math.max(
        VIEWPORT_MARGIN,
        Math.min(window.innerHeight - tipRect.height - VIEWPORT_MARGIN, top)
      ),
      placement,
      arrowOffsetX,
    });
  }, [tooltip]);

  if (!tooltip) return null;

  return (
    <div
      ref={tooltipElRef}
      role="tooltip"
      className="fixed z-[120] pointer-events-none max-w-[240px] px-2.5 py-1.5 rounded-md bg-[var(--bg-toast)] border border-[var(--border-strong)] text-[11px] leading-snug font-medium text-[var(--text-primary)] shadow-xl transition-opacity duration-150"
      style={{
        left: coords ? coords.left : -9999,
        top: coords ? coords.top : -9999,
        opacity: coords ? 1 : 0,
      }}
    >
      <span>{tooltip.text}</span>
      {coords && (
        <span
          aria-hidden="true"
          className={`absolute w-2 h-2 bg-[var(--bg-toast)] border-[var(--border-strong)] rotate-45 ${
            coords.placement === 'top'
              ? '-bottom-[5px] border-r border-b'
              : '-top-[5px] border-l border-t'
          }`}
          style={{ left: coords.arrowOffsetX - 4 }}
        />
      )}
    </div>
  );
};
