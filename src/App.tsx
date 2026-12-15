/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileArchive, Loader2, Maximize, Minimize, PanelLeft, Redo2, Shield, SlidersHorizontal, SplitSquareHorizontal, Undo2 } from 'lucide-react';
import {
  AuthApiError,
  fetchAuthConfig,
  fetchCurrentUser,
  logoutSession,
  type AuthConfigResponse,
  type AuthUser,
} from './auth/authClient';
import { ButtonHoverTooltip } from './components/ButtonHoverTooltip';
import { CanvasStage } from './components/CanvasStage';
import { LeftSidebar } from './components/LeftSidebar';
import { LegalPage, resolveLegalRoute, type LegalPageType } from './components/LegalPage';
import { LoginScreen } from './components/LoginScreen';
import { MockupPreviewStage } from './components/MockupPreviewStage';
import { PrepToolPopover } from './components/PrepToolPopover';
import type { DesignSpecSummary } from './components/PrintSpecsView';
import { RightInspector } from './components/RightInspector';
import { ResumeSessionModal } from './components/ResumeSessionModal';
import { SettingsMenu } from './components/SettingsMenu';
import {
  BYOK_KEYS_STORAGE_KEY,
  BYOK_PREFS_STORAGE_KEY,
  clearByokKeys,
  isByokConfigured,
  loadByokConfig,
  saveByokConfig,
  type ByokAiConfig,
} from './dtf/byokSettings';
import {
  classifyUploadedArtwork,
  evictSourceCacheUrl,
  loadCroppedSource,
  renderDtfTransfer,
} from './dtf/dtfEngine';
import {
  canvasToPngBlobUrl,
  cloneCanvas,
  flattenImageToColor,
  loadExactCanvas,
} from './dtf/prepEngine';
import {
  createInitialPrepInteractiveState,
  type PrepInteractiveState,
} from './dtf/prepStateTypes';
import { APPAREL_CATALOG, type ApparelType } from './dtf/apparelCatalog';
import {
  clearStudioSession,
  loadStudioSession,
  rehydratePersistedDesigns,
  saveStudioSession,
  type PersistedStudioSession,
} from './dtf/sessionStorage';
import {
  getPresetForSoftware,
  type RipJobRecord,
  type RipProfile,
} from './dtf/ripTypes';
import {
  getRipHotFolderHandle,
  loadActiveRipProfileId,
  loadRipJobHistory,
  loadRipProfiles,
  saveActiveRipProfileId,
  saveRipProfiles,
} from './dtf/ripStorage';
import {
  getDefaultHalftoneSettings,
  getGarmentSizeSpec,
  type AppTheme,
  type CanvasBgPreset,
  type DesignAsset,
  type DesignKind,
  type DtfRenderResult,
  type EraserStroke,
  type GarmentFit,
  type GarmentSize,
  type GarmentVariation,
  type HalftoneSettings,
  type LayerOverride,
  type ManualHalftoneRule,
  type MeasurementUnit,
  type NoHalftoneColorRule,
  type PrepToolId,
  type SurfacePreviewMode,
  type WorkspaceTab,
} from './dtf/types';

const PrintSpecsView = lazy(() =>
  import('./components/PrintSpecsView').then((m) => ({ default: m.PrintSpecsView }))
);

const RipIntegrationModal = lazy(() =>
  import('./components/RipIntegrationModal').then((m) => ({
    default: m.RipIntegrationModal,
  }))
);

const AdminPanelModal = lazy(() =>
  import('./components/AdminPanelModal').then((m) => ({
    default: m.AdminPanelModal,
  }))
);

const loadExporters = () => import('./dtf/exporters');

interface DesignSnapshot {
  sourceUrl: string;
  kind: DesignKind;
  preserveExactCanvas?: boolean;
  preserveOpaqueBackground?: boolean;
  vectorSvg?: string;
  noHalftoneStrokes?: EraserStroke[];
  noHalftoneColors?: NoHalftoneColorRule[];
  manualHalftoneRules?: ManualHalftoneRule[];
}

interface StudioWorkspaceProps {
  user: AuthUser;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  onSignOut: () => void;
}

