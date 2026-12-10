import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  LogIn,
  LogOut,
  Moon,
  Ruler,
  Settings,
  Sun,
  User,
} from 'lucide-react';
import type { AppTheme, MeasurementUnit } from '../dtf/types';

interface SettingsMenuProps {
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  unit: MeasurementUnit;
  onChangeUnit: (unit: MeasurementUnit) => void;
  onNotify: (msg: string) => void;
}

export const SettingsMenu: React.FC<SettingsMenuProps> = ({
  theme,
  onChangeTheme,
  unit,
  onChangeUnit,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [profileExpanded, setProfileExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Settings"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tooltip="Open profile, theme, and measurement unit settings"
        onClick={() => setOpen((v) => !v)}
        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors inline-flex items-center justify-center cursor-pointer ${
          open
            ? 'bg-[#2563EB] border-[#2563EB] text-white'
            : 'bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Settings className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Studio settings"
          className="absolute right-0 mt-2 w-[min(312px,calc(100vw-24px))] max-h-[calc(100dvh-76px)] overflow-y-auto rounded-xl bg-[var(--bg-panel)] border border-[var(--border-strong)] shadow-2xl z-50"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-primary)] tracking-wide">
              Settings
            </span>
            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
              EZ DTF Studio
            </span>
          </div>

          <div className="p-4 space-y-4">
            {/* 1. User Profile + Visible Sign In / Sign Out */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  User Profile
                </span>
                <button
                  type="button"
                  onClick={() => setProfileExpanded((v) => !v)}
                  data-tooltip={
                    profileExpanded
                      ? 'Collapse account and session details'
                      : 'Show current profile and session details'
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[#3B82F6] hover:underline cursor-pointer"
                >
                  <span>{profileExpanded ? 'Hide Details' : 'View Profile'}</span>
                  {profileExpanded ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              </div>

              <div className="p-3 rounded-lg bg-[var(--bg-item)] border border-[var(--border-subtle)]">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[var(--bg-active)] border border-[var(--border-strong)] flex items-center justify-center shrink-0 text-[var(--text-secondary)]">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      Guest Designer
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      Local session · Not signed in
                    </div>
                  </div>
                </div>

                {profileExpanded && (
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Account</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        Guest Profile
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Default Output</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        300 DPI · {unit === 'in' ? 'Inches' : 'Centimeters'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Theme</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)] capitalize">
                        {theme} Mode
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 mt-3">
                  <button
                    type="button"
                    data-tooltip="Sign in to your EZ DTF Studio account"
                    onClick={() =>
                      onNotify('Sign in is ready for account setup in a later update')
                    }
                    className="py-1.5 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Sign In</span>
                  </button>
                  <button
                    type="button"
                    data-tooltip="Sign out of the current studio account"
                    onClick={() =>
                      onNotify('Sign out is ready for account setup in a later update')
                    }
                    className="py-1.5 px-2.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 2. Appearance Toggle: Light / Dark Mode */}
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Appearance
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] capitalize">
                  {theme}
                </span>
              </div>
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-lg border border-[var(--border-subtle)]"
                role="group"
                aria-label="Color theme mode"
              >
                <button
                  type="button"
                  data-tooltip="Switch the workspace to bright light mode"
                  onClick={() => onChangeTheme('light')}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    theme === 'light'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Light Mode</span>
                </button>
                <button
                  type="button"
                  data-tooltip="Switch the workspace to low-glare dark mode"
                  onClick={() => onChangeTheme('dark')}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark Mode</span>
                </button>
              </div>
            </div>

            {/* 3. Measurement Units: Inch / Centimeter */}
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5" />
                  <span>Measurement Unit</span>
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                  {unit === 'in' ? 'Inches (in)' : 'Centimeters (cm)'}
                </span>
              </div>
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-lg border border-[var(--border-subtle)]"
                role="group"
                aria-label="Measurement unit"
              >
                <button
                  type="button"
                  data-tooltip="Display all print and garment dimensions in inches"
                  onClick={() => onChangeUnit('in')}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    unit === 'in'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Inches (in)
                </button>
                <button
                  type="button"
                  data-tooltip="Display all print and garment dimensions in centimeters"
                  onClick={() => onChangeUnit('cm')}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    unit === 'cm'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Centimeters (cm)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
