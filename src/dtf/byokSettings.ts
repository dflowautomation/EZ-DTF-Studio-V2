export type ByokProvider = 'gemini' | 'openrouter';
export type ByokStorageMode = 'session' | 'local';

export interface ByokAiConfig {
  provider: ByokProvider;
  keys: {
    gemini: string;
    openrouter: string;
  };
  models: {
    gemini: string;
    openrouter: string;
  };
  storageMode: ByokStorageMode;
}

export const BYOK_PREFS_STORAGE_KEY = 'ezdtf_byok_prefs';
export const BYOK_KEYS_STORAGE_KEY = 'ezdtf_byok_keys';

export const DEFAULT_BYOK_MODELS: Record<ByokProvider, string> = {
  gemini: 'gemini-2.5-flash-image',
  openrouter: 'google/gemini-2.5-flash-image',
};

export const BYOK_MODEL_PRESETS: Record<
  ByokProvider,
  Array<{ id: string; label: string }>
> = {
  gemini: [
    { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Default)' },
    { id: 'gemini-3.1-flash-image-preview', label: 'Gemini 3.1 Flash Image (2K/4K)' },
    { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image (High Text)' },
    { id: 'gemini-nano-banana-3', label: 'Gemini Nano Banana 3' },
  ],
  openrouter: [
    { id: 'google/gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Default)' },
    { id: 'google/gemini-3.1-flash-lite-image', label: 'Gemini 3.1 Flash Lite Image' },
    { id: 'google/gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image' },
    { id: 'google/gemini-3-pro-image', label: 'Gemini 3 Pro Image' },
    { id: 'openai/gpt-5.4-image-2', label: 'GPT-5.4 Image 2' },
  ],
};

export function createDefaultByokConfig(): ByokAiConfig {
  return {
    provider: 'gemini',
    keys: { gemini: '', openrouter: '' },
    models: {
      gemini: DEFAULT_BYOK_MODELS.gemini,
      openrouter: DEFAULT_BYOK_MODELS.openrouter,
    },
    storageMode: 'session',
  };
}

/** Strips whitespace and control chars/newlines to prevent header injection. */
export function sanitizeApiKey(raw: string): string {
  return raw.replace(/[\r\n\x00-\x1f\x7f]/g, '').trim();
}

export function validateModelId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed || trimmed.includes('..')) return false;
  return /^[a-zA-Z0-9._:/-]{1,120}$/.test(trimmed);
}

export function detectKeyProviderMismatch(
  provider: ByokProvider,
  rawKey: string
): string | null {
  const key = sanitizeApiKey(rawKey);
  if (!key) return null;
  if (provider === 'gemini' && /^sk-or-/i.test(key)) {
    return 'This looks like an OpenRouter key (sk-or-...). Switch provider to OpenRouter or paste a Google AI Studio key.';
  }
  if (provider === 'openrouter' && /^AIza[0-9A-Za-z_-]{10,}/.test(key)) {
    return 'This looks like a Google Gemini key (AIza...). Switch provider to Google Gemini or paste an OpenRouter key.';
  }
  return null;
}