export default function App() {
  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      const saved = window.localStorage.getItem('ezdtf_theme');
      return saved === 'light' || saved === 'dark' ? saved : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('ezdtf_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [authStatus, setAuthStatus] = useState<'checking' | 'unauthenticated' | 'authenticated'>(
    'checking'
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfigResponse | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [legalPage, setLegalPage] = useState<LegalPageType | null>(() =>
    resolveLegalRoute(window.location.pathname)
  );
  const lastAuthVerifyRef = useRef<number>(0);

  const navigateToPath = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setLegalPage(resolveLegalRoute(path));
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setLegalPage(resolveLegalRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    document.title =
      legalPage === 'privacy'
        ? 'Privacy Policy — EZ DTF Studio'
        : legalPage === 'terms'
          ? 'Terms of Service — EZ DTF Studio'
          : 'EZ DTF Studio';
  }, [legalPage]);

  useEffect(() => {
    let cancelled = false;

    fetchAuthConfig()
      .then((cfg) => {
        if (!cancelled) setAuthConfig(cfg);
      })
      .catch((err) => {
        if (!cancelled) {
          setConfigError(err instanceof Error ? err.message : 'Unable to reach authentication server.');
        }
      });

    fetchCurrentUser()
      .then((u) => {
        if (cancelled) return;
        lastAuthVerifyRef.current = Date.now();
        setAuthUser(u);
        setAuthStatus('authenticated');
        setAuthNotice(null);
      })
      .catch(() => {
        if (cancelled) return;
        setAuthUser(null);
        setAuthStatus('unauthenticated');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Re-verify active session on tab visibility/focus (throttled > 60s)
  useEffect(() => {
    if (authStatus !== 'authenticated') return;

    const recheckSession = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastAuthVerifyRef.current < 60_000) return;
      lastAuthVerifyRef.current = now;

      fetchCurrentUser()
        .then((fresh) => {
          setAuthUser(fresh);
        })
        .catch((err) => {
          if (err instanceof AuthApiError && (err.status === 401 || err.status === 403)) {
            setAuthUser(null);
            setAuthStatus('unauthenticated');
            setAuthNotice(
              err.code === 'SUBSCRIPTION_EXPIRED'
                ? 'Your subscription has expired. Please contact an administrator to renew.'
                : err.code === 'SUBSCRIPTION_INACTIVE'
                  ? 'Your subscription was deactivated. Contact an administrator to restore access.'
                  : 'Your session ended or was revoked. Please sign in again.'
            );
          }
        });
    };

    window.addEventListener('focus', recheckSession);
    document.addEventListener('visibilitychange', recheckSession);
    return () => {
      window.removeEventListener('focus', recheckSession);
      document.removeEventListener('visibilitychange', recheckSession);
    };
  }, [authStatus]);

  const handleAuthenticated = useCallback((user: AuthUser) => {
    lastAuthVerifyRef.current = Date.now();
    setAuthUser(user);
    setAuthNotice(null);
    setAuthStatus('authenticated');
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await logoutSession();
    } catch {
      // Clear client session state even if network request fails
    }
    setAuthUser(null);
    setAuthNotice(null);
    setAuthStatus('unauthenticated');
  }, []);

  if (legalPage !== null) {
    return (
      <LegalPage
        page={legalPage}
        theme={theme}
        onChangeTheme={setTheme}
        isAuthenticated={authStatus === 'authenticated'}
        onNavigate={navigateToPath}
      />
    );
  }

  if (authStatus === 'checking') {
    return (
      <div className="min-h-[100dvh] w-full bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-3 p-4">
        <div className="inline-flex items-center gap-2.5">
          <img
            src="/logo.png"
            alt=""
            aria-hidden="true"
            className="h-8 w-auto block rounded-[4px] object-contain"
          />
          <span className="font-display text-base font-bold tracking-tight whitespace-nowrap leading-none">
            <span className="text-[var(--brand-red)]">E</span>
            <span className="text-[var(--brand-blue)]">Z</span>
            <span className="text-[var(--text-primary)]"> DTF Studio</span>
          </span>
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[#3B82F6]" />
          <span>Checking subscriber session...</span>
        </div>
      </div>
    );
  }

  if (authStatus !== 'authenticated' || !authUser) {
    return (
      <LoginScreen
        authConfig={authConfig}
        configError={configError}
        initialNotice={authNotice}
        theme={theme}
        onChangeTheme={setTheme}
        onAuthenticated={handleAuthenticated}
        onNavigate={navigateToPath}
      />
    );
  }

  return (
    <StudioWorkspace
      key={authUser.id}
      user={authUser}
      theme={theme}
      onChangeTheme={setTheme}
      onSignOut={handleSignOut}
    />
  );
}

function StudioWorkspace({ user, theme, onChangeTheme, onSignOut }: StudioWorkspaceProps) {
  const [designs, setDesigns] = useState<DesignAsset[]>([]);
  const [activeDesignId, setActiveDesignId] = useState<string>('');
  const [variation, setVariation] = useState<GarmentVariation>('white');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('studio');
  const [surfaceMode, setSurfaceMode] = useState<SurfacePreviewMode>('garment');
  const [apparelId, setApparelId] = useState<ApparelType>('tshirt');
  const [garmentSpecByDesign, setGarmentSpecByDesign] = useState<
    Record<string, { fit: GarmentFit; size: GarmentSize }>
  >({});
  const [unit, setUnit] = useState<MeasurementUnit>(() => {
    try {
      const saved = window.localStorage.getItem('ezdtf_unit');
      return saved === 'cm' || saved === 'in' ? saved : 'in';
    } catch {
      return 'in';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('ezdtf_unit', unit);
    } catch {
      // ignore storage errors
    }
  }, [unit]);

  const [settingsByDesign, setSettingsByDesign] = useState<Record<string, HalftoneSettings>>({});

  const [widthByDesign, setWidthByDesign] = useState<Record<string, number>>({});
  const [liveWidthInches, setLiveWidthInches] = useState<number | null>(null);

  const [aspectByDesign, setAspectByDesign] = useState<Record<string, number>>({});

  const [layerOverridesByKey, setLayerOverridesByKey] = useState<
    Record<string, Record<string, LayerOverride>>
  >({});

  const [soloLayerId, setSoloLayerId] = useState<string | null>(null);
  const [whiteResult, setWhiteResult] = useState<DtfRenderResult | null>(null);
  const [blackResult, setBlackResult] = useState<DtfRenderResult | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [exportingLabel, setExportingLabel] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [mobileDrawer, setMobileDrawer] = useState<'left' | 'right' | null>(null);

  // Printer Growth Left-Panel DTF Prep state
  const [canvasBgPreset, setCanvasBgPreset] = useState<CanvasBgPreset>('white');
  const [canvasBgCustomHex, setCanvasBgCustomHex] = useState<string>('#1E293B');
  const [prepInteractive, setPrepInteractive] = useState<PrepInteractiveState>(
    () => createInitialPrepInteractiveState()
  );
  const [rawSourceCanvas, setRawSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [croppedSourceCanvas, setCroppedSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [exactSourceCanvas, setExactSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [initialSourceCanvas, setInitialSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [beforeAfterCompare, setBeforeAfterCompare] = useState<boolean>(false);
  const [byokConfig, setByokConfig] = useState<ByokAiConfig>(() => loadByokConfig());
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [focusAiKeySignal, setFocusAiKeySignal] = useState<number>(0);
  const [lastPickedColor, setLastPickedColor] = useState<{
    hex: string;
    rgb: [number, number, number];
    seed: { x: number; y: number };
  } | null>(null);
  const [historyByDesign, setHistoryByDesign] = useState<
    Record<string, { past: DesignSnapshot[]; future: DesignSnapshot[] }>
  >({});
  const [pendingSavedSession, setPendingSavedSession] = useState<PersistedStudioSession | null>(null);
  const [sessionDecisionMade, setSessionDecisionMade] = useState<boolean>(false);
  const [ripModalOpen, setRipModalOpen] = useState<boolean>(false);
  const [adminModalOpen, setAdminModalOpen] = useState<boolean>(false);
  const [ripProfiles, setRipProfiles] = useState<RipProfile[]>(() => loadRipProfiles());
  const [activeRipProfileId, setActiveRipProfileId] = useState<string>(() =>
    loadActiveRipProfileId()
  );
  const [ripJobs, setRipJobs] = useState<RipJobRecord[]>(() => loadRipJobHistory());
  const [ripFolderConnected, setRipFolderConnected] = useState<boolean>(false);

  const renderSeqRef = useRef(0);
  const saveSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const ownedBlobUrlsRef = useRef<Set<string>>(new Set());
  const aspectCacheRef = useRef<Map<string, number>>(new Map());
  const layersByKeyRef = useRef<Record<string, DtfRenderResult['layers']>>({});
  const designsRef = useRef(designs);
  designsRef.current = designs;
  const historyRef = useRef(historyByDesign);
  historyRef.current = historyByDesign;

  const scheduleRevokeBlobUrl = useCallback((url: string) => {
    if (!url || !url.startsWith('blob:')) return;
    ownedBlobUrlsRef.current.delete(url);
    evictSourceCacheUrl(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  useEffect(() => {
    const owned = ownedBlobUrlsRef.current;
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      for (const url of owned) {
        evictSourceCacheUrl(url);
        URL.revokeObjectURL(url);
      }
      owned.clear();
    };
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === BYOK_KEYS_STORAGE_KEY || e.key === BYOK_PREFS_STORAGE_KEY) {
        setByokConfig(loadByokConfig());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (settingsOpen || pendingSavedSession || ripModalOpen || adminModalOpen) return;
    if (!mobileDrawer && !prepInteractive.activeTool) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (prepInteractive.activeTool) {
          setPrepInteractive(createInitialPrepInteractiveState());
        } else {
          setMobileDrawer(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, pendingSavedSession, ripModalOpen, adminModalOpen, mobileDrawer, prepInteractive.activeTool]);

  useEffect(() => {
    if (workspaceTab === 'specs') {
      setMobileDrawer(null);
      setPrepInteractive(createInitialPrepInteractiveState());
    }
  }, [workspaceTab]);

  const activeDesign = useMemo<DesignAsset | null>(
    () => designs.find((d) => d.id === activeDesignId) ?? designs[0] ?? null,
    [designs, activeDesignId]
  );

  const activeGarmentSpec = activeDesign
    ? garmentSpecByDesign[activeDesign.id] ?? { fit: 'standard' as GarmentFit, size: 'L' as GarmentSize }
    : { fit: 'standard' as GarmentFit, size: 'L' as GarmentSize };
  const garmentFit = activeGarmentSpec.fit;
  const garmentSize = activeGarmentSpec.size;

  const activeApparel = useMemo(
    () => APPAREL_CATALOG.find((a) => a.id === apparelId) ?? APPAREL_CATALOG[0],
    [apparelId]
  );

  const activeSettings = activeDesign
    ? settingsByDesign[activeDesign.id] ?? getDefaultHalftoneSettings(activeDesign.kind)
    : getDefaultHalftoneSettings('shaded-illustration');
  const activeWidthInches = activeDesign
    ? widthByDesign[activeDesign.id] ?? activeDesign.defaultWidthInches
    : getGarmentSizeSpec(garmentFit, garmentSize).printWidthInches;
  const activeAspect = activeDesign ? aspectByDesign[activeDesign.id] ?? 1.4 : 1.4;
  const activeHeightInches = activeWidthInches / activeAspect;
  const displayWidthInches = liveWidthInches ?? activeWidthInches;
  const displayHeightInches = displayWidthInches / activeAspect;
  const displayExportWidthPx = Math.round(displayWidthInches * 300);
  const displayExportHeightPx = Math.round(displayHeightInches * 300);
  const activeExportWidthPx = Math.round(activeWidthInches * 300);
  const activeExportHeightPx = Math.round(activeHeightInches * 300);

  const handleChangeGarmentFit = useCallback(
    (nextFit: GarmentFit) => {
      if (!activeDesign) return;
      const spec = getGarmentSizeSpec(nextFit, garmentSize);
      setGarmentSpecByDesign((prev) => ({
        ...prev,
        [activeDesign.id]: { fit: nextFit, size: garmentSize },
      }));
      setWidthByDesign((prev) => ({ ...prev, [activeDesign.id]: spec.printWidthInches }));
    },
    [activeDesign, garmentSize]
  );

  const handleChangeGarmentSize = useCallback(
    (nextSize: GarmentSize) => {
      if (!activeDesign) return;
      const spec = getGarmentSizeSpec(garmentFit, nextSize);
      setGarmentSpecByDesign((prev) => ({
        ...prev,
        [activeDesign.id]: { fit: garmentFit, size: nextSize },
      }));
      setWidthByDesign((prev) => ({ ...prev, [activeDesign.id]: spec.printWidthInches }));
    },
    [activeDesign, garmentFit]
  );

  const handleSelectDesign = useCallback((nextId: string) => {
    setSoloLayerId(null);
    setLastPickedColor(null);
    setLiveWidthInches(null);
    setPrepInteractive(createInitialPrepInteractiveState());
    setActiveDesignId(nextId);
  }, []);

  const handleChangeVariation = useCallback(
    (nextVar: GarmentVariation) => {
      setSoloLayerId(null);
      setVariation(nextVar);
      if (canvasBgPreset !== 'transparency') {
        setCanvasBgPreset(nextVar === 'white' ? 'white' : 'black');
      }
    },
    [canvasBgPreset]
  );

  const activeLayerKey = activeDesign ? `${activeDesign.id}:${variation}` : '';
  const whiteLayerKey = activeDesign ? `${activeDesign.id}:white` : '';
  const blackLayerKey = activeDesign ? `${activeDesign.id}:black` : '';

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 4200);
  }, []);

  const activeRipProfile = useMemo(
    () => ripProfiles.find((p) => p.id === activeRipProfileId) ?? ripProfiles[0],
    [ripProfiles, activeRipProfileId]
  );

  useEffect(() => {
    let cancelled = false;
    const profileId = activeRipProfile?.id ?? activeRipProfileId;
    if (!profileId) {
      setRipFolderConnected(false);
      return;
    }
    getRipHotFolderHandle(profileId)
      .then((handle) => {
        if (!cancelled) setRipFolderConnected(Boolean(handle));
      })
      .catch(() => {
        if (!cancelled) setRipFolderConnected(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRipProfile?.id, activeRipProfile?.linkedFolderName, activeRipProfileId, ripModalOpen]);

  const handleSelectRipProfile = useCallback((id: string) => {
    setActiveRipProfileId(id);
    saveActiveRipProfileId(id);
  }, []);

  const handleUpdateRipProfile = useCallback((updated: RipProfile) => {
    setRipProfiles((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      const next = exists
        ? prev.map((p) => (p.id === updated.id ? updated : p))
        : [...prev, updated];
      saveRipProfiles(next);
      return next;
    });
  }, []);

  const handleResetRipProfilePreset = useCallback(
    (id: string) => {
      setRipProfiles((prev) => {
        const next = prev.map((p) => {
          if (p.id !== id) return p;
          const preset = getPresetForSoftware(p.software);
          return {
            ...preset,
            id: p.id,
            linkedFolderName: p.linkedFolderName,
          };
        });
        saveRipProfiles(next);
        return next;
      });
      showToast('Reset RIP profile to recommended preset defaults');
    },
    [showToast]
  );

  // Check on startup if this user's previous live session saved work in IndexedDB
  useEffect(() => {
    let cancelled = false;
    loadStudioSession(user.id).then((saved) => {
      if (cancelled) return;
      if (saved) {
        setPendingSavedSession(saved);
      } else {
        setSessionDecisionMade(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const handleOpenPreviousWork = useCallback(() => {
    if (!pendingSavedSession) return;
    const saved = pendingSavedSession;
    const { designs: hydrated, createdBlobUrls } = rehydratePersistedDesigns(saved.designs);
    for (const url of createdBlobUrls) {
      ownedBlobUrlsRef.current.add(url);
    }

    const validActiveId =
      hydrated.find((d) => d.id === saved.activeDesignId)?.id ?? hydrated[0]?.id ?? '';

    setDesigns(hydrated);
    setActiveDesignId(validActiveId);
    setVariation(saved.variation);
    setWorkspaceTab(saved.workspaceTab);
    setSurfaceMode(saved.surfaceMode);
    setApparelId(saved.apparelId);
    setCanvasBgPreset(saved.canvasBgPreset);
    setCanvasBgCustomHex(saved.canvasBgCustomHex);
    setSettingsByDesign(saved.settingsByDesign);
    setWidthByDesign(saved.widthByDesign);
    setAspectByDesign(saved.aspectByDesign);
    setGarmentSpecByDesign(saved.garmentSpecByDesign);
    setLayerOverridesByKey(saved.layerOverridesByKey);
    setSoloLayerId(null);
    setLastPickedColor(null);
    setPrepInteractive(createInitialPrepInteractiveState());
    setPendingSavedSession(null);
    setSessionDecisionMade(true);
    showToast(
      `Restored ${hydrated.length} ${hydrated.length === 1 ? 'design' : 'designs'} from your previous session`
    );
  }, [pendingSavedSession, showToast]);

  const handleStartEmptyStudio = useCallback(() => {
    setPendingSavedSession(null);
    setSessionDecisionMade(true);
    void clearStudioSession(user.id);
  }, [user.id]);

  // Auto-save current session work to user-scoped IndexedDB after the startup decision
  useEffect(() => {
    if (!sessionDecisionMade) return;
    const seq = ++saveSeqRef.current;
    const timer = window.setTimeout(() => {
      if (saveSeqRef.current !== seq) return;
      if (designs.length === 0) {
        void clearStudioSession(user.id);
        return;
      }
      void saveStudioSession(user.id, {
        designs,
        activeDesignId,
        variation,
        workspaceTab,
        surfaceMode,
        apparelId,
        canvasBgPreset,
        canvasBgCustomHex,
        settingsByDesign,
        widthByDesign,
        aspectByDesign,
        garmentSpecByDesign,
        layerOverridesByKey,
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    user.id,
    sessionDecisionMade,
    designs,
    activeDesignId,
    variation,
    workspaceTab,
    surfaceMode,
    apparelId,
    canvasBgPreset,
    canvasBgCustomHex,
    settingsByDesign,
    widthByDesign,
    aspectByDesign,
    garmentSpecByDesign,
    layerOverridesByKey,
  ]);

  // Preload true cropped aspect ratios only for uncached designs
  useEffect(() => {
    let cancelled = false;
    const missing = designs.filter(
      (d) => !aspectCacheRef.current.has(`${d.id}:${d.sourceUrl}:${Boolean(d.preserveExactCanvas)}`)
    );
    if (missing.length === 0) return;

    Promise.all(
      missing.map(async (d) => {
        const key = `${d.id}:${d.sourceUrl}:${Boolean(d.preserveExactCanvas)}`;
        try {
          const cropped = await loadCroppedSource(d.sourceUrl, Boolean(d.preserveExactCanvas));
          aspectCacheRef.current.set(key, cropped.aspectRatio);
          return [d.id, cropped.aspectRatio] as const;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const valid = pairs.filter((p): p is readonly [string, number] => p !== null);
      if (valid.length === 0) return;
      setAspectByDesign((prev) => {
        const next = { ...prev };
        for (const [id, ar] of valid) {
          next[id] = ar;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [designs]);

  useEffect(() => {
    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      const activeEl = doc.fullscreenElement ?? doc.webkitFullscreenElement;
      if (!activeEl) {
        if (root.requestFullscreen) {
          await root.requestFullscreen();
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        } else {
          showToast('Fullscreen mode is not supported in this browser.');
        }
      } else if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      showToast('Could not toggle fullscreen mode — press F11 on your keyboard.');
    }
  }, [showToast]);

  const handleToggleBeforeAfterCompare = useCallback(() => {
    setBeforeAfterCompare((prev) => {
      const next = !prev;
      if (next) {
        setWorkspaceTab('studio');
        setSurfaceMode((curr) => (curr === 'original' ? 'garment' : curr));
        setMobileDrawer(null);
      }
      return next;
    });
  }, []);

  // Load exact & cropped variation-agnostic canvases for active design so left-panel prep tools always edit the true source artwork
  useEffect(() => {
    let cancelled = false;
    if (!activeDesign) {
      setRawSourceCanvas(null);
      setCroppedSourceCanvas(null);
      setExactSourceCanvas(null);
      return;
    }
    const exactFlag = Boolean(activeDesign.preserveExactCanvas);
    Promise.all([
      loadExactCanvas(activeDesign.sourceUrl),
      loadCroppedSource(activeDesign.sourceUrl, exactFlag),
    ])
      .then(([exact, cropped]) => {
        if (cancelled) return;
        setRawSourceCanvas(exact);
        setCroppedSourceCanvas(cropped.canvas);
        setExactSourceCanvas(exactFlag ? exact : null);
      })
      .catch(() => {
        if (!cancelled) {
          setRawSourceCanvas(null);
          setCroppedSourceCanvas(null);
          setExactSourceCanvas(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeDesign]);

  // Load original untouched source canvas for Before/After Studio comparison
  useEffect(() => {
    let cancelled = false;
    if (!activeDesign) {
      setInitialSourceCanvas(null);
      return;
    }
    const initialUrl = activeDesign.initialSourceUrl ?? activeDesign.sourceUrl;
    loadCroppedSource(initialUrl, false)
      .then((cropped) => {
        if (!cancelled) setInitialSourceCanvas(cropped.canvas);
      })
      .catch(() => {
        if (!cancelled) setInitialSourceCanvas(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDesign?.id, activeDesign?.initialSourceUrl, activeDesign?.sourceUrl]);

  // Clear solo isolate & close active prep tool when switching designs
  useEffect(() => {
    setSoloLayerId(null);
    setLastPickedColor(null);
    setPrepInteractive(createInitialPrepInteractiveState());
  }, [activeDesign?.id]);

  useEffect(() => {
    setSoloLayerId(null);
  }, [variation]);

  const buildEffectiveOverrides = useCallback(
    (
      base: Record<string, LayerOverride>,
      currentLayers: DtfRenderResult['layers'] | undefined,
      soloId: string | null
    ): Record<string, LayerOverride> => {
      if (!soloId || !currentLayers) return base;
      const soloMap: Record<string, LayerOverride> = {};
      for (const layer of currentLayers) {
        soloMap[layer.id] = {
          visible: layer.id === soloId,
          opacity: base[layer.id]?.opacity ?? 100,
        };
      }
      return soloMap;
    },
    []
  );

  const liveNoHalftoneStrokes = useMemo(
    () =>
      prepInteractive.activeTool === 'eraser' &&
        prepInteractive.eraserMode === 'halftones' &&
        activeSettings.enabled &&
        prepInteractive.eraserStrokes.length > 0
        ? prepInteractive.eraserStrokes
        : undefined,
    [
      prepInteractive.activeTool,
      prepInteractive.eraserMode,
      activeSettings.enabled,
      prepInteractive.eraserStrokes,
    ]
  );

  const liveNoHalftoneColors = useMemo<NoHalftoneColorRule[] | undefined>(() => {
    if (
      prepInteractive.activeTool !== 'eraser' ||
      prepInteractive.eraserMode !== 'halftones' ||
      !activeSettings.enabled ||
      !prepInteractive.eraserColorRgb
    ) {
      return undefined;
    }
    if (prepInteractive.eraserBrushType === 'pick-color') {
      return [
        {
          rgb: prepInteractive.eraserColorRgb,
          hex: prepInteractive.eraserColorHex,
          tolerance: prepInteractive.eraserColorTolerance,
        },
      ];
    }
    if (prepInteractive.eraserBrushType === 'pick-area' && prepInteractive.eraserColorSeed) {
      return [
        {
          rgb: prepInteractive.eraserColorRgb,
          hex: prepInteractive.eraserColorHex,
          tolerance: prepInteractive.eraserColorTolerance,
          seed: prepInteractive.eraserColorSeed,
        },
      ];
    }
    return undefined;
  }, [
    prepInteractive.activeTool,
    prepInteractive.eraserMode,
    prepInteractive.eraserBrushType,
    activeSettings.enabled,
    prepInteractive.eraserColorRgb,
    prepInteractive.eraserColorHex,
    prepInteractive.eraserColorTolerance,
    prepInteractive.eraserColorSeed,
  ]);

  const liveManualHalftoneRules = useMemo<ManualHalftoneRule[] | undefined>(() => {
    if (prepInteractive.activeTool !== 'add-halftone') return undefined;
    if (prepInteractive.addHalftoneMode === 'color' && prepInteractive.addHalftoneColorRgb) {
      return [
        {
          id: 'live-draft',
          kind: 'color',
          rgb: prepInteractive.addHalftoneColorRgb,
          hex: prepInteractive.addHalftoneColorHex,
          tolerance: prepInteractive.addHalftoneTolerance,
          coverage: prepInteractive.addHalftoneCoverage,
          edgeWidthPct: prepInteractive.addHalftoneEdgeWidthPct,
        },
      ];
    }
    if (
      prepInteractive.addHalftoneMode === 'area' &&
      prepInteractive.addHalftoneColorRgb &&
      prepInteractive.addHalftoneSeed
    ) {
      return [
        {
          id: 'live-draft',
          kind: 'color',
          rgb: prepInteractive.addHalftoneColorRgb,
          hex: prepInteractive.addHalftoneColorHex,
          tolerance: prepInteractive.addHalftoneTolerance,
          coverage: prepInteractive.addHalftoneCoverage,
          edgeWidthPct: prepInteractive.addHalftoneEdgeWidthPct,
          seed: prepInteractive.addHalftoneSeed,
        },
      ];
    }
    if (prepInteractive.addHalftoneMode === 'brush' && prepInteractive.addHalftoneStrokes.length > 0) {
      return [
        {
          id: 'live-draft',
          kind: 'brush',
          strokes: prepInteractive.addHalftoneStrokes,
          coverage: prepInteractive.addHalftoneCoverage,
          edgeWidthPct: prepInteractive.addHalftoneEdgeWidthPct,
        },
      ];
    }
    return undefined;
  }, [
    prepInteractive.activeTool,
    prepInteractive.addHalftoneMode,
    prepInteractive.addHalftoneColorRgb,
    prepInteractive.addHalftoneColorHex,
    prepInteractive.addHalftoneTolerance,
    prepInteractive.addHalftoneCoverage,
    prepInteractive.addHalftoneEdgeWidthPct,
    prepInteractive.addHalftoneSeed,
    prepInteractive.addHalftoneStrokes,
  ]);

  const needUnderbase = surfaceMode === 'underbase';

  // Render active design (both White Shirt & Black Shirt variations) smoothly on change
  useEffect(() => {
    const seq = ++renderSeqRef.current;
    if (!activeDesign) {
      setWhiteResult(null);
      setBlackResult(null);
      setIsRendering(false);
      return;
    }
    setIsRendering(true);

    const timer = window.setTimeout(async () => {
      try {
        const whiteBaseOverrides = layerOverridesByKey[whiteLayerKey] ?? {};
        const blackBaseOverrides = layerOverridesByKey[blackLayerKey] ?? {};

        const whiteEffOverrides =
          variation === 'white'
            ? buildEffectiveOverrides(whiteBaseOverrides, layersByKeyRef.current[whiteLayerKey], soloLayerId)
            : whiteBaseOverrides;
        const blackEffOverrides =
          variation === 'black'
            ? buildEffectiveOverrides(blackBaseOverrides, layersByKeyRef.current[blackLayerKey], soloLayerId)
            : blackBaseOverrides;

        const yieldNextFrame = () =>
          new Promise<void>((resolve) => {
            window.requestAnimationFrame(() => resolve());
          });

        // Render active variation first for crisp perceived latency, then yield before companion variation
        if (variation === 'white') {
          const wRes = await renderDtfTransfer({
            design: activeDesign,
            variation: 'white',
            settings: activeSettings,
            widthInches: activeWidthInches,
            dpi: 300,
            retainSourceResolution: true,
            skipUnderbase: !needUnderbase,
            layerOverrides: whiteEffOverrides,
            extraNoHalftoneStrokes: liveNoHalftoneStrokes,
            extraNoHalftoneColors: liveNoHalftoneColors,
            extraManualHalftoneRules: liveManualHalftoneRules,
          });
          if (renderSeqRef.current !== seq) return;
          layersByKeyRef.current[whiteLayerKey] = wRes.layers;
          setWhiteResult(wRes);
          setAspectByDesign((prev) =>
            Math.abs((prev[activeDesign.id] ?? 0) - wRes.aspectRatio) > 0.002
              ? { ...prev, [activeDesign.id]: wRes.aspectRatio }
              : prev
          );

          await yieldNextFrame();
          if (renderSeqRef.current !== seq) return;

          const bRes = await renderDtfTransfer({
            design: activeDesign,
            variation: 'black',
            settings: activeSettings,
            widthInches: activeWidthInches,
            dpi: 300,
            retainSourceResolution: true,
            skipUnderbase: !needUnderbase,
            layerOverrides: blackEffOverrides,
            extraNoHalftoneStrokes: liveNoHalftoneStrokes,
            extraNoHalftoneColors: liveNoHalftoneColors,
            extraManualHalftoneRules: liveManualHalftoneRules,
          });
          if (renderSeqRef.current !== seq) return;
          layersByKeyRef.current[blackLayerKey] = bRes.layers;
          setBlackResult(bRes);
        } else {
          const bRes = await renderDtfTransfer({
            design: activeDesign,
            variation: 'black',
            settings: activeSettings,
            widthInches: activeWidthInches,
            dpi: 300,
            retainSourceResolution: true,
            skipUnderbase: !needUnderbase,
            layerOverrides: blackEffOverrides,
            extraNoHalftoneStrokes: liveNoHalftoneStrokes,
            extraNoHalftoneColors: liveNoHalftoneColors,
            extraManualHalftoneRules: liveManualHalftoneRules,
          });
          if (renderSeqRef.current !== seq) return;
          layersByKeyRef.current[blackLayerKey] = bRes.layers;
          setBlackResult(bRes);
          setAspectByDesign((prev) =>
            Math.abs((prev[activeDesign.id] ?? 0) - bRes.aspectRatio) > 0.002
              ? { ...prev, [activeDesign.id]: bRes.aspectRatio }
              : prev
          );

          await yieldNextFrame();
          if (renderSeqRef.current !== seq) return;

          const wRes = await renderDtfTransfer({
            design: activeDesign,
            variation: 'white',
            settings: activeSettings,
            widthInches: activeWidthInches,
            dpi: 300,
            retainSourceResolution: true,
            skipUnderbase: !needUnderbase,
            layerOverrides: whiteEffOverrides,
            extraNoHalftoneStrokes: liveNoHalftoneStrokes,
            extraNoHalftoneColors: liveNoHalftoneColors,
            extraManualHalftoneRules: liveManualHalftoneRules,
          });
          if (renderSeqRef.current !== seq) return;
          layersByKeyRef.current[whiteLayerKey] = wRes.layers;
          setWhiteResult(wRes);
        }
      } catch (err) {
        console.error('DTF render error:', err);
      } finally {
        if (renderSeqRef.current === seq) {
          setIsRendering(false);
        }
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [
    activeDesign,
    variation,
    activeSettings,
    activeWidthInches,
    needUnderbase,
    layerOverridesByKey,
    whiteLayerKey,
    blackLayerKey,
    buildEffectiveOverrides,
    soloLayerId,
    liveNoHalftoneStrokes,
    liveNoHalftoneColors,
    liveManualHalftoneRules,
  ]);

  const activeResult = variation === 'white' ? whiteResult : blackResult;

  const handleUpdateSettings = (patch: Partial<HalftoneSettings>) => {
    if (!activeDesign) return;
    setSettingsByDesign((prev) => ({
      ...prev,
      [activeDesign.id]: {
        ...(prev[activeDesign.id] ?? getDefaultHalftoneSettings(activeDesign.kind)),
        ...patch,
      },
    }));
  };

  const handleResetSettings = () => {
    if (!activeDesign) return;
    setSettingsByDesign((prev) => ({
      ...prev,
      [activeDesign.id]: getDefaultHalftoneSettings(activeDesign.kind),
    }));
  };

  const handleToggleLayerVisible = (layerId: string) => {
    setSoloLayerId(null);
    const currentLayer = activeResult?.layers.find((l) => l.id === layerId);
    if (!currentLayer) return;

    setLayerOverridesByKey((prev) => {
      const existing = prev[activeLayerKey] ?? {};
      const currVis = existing[layerId]?.visible ?? currentLayer.defaultVisible;
      const currOp = existing[layerId]?.opacity ?? 100;
      return {
        ...prev,
        [activeLayerKey]: {
          ...existing,
          [layerId]: { visible: !currVis, opacity: currOp },
        },
      };
    });
  };

  const handleChangeLayerOpacity = (layerId: string, opacity: number) => {
    const currentLayer = activeResult?.layers.find((l) => l.id === layerId);
    if (!currentLayer) return;

    setLayerOverridesByKey((prev) => {
      const existing = prev[activeLayerKey] ?? {};
      const currVis = existing[layerId]?.visible ?? currentLayer.defaultVisible;
      return {
        ...prev,
        [activeLayerKey]: {
          ...existing,
          [layerId]: { visible: currVis, opacity },
        },
      };
    });
  };

  const handleToggleSoloLayer = (layerId: string) => {
    setSoloLayerId((prev) => (prev === layerId ? null : layerId));
  };

  const handleResetLayers = () => {
    setSoloLayerId(null);
    setLayerOverridesByKey((prev) => {
      const next = { ...prev };
      delete next[activeLayerKey];
      return next;
    });
  };

  const handleChangeDesignKind = (kind: DesignKind) => {
    if (!activeDesign || activeDesign.kind === kind) return;
    const designId = activeDesign.id;
    const baseDefaults = getDefaultHalftoneSettings(kind);
    setDesigns((prev) => prev.map((d) => (d.id === designId ? { ...d, kind } : d)));
    setSettingsByDesign((prev) => {
      const curr = prev[designId] ?? activeSettings;
      return {
        ...prev,
        [designId]: {
          ...baseDefaults,
          enabled: curr.enabled,
          lpi: curr.lpi,
          angle: curr.angle,
          dotShape: curr.dotShape,
          hardAlphaDTF: curr.hardAlphaDTF,
        },
      };
    });
    setSoloLayerId(null);
    setLayerOverridesByKey((prev) => {
      const next = { ...prev };
      delete next[`${designId}:white`];
      delete next[`${designId}:black`];
      return next;
    });
    const profileLabel =
      kind === 'typographic-graphic'
        ? 'Logo / Type separation'
        : kind === 'shaded-illustration'
          ? 'Shaded Ink halftone separation'
          : 'Full-Color separation';
    showToast(`Switched separation profile to ${profileLabel}`);
  };

  const handleUploadDesign = (file: File) => {
    const objectUrl = URL.createObjectURL(file);
    const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Uploaded_Design';
    const probe = new Image();
    probe.onload = () => {
      if (probe.naturalWidth <= 0 || probe.naturalHeight <= 0) {
        URL.revokeObjectURL(objectUrl);
        showToast(`"${cleanName}" has invalid image dimensions.`);
        return;
      }
      ownedBlobUrlsRef.current.add(objectUrl);
      const analysis = classifyUploadedArtwork(probe);
      const id = `custom-${Date.now()}`;
      const newDesign: DesignAsset = {
        id,
        name: cleanName,
        shortName: cleanName.slice(0, 24),
        fileSlug: cleanName.replace(/[^a-z0-9]+/gi, '_') || 'uploaded_design',
        sourceUrl: objectUrl,
        initialSourceUrl: objectUrl,
        kind: analysis.kind,
        defaultWidthInches: 10.0,
        notes: 'Custom uploaded artwork prepared for 300 DPI direct-to-film printing.',
        isCustomUpload: true,
        preserveExactCanvas: false,
      };

      setDesigns((prev) => [...prev, newDesign]);
      setSettingsByDesign((prev) => ({
        ...prev,
        [id]: getDefaultHalftoneSettings(analysis.kind),
      }));
      setWidthByDesign((prev) => ({ ...prev, [id]: 10.0 }));
      setGarmentSpecByDesign((prev) => ({ ...prev, [id]: { fit: 'standard', size: 'L' } }));
      setSoloLayerId(null);
      setLastPickedColor(null);
      setPrepInteractive(createInitialPrepInteractiveState());
      setActiveDesignId(id);
      setWorkspaceTab('studio');
      const profileLabel =
        analysis.kind === 'typographic-graphic'
          ? 'Logo / Typography separation'
          : analysis.kind === 'shaded-illustration'
            ? 'Shaded Halftone separation'
            : 'Full-Color DTF separation';
      showToast(`Loaded "${cleanName}" with ${profileLabel}`);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      showToast(`Could not load "${file.name}" — use PNG, JPG, or WebP.`);
    };
    probe.src = objectUrl;
  };

  // --- Printer Growth Left-Panel Prep Tool Handlers ---
  const prepBaseCanvas = useMemo(() => {
    if (!activeDesign) return null;
    if (activeDesign.preserveExactCanvas && exactSourceCanvas) return exactSourceCanvas;
    return croppedSourceCanvas ?? rawSourceCanvas;
  }, [activeDesign, exactSourceCanvas, croppedSourceCanvas, rawSourceCanvas]);

  const handlePatchPrepInteractive = useCallback((patch: Partial<PrepInteractiveState>) => {
    setPrepInteractive((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleOpenPrepTool = useCallback(
    (tool: PrepToolId) => {
      if (!activeDesign) return;
      setLastPickedColor(null);
      if (prepInteractive.activeTool === tool) {
        setPrepInteractive(createInitialPrepInteractiveState());
        return;
      }
      setPrepInteractive({
        ...createInitialPrepInteractiveState(),
        activeTool: tool,
      });
      setWorkspaceTab('studio');
    },
    [activeDesign, prepInteractive.activeTool]
  );

  const handleCommitPrepCanvas = useCallback(
    async (
      canvas: HTMLCanvasElement,
      toastLabel: string,
      extra?: {
        vectorSvg?: string;
        targetDesignId?: string;
        forceFullColor?: boolean;
        clearNoHalftone?: boolean;
        preserveOpaqueBackground?: boolean;
      }
    ) => {
      const targetId = extra?.targetDesignId ?? activeDesign?.id;
      if (!targetId) return;
      try {
        const nextUrl = await canvasToPngBlobUrl(canvas);
        const targetDesign = designsRef.current.find((d) => d.id === targetId);
        if (!targetDesign) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        ownedBlobUrlsRef.current.add(nextUrl);

        const currentSnap: DesignSnapshot = {
          sourceUrl: targetDesign.sourceUrl,
          kind: targetDesign.kind,
          preserveExactCanvas: targetDesign.preserveExactCanvas,
          preserveOpaqueBackground: targetDesign.preserveOpaqueBackground,
          vectorSvg: targetDesign.vectorSvg,
          noHalftoneStrokes: targetDesign.noHalftoneStrokes,
          noHalftoneColors: targetDesign.noHalftoneColors,
          manualHalftoneRules: targetDesign.manualHalftoneRules,
        };

        const prevEntry = historyRef.current[targetId] ?? { past: [], future: [] };
        const evictedPast = prevEntry.past.length > 19 ? prevEntry.past.slice(0, -19) : [];
        const keptPast = [...prevEntry.past.slice(-19), currentSnap];
        const keptUrls = new Set(keptPast.map((s) => s.sourceUrl));
        keptUrls.add(nextUrl);
        if (targetDesign.initialSourceUrl) {
          keptUrls.add(targetDesign.initialSourceUrl);
        }
        for (const snap of [...evictedPast, ...prevEntry.future]) {
          if (!keptUrls.has(snap.sourceUrl)) {
            scheduleRevokeBlobUrl(snap.sourceUrl);
          }
        }

        setHistoryByDesign((prev) => {
          const entry = prev[targetId] ?? { past: [], future: [] };
          return {
            ...prev,
            [targetId]: {
              past: [...entry.past.slice(-19), currentSnap],
              future: [],
            },
          };
        });

        setDesigns((prev) =>
          prev.map((d) =>
            d.id === targetId
              ? {
                ...d,
                initialSourceUrl: d.initialSourceUrl ?? d.sourceUrl,
                sourceUrl: nextUrl,
                kind: extra?.forceFullColor ? 'full-color' : d.kind,
                preserveExactCanvas: true,
                preserveOpaqueBackground:
                  extra?.preserveOpaqueBackground !== undefined
                    ? extra.preserveOpaqueBackground
                    : d.preserveOpaqueBackground,
                vectorSvg: extra?.vectorSvg,
                noHalftoneStrokes: extra?.clearNoHalftone ? undefined : d.noHalftoneStrokes,
                noHalftoneColors: extra?.clearNoHalftone ? undefined : d.noHalftoneColors,
              }
              : d
          )
        );
        setAspectByDesign((prev) => ({
          ...prev,
          [targetId]: canvas.width / Math.max(1, canvas.height),
        }));
        showToast(toastLabel);
      } catch (err) {
        console.error('Commit prep canvas failed:', err);
        showToast('Could not save artwork edit — please retry');
      }
    },
    [activeDesign?.id, scheduleRevokeBlobUrl, showToast]
  );

  const handleCommitNoHalftoneStrokes = useCallback(
    (strokes: EraserStroke[]) => {
      if (!activeDesign || strokes.length === 0) return;
      const targetId = activeDesign.id;
      const currentSnap: DesignSnapshot = {
        sourceUrl: activeDesign.sourceUrl,
        kind: activeDesign.kind,
        preserveExactCanvas: activeDesign.preserveExactCanvas,
        preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
        vectorSvg: activeDesign.vectorSvg,
        noHalftoneStrokes: activeDesign.noHalftoneStrokes,
        noHalftoneColors: activeDesign.noHalftoneColors,
        manualHalftoneRules: activeDesign.manualHalftoneRules,
      };
      setHistoryByDesign((prev) => {
        const entry = prev[targetId] ?? { past: [], future: [] };
        return {
          ...prev,
          [targetId]: {
            past: [...entry.past.slice(-19), currentSnap],
            future: [],
          },
        };
      });
      setDesigns((prev) =>
        prev.map((d) =>
          d.id === targetId
            ? { ...d, noHalftoneStrokes: [...(d.noHalftoneStrokes ?? []), ...strokes] }
            : d
        )
      );
      showToast('Removed halftones and restored solid color in brushed area');
    },
    [activeDesign, showToast]
  );

  const handleCommitNoHalftoneColor = useCallback(
    (rule: NoHalftoneColorRule) => {
      if (!activeDesign) return;
      const targetId = activeDesign.id;
      const currentSnap: DesignSnapshot = {
        sourceUrl: activeDesign.sourceUrl,
        kind: activeDesign.kind,
        preserveExactCanvas: activeDesign.preserveExactCanvas,
        preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
        vectorSvg: activeDesign.vectorSvg,
        noHalftoneStrokes: activeDesign.noHalftoneStrokes,
        noHalftoneColors: activeDesign.noHalftoneColors,
        manualHalftoneRules: activeDesign.manualHalftoneRules,
      };
      setHistoryByDesign((prev) => {
        const entry = prev[targetId] ?? { past: [], future: [] };
        return {
          ...prev,
          [targetId]: {
            past: [...entry.past.slice(-19), currentSnap],
            future: [],
          },
        };
      });
      setDesigns((prev) =>
        prev.map((d) =>
          d.id === targetId
            ? { ...d, noHalftoneColors: [...(d.noHalftoneColors ?? []), rule] }
            : d
        )
      );
      showToast(
        rule.seed
          ? 'Removed halftones and restored solid color in picked area'
          : 'Removed halftones and restored solid color for picked color'
      );
    },
    [activeDesign, showToast]
  );

  const handleClearNoHalftoneStrokes = useCallback(() => {
    if (
      !activeDesign ||
      (!activeDesign.noHalftoneStrokes?.length && !activeDesign.noHalftoneColors?.length)
    ) {
      return;
    }
    const targetId = activeDesign.id;
    const currentSnap: DesignSnapshot = {
      sourceUrl: activeDesign.sourceUrl,
      kind: activeDesign.kind,
      preserveExactCanvas: activeDesign.preserveExactCanvas,
      preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
      vectorSvg: activeDesign.vectorSvg,
      noHalftoneStrokes: activeDesign.noHalftoneStrokes,
      noHalftoneColors: activeDesign.noHalftoneColors,
      manualHalftoneRules: activeDesign.manualHalftoneRules,
    };
    setHistoryByDesign((prev) => {
      const entry = prev[targetId] ?? { past: [], future: [] };
      return {
        ...prev,
        [targetId]: {
          past: [...entry.past.slice(-19), currentSnap],
          future: [],
        },
      };
    });
    setDesigns((prev) =>
      prev.map((d) =>
        d.id === targetId
          ? { ...d, noHalftoneStrokes: undefined, noHalftoneColors: undefined }
          : d
      )
    );
    showToast('Restored automatic halftones across entire design');
  }, [activeDesign, showToast]);

  const handleCommitManualHalftoneRule = useCallback(
    (rule: ManualHalftoneRule) => {
      if (!activeDesign) return;
      const targetId = activeDesign.id;
      const currentSnap: DesignSnapshot = {
        sourceUrl: activeDesign.sourceUrl,
        kind: activeDesign.kind,
        preserveExactCanvas: activeDesign.preserveExactCanvas,
        preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
        vectorSvg: activeDesign.vectorSvg,
        noHalftoneStrokes: activeDesign.noHalftoneStrokes,
        noHalftoneColors: activeDesign.noHalftoneColors,
        manualHalftoneRules: activeDesign.manualHalftoneRules,
      };
      setHistoryByDesign((prev) => {
        const entry = prev[targetId] ?? { past: [], future: [] };
        return {
          ...prev,
          [targetId]: {
            past: [...entry.past.slice(-19), currentSnap],
            future: [],
          },
        };
      });
      setDesigns((prev) =>
        prev.map((d) =>
          d.id === targetId
            ? { ...d, manualHalftoneRules: [...(d.manualHalftoneRules ?? []), rule] }
            : d
        )
      );
      showToast(
        rule.kind === 'color'
          ? `Added manual halftone for ${rule.seed ? 'picked area' : rule.hex.toUpperCase()} (${rule.coverage === 'faded-edges' ? 'faded edges' : 'entire area'})`
          : `Added brushed halftone (${rule.coverage === 'faded-edges' ? 'faded edges' : 'entire area'})`
      );
    },
    [activeDesign, showToast]
  );

  const handleRemoveManualHalftoneRule = useCallback(
    (ruleId: string) => {
      if (!activeDesign || !activeDesign.manualHalftoneRules?.length) return;
      const targetId = activeDesign.id;
      const currentSnap: DesignSnapshot = {
        sourceUrl: activeDesign.sourceUrl,
        kind: activeDesign.kind,
        preserveExactCanvas: activeDesign.preserveExactCanvas,
        preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
        vectorSvg: activeDesign.vectorSvg,
        noHalftoneStrokes: activeDesign.noHalftoneStrokes,
        noHalftoneColors: activeDesign.noHalftoneColors,
        manualHalftoneRules: activeDesign.manualHalftoneRules,
      };
      setHistoryByDesign((prev) => {
        const entry = prev[targetId] ?? { past: [], future: [] };
        return {
          ...prev,
          [targetId]: {
            past: [...entry.past.slice(-19), currentSnap],
            future: [],
          },
        };
      });
      setDesigns((prev) =>
        prev.map((d) => {
          if (d.id !== targetId) return d;
          const remaining = (d.manualHalftoneRules ?? []).filter((r) => r.id !== ruleId);
          return { ...d, manualHalftoneRules: remaining.length > 0 ? remaining : undefined };
        })
      );
      showToast('Removed manual halftone rule');
    },
    [activeDesign, showToast]
  );

  const handleClearManualHalftoneRules = useCallback(() => {
    if (!activeDesign || !activeDesign.manualHalftoneRules?.length) return;
    const targetId = activeDesign.id;
    const currentSnap: DesignSnapshot = {
      sourceUrl: activeDesign.sourceUrl,
      kind: activeDesign.kind,
      preserveExactCanvas: activeDesign.preserveExactCanvas,
      preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
      vectorSvg: activeDesign.vectorSvg,
      noHalftoneStrokes: activeDesign.noHalftoneStrokes,
      noHalftoneColors: activeDesign.noHalftoneColors,
      manualHalftoneRules: activeDesign.manualHalftoneRules,
    };
    setHistoryByDesign((prev) => {
      const entry = prev[targetId] ?? { past: [], future: [] };
      return {
        ...prev,
        [targetId]: {
          past: [...entry.past.slice(-19), currentSnap],
          future: [],
        },
      };
    });
    setDesigns((prev) =>
      prev.map((d) => (d.id === targetId ? { ...d, manualHalftoneRules: undefined } : d))
    );
    showToast('Cleared all manual halftones');
  }, [activeDesign, showToast]);

  const activeHistory = activeDesign
    ? historyByDesign[activeDesign.id] ?? { past: [], future: [] }
    : { past: [], future: [] };

  const handleUndoPrep = useCallback(() => {
    if (!activeDesign || activeHistory.past.length === 0) return;
    const prevSnap = activeHistory.past[activeHistory.past.length - 1];
    const currentSnap: DesignSnapshot = {
      sourceUrl: activeDesign.sourceUrl,
      kind: activeDesign.kind,
      preserveExactCanvas: activeDesign.preserveExactCanvas,
      preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
      vectorSvg: activeDesign.vectorSvg,
      noHalftoneStrokes: activeDesign.noHalftoneStrokes,
      noHalftoneColors: activeDesign.noHalftoneColors,
      manualHalftoneRules: activeDesign.manualHalftoneRules,
    };
    setHistoryByDesign((prev) => {
      const entry = prev[activeDesign.id] ?? { past: [], future: [] };
      return {
        ...prev,
        [activeDesign.id]: {
          past: entry.past.slice(0, -1),
          future: [currentSnap, ...entry.future.slice(0, 19)],
        },
      };
    });
    setDesigns((prev) =>
      prev.map((d) =>
        d.id === activeDesign.id
          ? {
            ...d,
            sourceUrl: prevSnap.sourceUrl,
            kind: prevSnap.kind,
            preserveExactCanvas: prevSnap.preserveExactCanvas,
            preserveOpaqueBackground: prevSnap.preserveOpaqueBackground,
            vectorSvg: prevSnap.vectorSvg,
            noHalftoneStrokes: prevSnap.noHalftoneStrokes,
            noHalftoneColors: prevSnap.noHalftoneColors,
            manualHalftoneRules: prevSnap.manualHalftoneRules,
          }
          : d
      )
    );
    showToast('Undid last artwork edit');
  }, [activeDesign, activeHistory.past, showToast]);

  const handleRedoPrep = useCallback(() => {
    if (!activeDesign || activeHistory.future.length === 0) return;
    const nextSnap = activeHistory.future[0];
    const currentSnap: DesignSnapshot = {
      sourceUrl: activeDesign.sourceUrl,
      kind: activeDesign.kind,
      preserveExactCanvas: activeDesign.preserveExactCanvas,
      preserveOpaqueBackground: activeDesign.preserveOpaqueBackground,
      vectorSvg: activeDesign.vectorSvg,
      noHalftoneStrokes: activeDesign.noHalftoneStrokes,
      noHalftoneColors: activeDesign.noHalftoneColors,
      manualHalftoneRules: activeDesign.manualHalftoneRules,
    };
    setHistoryByDesign((prev) => {
      const entry = prev[activeDesign.id] ?? { past: [], future: [] };
      return {
        ...prev,
        [activeDesign.id]: {
          past: [...entry.past.slice(-19), currentSnap],
          future: entry.future.slice(1),
        },
      };
    });
    setDesigns((prev) =>
      prev.map((d) =>
        d.id === activeDesign.id
          ? {
            ...d,
            sourceUrl: nextSnap.sourceUrl,
            kind: nextSnap.kind,
            preserveExactCanvas: nextSnap.preserveExactCanvas,
            preserveOpaqueBackground: nextSnap.preserveOpaqueBackground,
            vectorSvg: nextSnap.vectorSvg,
            noHalftoneStrokes: nextSnap.noHalftoneStrokes,
            noHalftoneColors: nextSnap.noHalftoneColors,
            manualHalftoneRules: nextSnap.manualHalftoneRules,
          }
          : d
      )
    );
    showToast('Redid artwork edit');
  }, [activeDesign, activeHistory.future, showToast]);

  useEffect(() => {
    const NON_TEXT_INPUT_TYPES = new Set(['range', 'checkbox', 'radio', 'button', 'color', 'file']);
    const onUndoRedoKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
          return;
        }
        if (
          target.tagName === 'INPUT' &&
          !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type.toLowerCase())
        ) {
          return;
        }
      }
      const isZ = e.code === 'KeyZ' || e.key.toLowerCase() === 'z';
      const isY = e.code === 'KeyY' || e.key.toLowerCase() === 'y';
      if (isZ && !e.shiftKey) {
        if (prepInteractive.activeTool === 'eraser' && prepInteractive.eraserStrokes.length > 0) {
          e.preventDefault();
          setPrepInteractive((prev) => ({
            ...prev,
            eraserStrokes: prev.eraserStrokes.slice(0, -1),
          }));
          showToast('Undid last eraser stroke');
          return;
        }
        if (
          prepInteractive.activeTool === 'add-halftone' &&
          prepInteractive.addHalftoneStrokes.length > 0
        ) {
          e.preventDefault();
          setPrepInteractive((prev) => ({
            ...prev,
            addHalftoneStrokes: prev.addHalftoneStrokes.slice(0, -1),
          }));
          showToast('Undid last halftone stroke');
          return;
        }
        if (activeHistory.past.length > 0) {
          e.preventDefault();
          handleUndoPrep();
        }
      } else if ((isZ && e.shiftKey) || isY) {
        if (activeHistory.future.length > 0) {
          e.preventDefault();
          handleRedoPrep();
        }
      }
    };
    window.addEventListener('keydown', onUndoRedoKeyDown, true);
    return () => window.removeEventListener('keydown', onUndoRedoKeyDown, true);
  }, [
    activeHistory.past.length,
    activeHistory.future.length,
    handleUndoPrep,
    handleRedoPrep,
    prepInteractive.activeTool,
    prepInteractive.eraserStrokes.length,
    prepInteractive.addHalftoneStrokes.length,
    showToast,
  ]);

  const handleFlattenToColor = useCallback(
    (hexColor: string | null) => {
      if (!activeDesign || !prepBaseCanvas) return;
      const flattened = hexColor
        ? flattenImageToColor(prepBaseCanvas, hexColor)
        : cloneCanvas(prepBaseCanvas);
      handleCommitPrepCanvas(
        flattened,
        hexColor ? `Flattened artwork onto ${hexColor}` : 'Kept transparent background',
        { preserveOpaqueBackground: Boolean(hexColor) }
      );
    },
    [activeDesign, prepBaseCanvas, handleCommitPrepCanvas]
  );

  const handleChangeCanvasBg = useCallback(
    (preset: CanvasBgPreset, customHex?: string) => {
      setCanvasBgPreset(preset);
      if (customHex) setCanvasBgCustomHex(customHex);
      if (preset === 'transparency') {
        setSurfaceMode('transparency');
      } else {
        setSurfaceMode('garment');
      }
      if (workspaceTab !== 'studio') {
        setWorkspaceTab('studio');
      }
    },
    [workspaceTab]
  );

  const handleDownloadVectorSvg = useCallback(() => {
    if (!activeDesign?.vectorSvg) return;
    const blob = new Blob([activeDesign.vectorSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDesign.fileSlug}_vector.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${activeDesign.fileSlug}_vector.svg`);
  }, [activeDesign, showToast]);

  const handleDeleteDesign = (designId: string) => {
    const idx = designs.findIndex((d) => d.id === designId);
    if (idx === -1) return;
    const target = designs[idx];

    const remaining = designs.filter((d) => d.id !== designId);

    if (activeDesignId === designId) {
      const nextActive = remaining[Math.max(0, idx - 1)] ?? remaining[0] ?? null;
      setActiveDesignId(nextActive ? nextActive.id : '');
    }

    setDesigns(remaining);
    setSettingsByDesign((prev) => {
      const next = { ...prev };
      delete next[designId];
      return next;
    });
    setWidthByDesign((prev) => {
      const next = { ...prev };
      delete next[designId];
      return next;
    });
    setAspectByDesign((prev) => {
      const next = { ...prev };
      delete next[designId];
      return next;
    });
    setLayerOverridesByKey((prev) => {
      const next = { ...prev };
      delete next[`${designId}:white`];
      delete next[`${designId}:black`];
      return next;
    });
    setGarmentSpecByDesign((prev) => {
      const next = { ...prev };
      delete next[designId];
      return next;
    });

    const deletedHistory = historyRef.current[designId];
    setHistoryByDesign((prev) => {
      const next = { ...prev };
      delete next[designId];
      return next;
    });
    delete layersByKeyRef.current[`${designId}:white`];
    delete layersByKeyRef.current[`${designId}:black`];

    scheduleRevokeBlobUrl(target.sourceUrl);
    if (target.initialSourceUrl && target.initialSourceUrl !== target.sourceUrl) {
      scheduleRevokeBlobUrl(target.initialSourceUrl);
    }
    if (deletedHistory) {
      for (const snap of [...deletedHistory.past, ...deletedHistory.future]) {
        scheduleRevokeBlobUrl(snap.sourceUrl);
      }
    }
    showToast(`Removed "${target.shortName}"`);
  };

  // Export handlers (always at full exact 300 DPI actual print dimensions!)
  const runExport = async (task: () => Promise<void>, successMessage: string) => {
    try {
      await task();
      showToast(successMessage);
    } catch (err) {
      console.error('Export failed:', err);
      showToast('Export failed — please retry');
    } finally {
      setExportingLabel(null);
    }
  };

  const handleExportVariationPng = (targetVariation: GarmentVariation) => {
    if (!activeDesign) return;
    const key = `${activeDesign.id}:${targetVariation}`;
    runExport(
      async () => {
        const { exportCompositePng300Dpi } = await loadExporters();
        await exportCompositePng300Dpi({
          design: activeDesign,
          variation: targetVariation,
          settings: activeSettings,
          widthInches: activeWidthInches,
          layerOverrides: layerOverridesByKey[key] ?? {},
          onProgress: setExportingLabel,
        });
      },
      `Downloaded 300 DPI PNG (${activeExportWidthPx} × ${activeExportHeightPx} px)`
    );
  };

  const handleExportVariationPsd = (targetVariation: GarmentVariation) => {
    if (!activeDesign) return;
    const key = `${activeDesign.id}:${targetVariation}`;
    runExport(
      async () => {
        const { exportLayeredPsd300Dpi } = await loadExporters();
        await exportLayeredPsd300Dpi({
          design: activeDesign,
          variation: targetVariation,
          settings: activeSettings,
          widthInches: activeWidthInches,
          layerOverrides: layerOverridesByKey[key] ?? {},
          onProgress: setExportingLabel,
        });
      },
      `Downloaded 300 DPI Layered PSD (${targetVariation === 'white' ? 'White' : 'Black'} Shirt)`
    );
  };

  const handleDownloadSingleLayer = (layerId: string) => {
    if (!activeDesign) return;
    runExport(
      async () => {
        const { exportSingleLayerPng300Dpi } = await loadExporters();
        await exportSingleLayerPng300Dpi({
          design: activeDesign,
          variation,
          settings: activeSettings,
          widthInches: activeWidthInches,
          layerId,
          layerOverrides: layerOverridesByKey[activeLayerKey] ?? {},
          onProgress: setExportingLabel,
        });
      },
      'Downloaded isolated 300 DPI transparent layer PNG'
    );
  };

  const handleExportDesignBundle = (designId: string) => {
    const targetDesign = designs.find((d) => d.id === designId);
    if (!targetDesign) return;
    runExport(
      async () => {
        const { exportDesignBundleZip } = await loadExporters();
        await exportDesignBundleZip({
          design: targetDesign,
          settings:
            settingsByDesign[designId] ?? getDefaultHalftoneSettings(targetDesign.kind),
          widthInches: widthByDesign[designId] ?? targetDesign.defaultWidthInches,
          whiteOverrides: layerOverridesByKey[`${designId}:white`] ?? {},
          blackOverrides: layerOverridesByKey[`${designId}:black`] ?? {},
          onProgress: setExportingLabel,
        });
      },
      `Downloaded White + Black Shirt 300 DPI ZIP for ${targetDesign.shortName}`
    );
  };

  const handleExportDesignFileFromSpecs = (
    designId: string,
    targetVariation: GarmentVariation,
    format: 'png' | 'psd'
  ) => {
    const targetDesign = designs.find((d) => d.id === designId);
    if (!targetDesign) return;
    const dSettings =
      settingsByDesign[designId] ?? getDefaultHalftoneSettings(targetDesign.kind);
    const dWidth = widthByDesign[designId] ?? targetDesign.defaultWidthInches;
    const overrides = layerOverridesByKey[`${designId}:${targetVariation}`] ?? {};

    if (format === 'png') {
      runExport(
        async () => {
          const { exportCompositePng300Dpi } = await loadExporters();
          await exportCompositePng300Dpi({
            design: targetDesign,
            variation: targetVariation,
            settings: dSettings,
            widthInches: dWidth,
            layerOverrides: overrides,
            onProgress: setExportingLabel,
          });
        },
        `Downloaded 300 DPI PNG for ${targetDesign.shortName} (${targetVariation} shirt)`
      );
    } else {
      runExport(
        async () => {
          const { exportLayeredPsd300Dpi } = await loadExporters();
          await exportLayeredPsd300Dpi({
            design: targetDesign,
            variation: targetVariation,
            settings: dSettings,
            widthInches: dWidth,
            layerOverrides: overrides,
            onProgress: setExportingLabel,
          });
        },
        `Downloaded 300 DPI Layered PSD for ${targetDesign.shortName} (${targetVariation} shirt)`
      );
    }
  };

  const handleExportAllBundle = () => {
    if (designs.length === 0) return;
    runExport(
      async () => {
        const { exportAllDesignsProductionZip } = await loadExporters();
        await exportAllDesignsProductionZip({
          items: designs.map((d) => ({
            design: d,
            settings: settingsByDesign[d.id] ?? getDefaultHalftoneSettings(d.kind),
            widthInches: widthByDesign[d.id] ?? d.defaultWidthInches,
            whiteOverrides: layerOverridesByKey[`${d.id}:white`] ?? {},
            blackOverrides: layerOverridesByKey[`${d.id}:black`] ?? {},
          })),
          onProgress: setExportingLabel,
        });
      },
      `Exported complete 300 DPI bundle (${designs.length} designs × White & Black shirts)`
    );
  };

  const specSummaries: DesignSpecSummary[] = useMemo(
    () =>
      designs.map((d) => {
        const wIn = widthByDesign[d.id] ?? d.defaultWidthInches;
        const aspect = aspectByDesign[d.id] ?? 1.4;
        const hIn = wIn / aspect;
        const dSettings = settingsByDesign[d.id] ?? getDefaultHalftoneSettings(d.kind);
        const isCurrent = d.id === activeDesign?.id;

        const fallbackWhiteLayers = d.kind === 'full-color' ? 2 : 4;
        const fallbackBlackLayers =
          d.kind === 'full-color'
            ? dSettings.blackShirtKeyline
              ? 3
              : 2
            : d.kind === 'typographic-graphic'
              ? dSettings.blackShirtKeyline || dSettings.blackShirtTypographicStyle === 'vivid-royal'
                ? 5
                : 4
              : dSettings.blackShirtKeyline
                ? 5
                : 4;

        return {
          design: d,
          widthInches: wIn,
          heightInches: hIn,
          exportWidthPx: Math.round(wIn * 300),
          exportHeightPx: Math.round(hIn * 300),
          settings: dSettings,
          whiteLayersCount:
            isCurrent && whiteResult ? whiteResult.layers.length : fallbackWhiteLayers,
          blackLayersCount:
            isCurrent && blackResult ? blackResult.layers.length : fallbackBlackLayers,
          whiteInkPercent: isCurrent && whiteResult ? whiteResult.metrics.totalInkPercent : null,
          blackInkPercent: isCurrent && blackResult ? blackResult.metrics.totalInkPercent : null,
        };
      }),
    [designs, widthByDesign, aspectByDesign, settingsByDesign, activeDesign?.id, whiteResult, blackResult]
  );

  const workspaceTabs: Array<{
    id: WorkspaceTab;
    label: string;
    mobileLabel: string;
    tip: string;
  }> = [
      {
        id: 'studio',
        label: 'Studio',
        mobileLabel: 'Studio',
        tip: 'Inspect and tune single-garment DTF transfer proofs',
      },
      {
        id: 'mockup',
        label: 'Apparel Mockups',
        mobileLabel: 'Mockups',
        tip: 'Preview artwork on realistic light and dark garments',
      },
      {
        id: 'compare',
        label: 'White vs Black',
        mobileLabel: 'Compare',
        tip: 'Compare white-shirt and black-shirt proofs side by side',
      },
      {
        id: 'loupe',
        label: 'Halftone Loupe',
        mobileLabel: 'Loupe',
        tip: 'Inspect halftone dot spacing and edges at macro zoom',
      },
      {
        id: 'specs',
        label: 'Print Specs',
        mobileLabel: 'Specs',
        tip: 'View 300 DPI print specs and batch export all files',
      },
    ];

  const byokConfigured = isByokConfigured(byokConfig);

  const handleUpdateByokConfig = useCallback((next: ByokAiConfig) => {
    setByokConfig(saveByokConfig(next));
  }, []);

  const handleClearByokKeys = useCallback(() => {
    setByokConfig((curr) => clearByokKeys(curr));
    showToast('Cleared stored API keys');
  }, [showToast]);

  const handleOpenAiSettings = useCallback(() => {
    setMobileDrawer(null);
    setSettingsOpen(true);
    setFocusAiKeySignal((s) => s + 1);
  }, []);

  const prepToolPanel =
    prepInteractive.activeTool && activeDesign ? (
      <PrepToolPopover
        activeDesignId={activeDesign.id}
        tool={prepInteractive.activeTool}
        baseCanvas={prepBaseCanvas}
        rawSourceCanvas={rawSourceCanvas}
        interactive={prepInteractive}
        onPatchInteractive={handlePatchPrepInteractive}
        onSwitchTool={(nextTool) => {
          setLastPickedColor(null);
          setPrepInteractive({
            ...createInitialPrepInteractiveState(),
            activeTool: nextTool,
          });
        }}
        onClose={() => {
          setLastPickedColor(null);
          setPrepInteractive(createInitialPrepInteractiveState());
        }}
        onCommitCanvas={handleCommitPrepCanvas}
        halftoneEnabled={activeSettings.enabled}
        committedNoHalftoneCount={
          (activeDesign.noHalftoneStrokes?.length ?? 0) +
          (activeDesign.noHalftoneColors?.length ?? 0)
        }
        onCommitNoHalftoneStrokes={handleCommitNoHalftoneStrokes}
        onCommitNoHalftoneColor={handleCommitNoHalftoneColor}
        onClearNoHalftoneStrokes={handleClearNoHalftoneStrokes}
        committedManualHalftoneRules={activeDesign.manualHalftoneRules ?? []}
        onCommitManualHalftoneRule={handleCommitManualHalftoneRule}
        onRemoveManualHalftoneRule={handleRemoveManualHalftoneRule}
        onClearManualHalftoneRules={handleClearManualHalftoneRules}
        canUndo={activeHistory.past.length > 0}
        canRedo={activeHistory.future.length > 0}
        onUndo={handleUndoPrep}
        onRedo={handleRedoPrep}
        onNotify={showToast}
        lastPickedColor={lastPickedColor}
        byokConfig={byokConfig}
        isByokConfigured={byokConfigured}
        onOpenAiSettings={handleOpenAiSettings}
      />
    ) : null;

  const leftSidebarProps = {
    designs,
    activeDesignId: activeDesign?.id ?? '',
    onSelectDesign: handleSelectDesign,
    onUploadDesign: handleUploadDesign,
    onDeleteDesign: handleDeleteDesign,
    variation,
    onChangeVariation: handleChangeVariation,
    onChangeDesignKind: handleChangeDesignKind,
    settings: activeSettings,
    onChangeSettings: handleUpdateSettings,
    widthInches: displayWidthInches,
    heightInches: displayHeightInches,
    exportWidthPx: displayExportWidthPx,
    exportHeightPx: displayExportHeightPx,
    onChangeWidthInches: (w: number) => {
      if (!activeDesign) return;
      setLiveWidthInches(null);
      setWidthByDesign((prev) => ({ ...prev, [activeDesign.id]: w }));
    },
    unit,
    activeApparelLabel: activeApparel.label,
    supportsGarmentSizing: activeApparel.supportsSizing,
    chestOffsetInches: activeApparel.chestOffsetInches ?? 0,
    garmentFit,
    garmentSize,
    onChangeGarmentFit: handleChangeGarmentFit,
    onChangeGarmentSize: handleChangeGarmentSize,
    activePrepTool: prepInteractive.activeTool,
    onOpenPrepTool: handleOpenPrepTool,
    canvasBgPreset,
    canvasBgCustomHex,
    onChangeCanvasBg: handleChangeCanvasBg,
    onOpenShirtColors: () => {
      setPrepInteractive(createInitialPrepInteractiveState());
      setWorkspaceTab('mockup');
      setMobileDrawer(null);
    },
    onFlattenToColor: handleFlattenToColor,
    onToggleHardAlpha: (enabled: boolean) => {
      handleUpdateSettings({ hardAlphaDTF: enabled });
      showToast(
        enabled
          ? 'Semi-transparent edge pixels removed (hard 1-bit DTF alpha)'
          : 'Soft anti-aliased edge alpha enabled'
      );
    },
    canUndo: activeHistory.past.length > 0,
    canRedo: activeHistory.future.length > 0,
    onUndo: handleUndoPrep,
    onRedo: handleRedoPrep,
    onDownloadVectorSvg: handleDownloadVectorSvg,
    isByokConfigured: byokConfigured,
  };

  const rightInspectorProps = {
    variation,
    settings: activeSettings,
    onChangeSettings: handleUpdateSettings,
    onResetSettings: handleResetSettings,
    layers: activeResult?.layers ?? [],
    soloLayerId,
    onToggleLayerVisible: handleToggleLayerVisible,
    onChangeLayerOpacity: handleChangeLayerOpacity,
    onToggleSoloLayer: handleToggleSoloLayer,
    onResetLayers: handleResetLayers,
    onDownloadSingleLayer: handleDownloadSingleLayer,
    metrics: activeResult?.metrics ?? null,
    exportingLabel: exportingLabel || (!activeDesign ? 'No artwork loaded' : null),
    onExportPng: () => handleExportVariationPng(variation),
    onExportPsd: () => handleExportVariationPsd(variation),
    onExportBothShirtsZip: () => {
      if (activeDesign) handleExportDesignBundle(activeDesign.id);
    },
    onOpenRipModal: () => setRipModalOpen(true),
    ripHotFolderConnected: ripFolderConnected,
    hasManualHalftones:
      Boolean(activeDesign?.manualHalftoneRules?.length) ||
      Boolean(liveManualHalftoneRules?.length),
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] overflow-hidden transition-colors duration-150">
      {/* Responsive Top Navigation Bar */}
      <header className="h-11 sm:h-12 lg:h-14 px-2 sm:px-4 xl:px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex items-center justify-between gap-1.5 sm:gap-3 xl:gap-6 shrink-0">
        {/* Zone 1: Left Drawer Toggle (< lg) + Single-line Brand Wordmark */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
          {workspaceTab !== 'specs' && (
            <button
              type="button"
              aria-label="Open artwork and print size panel"
              data-tooltip="Open artwork files, shirt variation, and print size controls"
              onClick={() => setMobileDrawer((d) => (d === 'left' ? null : 'left'))}
              className={`lg:hidden h-8 sm:h-9 px-2 md:px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${mobileDrawer === 'left'
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
            >
              <PanelLeft className="w-4 h-4" />
              <span className="hidden md:inline">Artwork</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setWorkspaceTab('studio')}
            data-tooltip="Return to the main DTF Studio canvas"
            aria-label="EZ DTF Studio"
            className="inline-flex items-center gap-1.5 sm:gap-2 shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded-md"
          >
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="h-6 sm:h-7 lg:h-8 w-auto block rounded-[4px] object-contain"
            />
            <span className="font-display text-xs sm:text-sm xl:text-[15px] font-bold tracking-tight whitespace-nowrap leading-none">
              <span className="text-[var(--brand-red)]">E</span>
              <span className="text-[var(--brand-blue)]">Z</span>
              <span className="text-[var(--text-primary)]"> DTF Studio</span>
            </span>
          </button>
        </div>

        {/* Zone 2: Desktop Single-Line Navigation Links (lg+) */}
        <nav className="hidden lg:flex items-center gap-3.5 xl:gap-6 text-xs font-medium">
          {workspaceTabs.map((tab) => {
            const active = workspaceTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setWorkspaceTab(tab.id)}
                data-tooltip={tab.tip}
                className={`h-14 inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${active
                  ? 'border-[#3B82F6] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Inspector Drawer Toggle (< xl) + Primary Export Action + Settings Cogwheel */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {workspaceTab !== 'specs' && (
            <button
              type="button"
              aria-label="Open halftone, layers, and export inspector"
              data-tooltip="Open halftone settings, layer stack, and 300 DPI export dock"
              onClick={() => setMobileDrawer((d) => (d === 'right' ? null : 'right'))}
              className={`xl:hidden h-8 sm:h-9 px-2 md:px-2.5 lg:px-2 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${mobileDrawer === 'right'
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden md:inline lg:hidden">Inspector</span>
            </button>
          )}

          <div className="inline-flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] overflow-hidden shrink-0">
            <button
              type="button"
              disabled={!activeDesign || activeHistory.past.length === 0}
              onClick={handleUndoPrep}
              aria-label="Undo last artwork edit"
              data-tooltip="Undo last artwork edit (Ctrl+Z)"
              className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <div className="w-px h-4 bg-[var(--border-subtle)]" aria-hidden="true" />
            <button
              type="button"
              disabled={!activeDesign || activeHistory.future.length === 0}
              onClick={handleRedoPrep}
              aria-label="Redo artwork edit"
              data-tooltip="Redo artwork edit (Ctrl+Shift+Z)"
              className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-btn-hover)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!activeDesign}
            aria-pressed={beforeAfterCompare && workspaceTab === 'studio'}
            aria-label="Toggle before and after comparison slider"
            data-tooltip={
              beforeAfterCompare && workspaceTab === 'studio'
                ? 'Turn off the before/after comparison slider'
                : 'Compare before and after artwork with an interactive slider in Studio'
            }
            onClick={handleToggleBeforeAfterCompare}
            className={`h-8 sm:h-9 px-2 xl:px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${beforeAfterCompare && workspaceTab === 'studio'
              ? 'bg-[#2563EB] border-[#2563EB] text-white'
              : 'bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
          >
            <SplitSquareHorizontal className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Before / After</span>
          </button>

          <button
            type="button"
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            data-tooltip={
              isFullscreen
                ? 'Exit fullscreen mode (Esc)'
                : 'Maximize workspace to fullscreen (like F11)'
            }
            onClick={handleToggleFullscreen}
            className={`hidden sm:inline-flex h-8 w-8 sm:h-9 sm:w-9 rounded-lg border items-center justify-center transition-colors shrink-0 cursor-pointer ${isFullscreen
              ? 'bg-[#2563EB] border-[#2563EB] text-white'
              : 'bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>

          <button
            type="button"
            disabled={Boolean(exportingLabel) || designs.length === 0}
            onClick={handleExportAllBundle}
            aria-label="Export all designs at 300 DPI"
            data-tooltip="Download a ZIP with 300 DPI PNGs and PSDs for every design"
            className="h-8 sm:h-9 px-2 min-[430px]:px-2.5 xl:px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileArchive className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden min-[430px]:inline xl:hidden">
              {exportingLabel ? 'Exporting...' : 'Export'}
            </span>
            <span className="hidden xl:inline">
              {exportingLabel ? 'Exporting 300 DPI...' : 'Export All 300 DPI'}
            </span>
          </button>

          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAdminModalOpen(true)}
              aria-label="Open admin subscriber manager"
              data-tooltip="Add, activate, or manage active studio subscribers"
              className="h-8 sm:h-9 px-2 xl:px-3 rounded-lg border border-[#3B82F6]/45 bg-[#2563EB]/15 hover:bg-[#2563EB]/25 text-[#60A5FA] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Admin</span>
            </button>
          )}

          <SettingsMenu
            user={user}
            onSignOut={onSignOut}
            onOpenAdminPanel={user.role === 'admin' ? () => setAdminModalOpen(true) : undefined}
            theme={theme}
            onChangeTheme={onChangeTheme}
            unit={unit}
            onChangeUnit={setUnit}
            onNotify={showToast}
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            focusAiKeySignal={focusAiKeySignal}
            byokConfig={byokConfig}
            onChangeByokConfig={handleUpdateByokConfig}
            onClearByokKeys={handleClearByokKeys}
          />
        </div>
      </header>

      {/* Mobile & Portrait Tablet Tab Bar (< lg) — all 5 views visible at once */}
      <nav
        aria-label="Workspace views"
        className="lg:hidden border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] px-1 sm:px-4 shrink-0"
      >
        <div className="grid grid-cols-5 sm:flex sm:items-center sm:gap-1">
          {workspaceTabs.map((tab) => {
            const active = workspaceTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setWorkspaceTab(tab.id)}
                data-tooltip={tab.tip}
                className={`h-9 px-1 sm:px-3 inline-flex items-center justify-center border-b-2 text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${active
                  ? 'border-[#3B82F6] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
              >
                <span className="sm:hidden">{tab.mobileLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Workspace Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {workspaceTab === 'specs' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)]">
                Loading print specifications...
              </div>
            }
          >
            <PrintSpecsView
              summaries={specSummaries}
              unit={unit}
              exportingLabel={exportingLabel}
              onExportDesignFile={handleExportDesignFileFromSpecs}
              onExportDesignBundle={handleExportDesignBundle}
              onExportAllBundle={handleExportAllBundle}
            />
          </Suspense>
        ) : (
          <>
            {/* Docked Left Sidebar on lg+ */}
            <div className="hidden lg:flex h-full shrink-0">
              <LeftSidebar
                {...leftSidebarProps}
                activeToolPanel={mobileDrawer === 'left' ? null : prepToolPanel}
              />
            </div>

            {workspaceTab === 'mockup' ? (
              <MockupPreviewStage
                designName={activeDesign?.name ?? 'Blank Garment'}
                fileSlug={activeDesign?.fileSlug ?? 'blank_garment'}
                whiteResult={whiteResult}
                blackResult={blackResult}
                settings={activeSettings}
                widthInches={activeWidthInches}
                heightInches={activeHeightInches}
                onChangeWidthInches={(w) => {
                  if (!activeDesign) return;
                  setLiveWidthInches(null);
                  setWidthByDesign((prev) => ({ ...prev, [activeDesign.id]: w }));
                }}
                onPreviewWidthInches={setLiveWidthInches}
                unit={unit}
                apparelId={apparelId}
                onChangeApparelId={setApparelId}
                garmentFit={garmentFit}
                garmentSize={garmentSize}
                onChangeGarmentFit={handleChangeGarmentFit}
                onChangeGarmentSize={handleChangeGarmentSize}
                isRendering={isRendering}
                onNotify={showToast}
              />
            ) : (
              <CanvasStage
                workspaceTab={workspaceTab}
                designName={activeDesign?.name ?? 'No Artwork Selected'}
                designKind={activeDesign?.kind ?? 'shaded-illustration'}
                variation={variation}
                surfaceMode={surfaceMode}
                onChangeSurfaceMode={setSurfaceMode}
                settings={activeSettings}
                activeResult={activeResult}
                whiteResult={whiteResult}
                blackResult={blackResult}
                unit={unit}
                isRendering={isRendering}
                onExportVariationPng={handleExportVariationPng}
                onExportVariationPsd={handleExportVariationPsd}
                exportingLabel={exportingLabel}
                canvasBgPreset={canvasBgPreset}
                canvasBgCustomHex={canvasBgCustomHex}
                prepBaseCanvas={prepBaseCanvas}
                rawSourceCanvas={rawSourceCanvas}
                prepInteractive={prepInteractive}
                onPatchPrepInteractive={handlePatchPrepInteractive}
                onPickCanvasColor={setLastPickedColor}
                beforeAfterCompare={beforeAfterCompare}
                onToggleBeforeAfterCompare={handleToggleBeforeAfterCompare}
                initialSourceCanvas={initialSourceCanvas}
                hasCommittedPrepEdits={Boolean(
                  activeDesign?.initialSourceUrl &&
                  activeDesign.initialSourceUrl !== activeDesign.sourceUrl
                )}
              />
            )}

            {/* Docked Right Inspector on xl+ */}
            <div className="hidden xl:flex h-full shrink-0">
              <RightInspector {...rightInspectorProps} />
            </div>

            {/* Responsive Slide-Over Drawers for Mobile & Tablet */}
            {mobileDrawer === 'left' && (
              <div
                className="lg:hidden fixed inset-0 z-40 flex bg-black/55 backdrop-blur-[1px]"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) setMobileDrawer(null);
                }}
              >
                <div className="h-full shadow-2xl">
                  <LeftSidebar
                    {...leftSidebarProps}
                    activeToolPanel={prepToolPanel}
                    onCloseDrawer={() => setMobileDrawer(null)}
                  />
                </div>
              </div>
            )}

            {mobileDrawer === 'right' && (
              <div
                className="xl:hidden fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) setMobileDrawer(null);
                }}
              >
                <div className="h-full shadow-2xl">
                  <RightInspector
                    {...rightInspectorProps}
                    onCloseDrawer={() => setMobileDrawer(null)}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Studio Footer Bar with Legal Links */}
      <footer className="h-7 px-3 sm:px-4 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)] shrink-0">
        <span className="truncate">&copy; {new Date().getFullYear()} EZ DTF Studio</span>
        <nav aria-label="Legal links" className="inline-flex items-center gap-3 shrink-0">
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[var(--text-primary)] hover:underline transition-colors"
          >
            Privacy Policy
          </a>
          <span aria-hidden="true" className="text-[var(--border-strong)]">
            &middot;
          </span>
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[var(--text-primary)] hover:underline transition-colors"
          >
            Terms of Service
          </a>
        </nav>
      </footer>

      {/* Non-blocking Export Confirmation Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-9 left-3 right-3 sm:left-5 sm:right-auto sm:bottom-10 z-50 px-4 py-2.5 rounded-lg bg-[var(--bg-toast)] border border-[#3B82F6]/60 text-xs text-[var(--text-primary)] shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      {/* Startup Resume Prompt */}
      {pendingSavedSession && (
        <ResumeSessionModal
          session={pendingSavedSession}
          onOpenPreviousWork={handleOpenPreviousWork}
          onStartEmpty={handleStartEmptyStudio}
        />
      )}

      {/* Send to RIP Software Modal */}
      <Suspense fallback={null}>
        {ripModalOpen && (
          <RipIntegrationModal
            open={ripModalOpen}
            onClose={() => setRipModalOpen(false)}
            design={activeDesign}
            variation={variation}
            settings={activeSettings}
            widthInches={activeWidthInches}
            heightInches={activeHeightInches}
            hasSemiTransparentPixels={activeResult?.metrics.hasSemiTransparentPixels ?? false}
            layerOverrides={layerOverridesByKey[activeLayerKey] ?? {}}
            profiles={ripProfiles}
            activeProfileId={activeRipProfile?.id ?? activeRipProfileId}
            onSelectProfile={handleSelectRipProfile}
            onUpdateProfile={handleUpdateRipProfile}
            onResetProfilePreset={handleResetRipProfilePreset}
            jobs={ripJobs}
            onJobsChange={setRipJobs}
            onNotify={showToast}
          />
        )}
      </Suspense>

      {/* Admin Subscriber Access Manager Modal */}
      <Suspense fallback={null}>
        {user.role === 'admin' && adminModalOpen && (
          <AdminPanelModal
            currentUser={user}
            onClose={() => setAdminModalOpen(false)}
            onNotify={showToast}
          />
        )}
      </Suspense>

      {/* Global 2-second button hover descriptions */}
      <ButtonHoverTooltip />
    </div>
  );
}
