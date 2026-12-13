import {
  createDefaultRipProfiles,
  DEFAULT_RIP_FILENAME_TEMPLATE,
  type RipJobRecord,
  type RipOutputFormat,
  type RipProfile,
  type RipSoftwareId,
} from './ripTypes';

const RIP_PROFILES_STORAGE_KEY = 'ezdtf_rip_profiles';
const RIP_ACTIVE_PROFILE_STORAGE_KEY = 'ezdtf_rip_active_profile';
const RIP_JOB_HISTORY_STORAGE_KEY = 'ezdtf_rip_job_history';
const MAX_RIP_JOB_HISTORY = 30;

const HANDLE_DB_NAME = 'ez-dtf-rip-handles';
const HANDLE_DB_VERSION = 1;
const HANDLE_STORE_NAME = 'ez-dtf-rip-handles';

const VALID_SOFTWARE_IDS = new Set<RipSoftwareId>([
  'cadlink',
  'acrorip',
  'maintop',
  'printexp',
  'flexi',
  'onyx',
  'custom',
]);

const VALID_FORMATS = new Set<RipOutputFormat>([
  'png',
  'tiff-rgba',
  'tiff-spot-white',
  'psd',
]);

interface DirectoryPickerHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !('localStorage' in window)) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function normalizeDpi(value: unknown): 300 | 360 | 600 {
  if (value === 360 || value === 600) return value;
  return 300;
}

function sanitizeProfile(raw: unknown): RipProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<RipProfile>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;

  const software: RipSoftwareId =
    typeof obj.software === 'string' && VALID_SOFTWARE_IDS.has(obj.software as RipSoftwareId)
      ? (obj.software as RipSoftwareId)
      : 'custom';

  const format: RipOutputFormat =
    typeof obj.format === 'string' && VALID_FORMATS.has(obj.format as RipOutputFormat)
      ? (obj.format as RipOutputFormat)
      : 'png';

  return {
    id: obj.id.trim(),
    name: obj.name.trim(),
    software,
    format,
    dpi: normalizeDpi(obj.dpi),
    mirrorHorizontal: Boolean(obj.mirrorHorizontal),
    whiteChokePx: Math.round(clampNumber(obj.whiteChokePx, 0, 4, 1)),
    whiteDensityPct: Math.round(clampNumber(obj.whiteDensityPct, 10, 100, 100)),
    spotChannelName:
      typeof obj.spotChannelName === 'string' && obj.spotChannelName.trim()
        ? obj.spotChannelName.trim().slice(0, 32)
        : 'W1',
    includeSidecarTicket: Boolean(obj.includeSidecarTicket),
    copies: Math.round(clampNumber(obj.copies, 1, 99, 1)),
    filenameTemplate:
      typeof obj.filenameTemplate === 'string' && obj.filenameTemplate.trim()
        ? obj.filenameTemplate.trim()
        : DEFAULT_RIP_FILENAME_TEMPLATE,
    linkedFolderName:
      typeof obj.linkedFolderName === 'string' && obj.linkedFolderName.trim()
        ? obj.linkedFolderName.trim()
        : undefined,
  };
}

export function loadRipProfiles(): RipProfile[] {
  const defaults = createDefaultRipProfiles();
  const storage = getSafeLocalStorage();
  if (!storage) return defaults;

  try {
    const raw = storage.getItem(RIP_PROFILES_STORAGE_KEY);
    if (!raw) return defaults;

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;

    const sanitized: RipProfile[] = [];
    const seenIds = new Set<string>();
    for (const item of parsed) {
      const profile = sanitizeProfile(item);
      if (profile && !seenIds.has(profile.id)) {
        seenIds.add(profile.id);
        sanitized.push(profile);
      }
    }

    if (sanitized.length === 0) return defaults;

    for (const preset of defaults) {
      if (!seenIds.has(preset.id)) {
        sanitized.push(preset);
      }
    }

    return sanitized;
  } catch {
    return defaults;
  }
}

export function saveRipProfiles(profiles: RipProfile[]): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;

  try {
    storage.setItem(RIP_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Graceful degradation if storage is blocked or full
  }
}

export function loadActiveRipProfileId(): string {
  const defaults = createDefaultRipProfiles();
  const fallbackId = defaults[0]?.id ?? 'cadlink';
  const storage = getSafeLocalStorage();
  if (!storage) return fallbackId;

  try {
    const stored = storage.getItem(RIP_ACTIVE_PROFILE_STORAGE_KEY);
    if (stored && stored.trim()) {
      return stored.trim();
    }
  } catch {
    // ignore
  }
  return fallbackId;
}