/** Scrubs API keys and Bearer tokens from any string shown in UI or console. */
export function redactSecrets(text: string, activeKey?: string): string {
  let out = text || '';
  if (activeKey && activeKey.length >= 6) {
    out = out.split(activeKey).join('[REDACTED_KEY]');
    try {
      const enc = encodeURIComponent(activeKey);
      if (enc && enc !== activeKey) {
        out = out.split(enc).join('[REDACTED_KEY]');
      }
    } catch {
      // ignore
    }
  }
  out = out
    .replace(/Bearer\s+[A-Za-z0-9._:/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/sk-or-v1-[A-Za-z0-9_-]+/g, '[REDACTED_OR_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_GEMINI_KEY]');
  return out;
}

function safeReadStorage(store: Storage | undefined, key: string): string | null {
  try {
    return store ? store.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(store: Storage | undefined, key: string, value: string): void {
  try {
    store?.setItem(key, value);
  } catch {
    // Graceful degradation when storage is blocked or quota-full
  }
}

function safeRemoveStorage(store: Storage | undefined, key: string): void {
  try {
    store?.removeItem(key);
  } catch {
    // ignore
  }
}

export function getActiveByokKey(config: ByokAiConfig): string {
  return sanitizeApiKey(config.keys[config.provider] || '');
}

export function getActiveByokModel(config: ByokAiConfig): string {
  const chosen = (config.models[config.provider] || '').trim();
  return validateModelId(chosen) ? chosen : DEFAULT_BYOK_MODELS[config.provider];
}

export function isByokConfigured(config: ByokAiConfig): boolean {
  return getActiveByokKey(config).length > 0;
}

export function loadByokConfig(): ByokAiConfig {
  const base = createDefaultByokConfig();
  if (typeof window === 'undefined') return base;

  const prefsRaw = safeReadStorage(window.localStorage, BYOK_PREFS_STORAGE_KEY);
  if (prefsRaw) {
    try {
      const parsed = JSON.parse(prefsRaw) as Partial<ByokAiConfig>;
      if (parsed.provider === 'gemini' || parsed.provider === 'openrouter') {
        base.provider = parsed.provider;
      }
      if (parsed.storageMode === 'session' || parsed.storageMode === 'local') {
        base.storageMode = parsed.storageMode;
      }
      if (parsed.models) {
        if (typeof parsed.models.gemini === 'string' && validateModelId(parsed.models.gemini)) {
          base.models.gemini = parsed.models.gemini.trim();
        }
        if (
          typeof parsed.models.openrouter === 'string' &&
          validateModelId(parsed.models.openrouter)
        ) {
          base.models.openrouter = parsed.models.openrouter.trim();
        }
      }
    } catch {
      // ignore corrupted prefs
    }
  }

  const primaryStore = base.storageMode === 'local' ? window.localStorage : window.sessionStorage;
  const fallbackStore = base.storageMode === 'local' ? window.sessionStorage : window.localStorage;
  const keysRaw =
    safeReadStorage(primaryStore, BYOK_KEYS_STORAGE_KEY) ??
    safeReadStorage(fallbackStore, BYOK_KEYS_STORAGE_KEY);

  if (keysRaw) {
    try {
      const parsedKeys = JSON.parse(keysRaw) as Partial<ByokAiConfig['keys']>;
      if (typeof parsedKeys.gemini === 'string') {
        base.keys.gemini = sanitizeApiKey(parsedKeys.gemini);
      }
      if (typeof parsedKeys.openrouter === 'string') {
        base.keys.openrouter = sanitizeApiKey(parsedKeys.openrouter);
      }
    } catch {
      // ignore corrupted keys
    }
  }

  return base;
}

export function saveByokConfig(next: ByokAiConfig): ByokAiConfig {
  const cleaned: ByokAiConfig = {
    provider: next.provider === 'openrouter' ? 'openrouter' : 'gemini',
    storageMode: next.storageMode === 'local' ? 'local' : 'session',
    keys: {
      gemini: sanitizeApiKey(next.keys.gemini || ''),
      openrouter: sanitizeApiKey(next.keys.openrouter || ''),
    },
    models: {
      gemini: validateModelId(next.models.gemini || '')
        ? next.models.gemini.trim()
        : DEFAULT_BYOK_MODELS.gemini,
      openrouter: validateModelId(next.models.openrouter || '')
        ? next.models.openrouter.trim()
        : DEFAULT_BYOK_MODELS.openrouter,
    },
  };

  if (typeof window === 'undefined') return cleaned;

  safeWriteStorage(
    window.localStorage,
    BYOK_PREFS_STORAGE_KEY,
    JSON.stringify({
      provider: cleaned.provider,
      models: cleaned.models,
      storageMode: cleaned.storageMode,
    })
  );

  const hasAnyKey = Boolean(cleaned.keys.gemini || cleaned.keys.openrouter);
  const targetStore = cleaned.storageMode === 'local' ? window.localStorage : window.sessionStorage;
  const staleStore = cleaned.storageMode === 'local' ? window.sessionStorage : window.localStorage;

  safeRemoveStorage(staleStore, BYOK_KEYS_STORAGE_KEY);
  if (hasAnyKey) {
    safeWriteStorage(targetStore, BYOK_KEYS_STORAGE_KEY, JSON.stringify(cleaned.keys));
  } else {
    safeRemoveStorage(targetStore, BYOK_KEYS_STORAGE_KEY);
  }

  return cleaned;
}

export function clearByokKeys(current: ByokAiConfig): ByokAiConfig {
  const cleared: ByokAiConfig = {
    ...current,
    keys: { gemini: '', openrouter: '' },
  };
  if (typeof window !== 'undefined') {
    safeRemoveStorage(window.sessionStorage, BYOK_KEYS_STORAGE_KEY);
    safeRemoveStorage(window.localStorage, BYOK_KEYS_STORAGE_KEY);
  }
  return cleared;
}

