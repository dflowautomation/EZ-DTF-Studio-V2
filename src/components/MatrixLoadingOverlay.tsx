import React from 'react';

interface MatrixLoadingOverlayProps {
  active: boolean;
  label?: string;
  className?: string;
}

export const MatrixLoadingOverlay: React.FC<MatrixLoadingOverlayProps> = ({
  active,
  label = 'Updating design...',
  className = '',
}) => {
  if (!active) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`absolute inset-0 z-30 pointer-events-none select-none overflow-hidden bg-[#06090F]/55 backdrop-blur-[2px] flex items-center justify-center ${className}`}
    >
      <div className="px-4 py-3 rounded-xl bg-[#0B1018]/90 border border-white/15 shadow-lg flex flex-col items-center justify-center gap-2">
        <img
          src="/logo.png"
          alt=""
          aria-hidden="true"
          className="h-9 w-9 object-contain rounded-md animate-pulse"
        />
        {label && (
          <span className="text-[11px] font-medium tracking-wide text-slate-200 whitespace-nowrap">
            {label}
          </span>
        )}
      </div>
    </div>
  );
};
