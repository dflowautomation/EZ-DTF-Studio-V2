import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Ruler,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import type { AuthUser } from '../auth/authClient';
import { testByokApiKey } from '../dtf/byokAiClient';
import {
  BYOK_MODEL_PRESETS,
  DEFAULT_BYOK_MODELS,
  detectKeyProviderMismatch,
  getActiveByokKey,
  getActiveByokModel,
  isByokConfigured,
  validateModelId,
  type ByokAiConfig,
  type ByokProvider,
} from '../dtf/byokSettings';
import type { AppTheme, MeasurementUnit } from '../dtf/types';

interface SettingsMenuProps {
  user: AuthUser;
  onSignOut: () => void;
  onOpenAdminPanel?: () => void;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  unit: MeasurementUnit;
  onChangeUnit: (unit: MeasurementUnit) => void;
  onNotify: (msg: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  focusAiKeySignal?: number;
  byokConfig: ByokAiConfig;
  onChangeByokConfig: (next: ByokAiConfig) => void;
  onClearByokKeys: () => void;
}

export const SettingsMenu: React.FC<SettingsMenuProps> = ({
  user,
  onSignOut,
  onOpenAdminPanel,
  theme,
  onChangeTheme,
  unit,
  onChangeUnit,
  onNotify,
  open: controlledOpen,
  onOpenChange,
  focusAiKeySignal = 0,
  byokConfig,
  onChangeByokConfig,
  onClearByokKeys,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (controlledOpen === undefined) setInternalOpen(resolved);
    onOpenChange?.(resolved);
  };

  const [profileExpanded, setProfileExpanded] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [customModelMode, setCustomModelMode] = useState<boolean>(false);
  const [customModelDraft, setCustomModelDraft] = useState<string>('');
  const [testingKey, setTestingKey] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const aiSectionRef = useRef<HTMLDivElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const testAbortRef = useRef<AbortController | null>(null);
  const apiKeyInputId = useId();
  const modelSelectId = useId();

  const activeKey = byokConfig.keys[byokConfig.provider] || '';
  const activeModel = getActiveByokModel(byokConfig);
  const presets = BYOK_MODEL_PRESETS[byokConfig.provider];
  const configured = isByokConfigured(byokConfig);
  const mismatchWarning = detectKeyProviderMismatch(byokConfig.provider, activeKey);

  useEffect(() => {
    const isPreset = presets.some((p) => p.id === activeModel);
    setCustomModelMode(!isPreset);
    setCustomModelDraft(activeModel);
    setTestResult(null);
  }, [byokConfig.provider, activeModel, presets]);

  useEffect(() => {
    if (!open) {
      setShowKey(false);
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      setTestingKey(false);
      return;
    }

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || focusAiKeySignal <= 0) return;
    const t = window.setTimeout(() => {
      aiSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      apiKeyInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [open, focusAiKeySignal]);

  const handleTestKey = async () => {
    testAbortRef.current?.abort();
    const ctrl = new AbortController();
    testAbortRef.current = ctrl;
    setTestingKey(true);
    setTestResult(null);
    try {
      const res = await testByokApiKey(byokConfig, ctrl.signal);
      if (!ctrl.signal.aborted) setTestResult(res);
    } finally {
      if (testAbortRef.current === ctrl) {
        testAbortRef.current = null;
        setTestingKey(false);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Settings"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tooltip="Open BYOK AI key, profile, theme, and measurement settings"
        onClick={() => setOpen((v) => !v)}
        className={`relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors inline-flex items-center justify-center cursor-pointer ${
          open
            ? 'bg-[#2563EB] border-[#2563EB] text-white'
            : 'bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Settings className="w-4 h-4" />
        {configured && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[var(--bg-panel)]"
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Studio settings"
          className="absolute right-0 mt-2 w-[min(360px,calc(100vw-24px))] max-h-[calc(100dvh-76px)] overflow-y-auto rounded-xl bg-[var(--bg-panel)] border border-[var(--border-strong)] shadow-2xl z-50"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)] tracking-wide">
              Settings
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <img
                src="/logo.png"
                alt=""
                aria-hidden="true"
                className="h-5 w-auto block rounded-[3px] object-contain"
              />
              <span className="font-display text-xs font-bold tracking-tight whitespace-nowrap leading-none">
                <span className="text-[var(--brand-red)]">E</span>
                <span className="text-[var(--brand-blue)]">Z</span>
                <span className="text-[var(--text-primary)]"> DTF Studio</span>
              </span>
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
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full border border-[var(--border-strong)] object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[var(--bg-active)] border border-[var(--border-strong)] flex items-center justify-center shrink-0 text-[var(--text-secondary)]">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {user.displayName || user.email}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide shrink-0 ${
                          user.role === 'admin'
                            ? 'bg-[#2563EB]/20 text-[#60A5FA]'
                            : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {user.role === 'admin' ? 'Admin' : 'Active'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {user.email}
                    </div>
                  </div>
                </div>

                {profileExpanded && (
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Access Level</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {user.role === 'admin' ? 'Administrator' : 'Active Subscriber'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Subscription</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {user.subscriptionExpiresAt
                          ? `Ends ${new Date(user.subscriptionExpiresAt).toLocaleDateString()}`
                          : 'Active (No expiry)'}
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

                <div className={`grid gap-2 mt-3 ${user.role === 'admin' && onOpenAdminPanel ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {user.role === 'admin' && onOpenAdminPanel && (
                    <button
                      type="button"
                      data-tooltip="Add, activate, or manage studio subscribers"
                      onClick={() => {
                        setOpen(false);
                        onOpenAdminPanel();
                      }}
                      className="py-1.5 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      <span>Subscribers</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-tooltip="Sign out of your EZ DTF Studio session"
                    onClick={() => {
                      setOpen(false);
                      onSignOut();
                    }}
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

            {/* 4. AI Image Editor (Bring Your Own Key) */}
            <div ref={aiSectionRef} className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>AI Image Editor (BYOK)</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    configured
                      ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                  }`}
                >
                  {configured ? 'Configured' : 'Not Set'}
                </span>
              </div>

              {/* Provider Switch */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-lg border border-[var(--border-subtle)]">
                {(
                  [
                    { id: 'gemini', label: 'Google Gemini' },
                    { id: 'openrouter', label: 'OpenRouter' },
                  ] as Array<{ id: ByokProvider; label: string }>
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setTestResult(null);
                      onChangeByokConfig({ ...byokConfig, provider: p.id });
                    }}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      byokConfig.provider === p.id
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* API Key Input */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor={apiKeyInputId} className="text-[var(--text-secondary)]">
                    {byokConfig.provider === 'gemini' ? 'Gemini API Key' : 'OpenRouter API Key'}
                  </label>
                  <a
                    href={
                      byokConfig.provider === 'gemini'
                        ? 'https://aistudio.google.com/apikey'
                        : 'https://openrouter.ai/keys'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#3B82F6] hover:underline"
                  >
                    <span>Get key</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
                <div className="relative flex items-center">
                  <input
                    ref={apiKeyInputRef}
                    id={apiKeyInputId}
                    type={showKey ? 'text' : 'password'}
                    value={activeKey}
                    onChange={(e) => {
                      setTestResult(null);
                      onChangeByokConfig({
                        ...byokConfig,
                        keys: {
                          ...byokConfig.keys,
                          [byokConfig.provider]: e.target.value,
                        },
                      });
                    }}
                    placeholder={byokConfig.provider === 'gemini' ? 'AIza...' : 'sk-or-v1-...'}
                    autoComplete="off"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    className="w-full pr-9 pl-2.5 py-1.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs font-mono-tabular text-[var(--text-primary)] outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {mismatchWarning && (
                  <p className="text-[10.5px] text-amber-500 leading-snug">{mismatchWarning}</p>
                )}
              </div>

              {/* Model Selector */}
              <div className="space-y-1.5">
                <label
                  htmlFor={modelSelectId}
                  className="block text-[11px] text-[var(--text-secondary)]"
                >
                  Image Edit Model
                </label>
                <select
                  id={modelSelectId}
                  value={customModelMode ? '__custom__' : activeModel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTestResult(null);
                    if (val === '__custom__') {
                      setCustomModelMode(true);
                      setCustomModelDraft(activeModel);
                    } else {
                      setCustomModelMode(false);
                      onChangeByokConfig({
                        ...byokConfig,
                        models: { ...byokConfig.models, [byokConfig.provider]: val },
                      });
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] outline-none cursor-pointer"
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  <option value="__custom__">Custom model ID...</option>
                </select>

                {customModelMode && (
                  <input
                    type="text"
                    value={customModelDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomModelDraft(val);
                      if (validateModelId(val)) {
                        onChangeByokConfig({
                          ...byokConfig,
                          models: { ...byokConfig.models, [byokConfig.provider]: val.trim() },
                        });
                      }
                    }}
                    onBlur={() => {
                      if (!validateModelId(customModelDraft)) {
                        const fallback = DEFAULT_BYOK_MODELS[byokConfig.provider];
                        setCustomModelDraft(fallback);
                        onChangeByokConfig({
                          ...byokConfig,
                          models: { ...byokConfig.models, [byokConfig.provider]: fallback },
                        });
                      }
                    }}
                    placeholder={DEFAULT_BYOK_MODELS[byokConfig.provider]}
                    spellCheck={false}
                    className="w-full px-2.5 py-1.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] focus:border-[#3B82F6] text-xs font-mono-tabular text-[var(--text-primary)] outline-none"
                  />
                )}
              </div>

              {/* Storage Preference */}
              <div className="space-y-1">
                <div className="text-[11px] text-[var(--text-muted)]">Key Storage</div>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-app)] rounded-lg border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    data-tooltip="Clear key automatically when you close this browser tab"
                    onClick={() => onChangeByokConfig({ ...byokConfig, storageMode: 'session' })}
                    className={`py-1 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      byokConfig.storageMode === 'session'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    This tab only
                  </button>
                  <button
                    type="button"
                    data-tooltip="Remember key in local browser storage across reloads"
                    onClick={() => onChangeByokConfig({ ...byokConfig, storageMode: 'local' })}
                    className={`py-1 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      byokConfig.storageMode === 'local'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Remember in browser
                  </button>
                </div>
              </div>

              {/* Test & Clear Buttons */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={testingKey || !getActiveByokKey(byokConfig)}
                  onClick={handleTestKey}
                  className="py-1.5 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {testingKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>{testingKey ? 'Testing...' : 'Test Key'}</span>
                </button>
                <button
                  type="button"
                  disabled={!byokConfig.keys.gemini && !byokConfig.keys.openrouter}
                  onClick={() => {
                    setTestResult(null);
                    onClearByokKeys();
                  }}
                  className="py-1.5 px-2.5 rounded-md bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] disabled:opacity-45 border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-red-400 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Key</span>
                </button>
              </div>

              {testResult && (
                <div
                  className={`p-2 rounded-md border text-[11px] flex items-start gap-1.5 leading-snug ${
                    testResult.ok
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-500'
                      : 'bg-red-500/10 border-red-500/35 text-red-400'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="p-2 rounded-lg bg-[var(--bg-item)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-muted)] flex items-start gap-1.5 leading-snug">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Requests go directly from your browser to your selected provider. 4K Upscale &amp; Vectorize SVG run locally and never need an API key.
                </span>
              </div>
            </div>

            {/* 5. Legal Links */}
            <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>Legal</span>
              <div className="inline-flex items-center gap-2.5">
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#3B82F6] hover:underline inline-flex items-center gap-1"
                >
                  <span>Privacy Policy</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
                <span aria-hidden="true" className="text-[var(--border-strong)]">
                  &middot;
                </span>
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#3B82F6] hover:underline inline-flex items-center gap-1"
                >
                  <span>Terms of Service</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
