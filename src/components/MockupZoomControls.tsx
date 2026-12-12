import React from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';

export const MOCKUP_MIN_ZOOM = 0.5;
export const MOCKUP_MAX_ZOOM = 4;
export const MOCKUP_ZOOM_STEP = 0.25;

export function clampMockupZoom(z: number): number {
  const clamped = Math.max(MOCKUP_MIN_ZOOM, Math.min(MOCKUP_MAX_ZOOM, z));
  return Math.round(clamped * 100) / 100;
}

interface MockupZoomControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  ariaScope: string;
  className?: string;
}

export const MockupZoomControls: React.FC<MockupZoomControlsProps> = ({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  ariaScope,
  className = '',
}) => {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`bg-[var(--bg-panel)]/90 backdrop-blur-xs border border-[var(--border-strong)] rounded-md shadow-sm inline-flex items-center p-0.5 gap-0.5 ${className}`}
    >
      <button
        type="button"
        onClick={onZoomOut}
        disabled={zoom <= MOCKUP_MIN_ZOOM}
        aria-label={`Zoom out ${ariaScope}`}
        data-tooltip="Zoom out mockup preview (Ctrl + scroll down)"
        className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onResetZoom}
        disabled={zoom === 1}
        aria-label={`Reset ${ariaScope} zoom to 100%`}
        data-tooltip="Reset zoom to 100% Fit"
        className="font-mono-tabular text-[11px] min-w-[40px] sm:min-w-[44px] px-1 sm:px-1.5 py-1 rounded text-center text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] disabled:opacity-75 disabled:cursor-default transition-colors cursor-pointer"
      >
        {Math.round(zoom * 100)}%
      </button>

      <button
        type="button"
        onClick={onZoomIn}
        disabled={zoom >= MOCKUP_MAX_ZOOM}
        aria-label={`Zoom in ${ariaScope}`}
        data-tooltip="Zoom in mockup preview (Ctrl + scroll up)"
        className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