export function saveActiveRipProfileId(id: string): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;

  try {
    storage.setItem(RIP_ACTIVE_PROFILE_STORAGE_KEY, id);
  } catch {
    // ignore
  }
}

function isValidRipJobRecord(raw: unknown): raw is RipJobRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Partial<RipJobRecord>;
  return (
    typeof r.id === 'string' &&
    typeof r.timestamp === 'number' &&
    typeof r.designName === 'string' &&
    (r.variation === 'white' || r.variation === 'black') &&
    typeof r.widthInches === 'number' &&
    typeof r.heightInches === 'number' &&
    typeof r.dpi === 'number' &&
    typeof r.copies === 'number' &&
    typeof r.format === 'string' &&
    VALID_FORMATS.has(r.format as RipOutputFormat) &&
    typeof r.profileId === 'string' &&
    typeof r.profileName === 'string' &&
    typeof r.filename === 'string' &&
    (r.delivery === 'hot-folder' || r.delivery === 'download') &&
    (r.status === 'sent' || r.status === 'failed')
  );
}

export function loadRipJobHistory(): RipJobRecord[] {
  const storage = getSafeLocalStorage();
  if (!storage) return [];

  try {
    const raw = storage.getItem(RIP_JOB_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidRipJobRecord).slice(0, MAX_RIP_JOB_HISTORY);
  } catch {
    return [];
  }
}

export function appendRipJobRecord(record: RipJobRecord): RipJobRecord[] {
  const existing = loadRipJobHistory();
  const next = [record, ...existing.filter((item) => item.id !== record.id)].slice(
    0,
    MAX_RIP_JOB_HISTORY
  );
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(RIP_JOB_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function clearRipJobHistory(): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;

  try {
    storage.removeItem(RIP_JOB_HISTORY_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isHotFolderSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function openHandlesDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
        resolve(null);
        return;
      }
      const req = window.indexedDB.open(HANDLE_DB_NAME, HANDLE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
          db.createObjectStore(HANDLE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveHotFolderHandle(
  profileId: string,
  handle: FileSystemDirectoryHandle
): Promise<void> {
  const db = await openHandlesDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).put(handle, profileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to store folder handle'));
      tx.onabort = () => reject(tx.error ?? new Error('Folder handle transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export async function pickRipHotFolder(profileId: string): Promise<{ name: string } | null> {
  if (!isHotFolderSupported() || !profileId) return null;

  const win = window as WindowWithDirectoryPicker;
  if (typeof win.showDirectoryPicker !== 'function') return null;

  try {
    const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
    await saveHotFolderHandle(profileId, handle);
    return { name: handle.name };
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err && typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'AbortError')
    ) {
      return null;
    }
    throw err;
  }
}

export async function getRipHotFolderHandle(
  profileId: string
): Promise<FileSystemDirectoryHandle | null> {
  if (!profileId || typeof window === 'undefined') return null;

  const db = await openHandlesDb();
  if (!db) return null;

  try {
    return await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLE_STORE_NAME).get(profileId);
      req.onsuccess = () => {
        const result = req.result;
        if (result && typeof result === 'object' && 'getFileHandle' in result) {
          resolve(result as FileSystemDirectoryHandle);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function verifyFolderPermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded = false
): Promise<boolean> {
  if (!handle || typeof window === 'undefined') return false;

  const permHandle = handle as DirectoryPickerHandle;
  try {
    if (typeof permHandle.queryPermission === 'function') {
      const state = await permHandle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return true;
      if (requestIfNeeded && typeof permHandle.requestPermission === 'function') {
        const requested = await permHandle.requestPermission({ mode: 'readwrite' });
        return requested === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeHotFolderFilename(filename: string): string {
  const leaf = filename.split(/[/\\]+/).pop() ?? filename;
  const cleaned = leaf
    .replace(/\.\.+/g, '_')
    .replace(/[\x00-\x1f<>:"|?*]/g, '_')
    .trim();
  if (!cleaned) {
    throw new Error('Invalid RIP output filename.');
  }
  return cleaned;
}

export async function writeFileToHotFolder(
  handle: FileSystemDirectoryHandle,
  filename: string,
  blob: Blob
): Promise<void> {
  const safeFilename = sanitizeHotFolderFilename(filename);
  const fileHandle = await handle.getFileHandle(safeFilename, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {
      // ignore abort cleanup failure
    }
    throw err;
  }
}

export async function clearRipHotFolder(profileId: string): Promise<void> {
  if (!profileId || typeof window === 'undefined') return;

  const db = await openHandlesDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).delete(profileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // ignore
  } finally {
    db.close();
  }
}
