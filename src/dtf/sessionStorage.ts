import type { ApparelType } from './apparelCatalog';
import type {
  CanvasBgPreset,
  DesignAsset,
  DesignKind,
  EraserStroke,
  GarmentFit,
  GarmentSize,
  GarmentVariation,
  HalftoneSettings,
  LayerOverride,
  ManualHalftoneRule,
  NoHalftoneColorRule,
  SurfacePreviewMode,
  WorkspaceTab,
} from './types';

const DB_NAME = 'ez-dtf-studio-db';
const DB_VERSION = 2;
const STORE_NAME = 'sessions';
const LEGACY_SESSION_KEY = 'last-session';

function getSessionKey(userId: string): string {
  return `session:${userId}`;
}

export interface PersistedDesignAsset {
  id: string;
  name: string;
  shortName: string;
  fileSlug: string;
  kind: DesignKind;
  defaultWidthInches: number;
  notes: string;
  isCustomUpload?: boolean;
  preserveExactCanvas?: boolean;
  preserveOpaqueBackground?: boolean;
  vectorSvg?: string;
  noHalftoneStrokes?: EraserStroke[];
  noHalftoneColors?: NoHalftoneColorRule[];
  manualHalftoneRules?: ManualHalftoneRule[];
  sourceBlob: Blob;
  initialSourceBlob?: Blob;
}

export interface PersistedStudioSession {
  version: 2;
  userId: string;
  savedAt: number;
  designs: PersistedDesignAsset[];
  activeDesignId: string;
  variation: GarmentVariation;
  workspaceTab: WorkspaceTab;
  surfaceMode: SurfacePreviewMode;
  apparelId: ApparelType;
  canvasBgPreset: CanvasBgPreset;
  canvasBgCustomHex: string;
  settingsByDesign: Record<string, HalftoneSettings>;
  widthByDesign: Record<string, number>;
  aspectByDesign: Record<string, number>;
  garmentSpecByDesign: Record<string, { fit: GarmentFit; size: GarmentSize }>;
  layerOverridesByKey: Record<string, Record<string, LayerOverride>>;
}

export interface SaveStudioSessionParams {
  designs: DesignAsset[];
  activeDesignId: string;
  variation: GarmentVariation;
  workspaceTab: WorkspaceTab;
  surfaceMode: SurfacePreviewMode;
  apparelId: ApparelType;
  canvasBgPreset: CanvasBgPreset;
  canvasBgCustomHex: string;
  settingsByDesign: Record<string, HalftoneSettings>;
  widthByDesign: Record<string, number>;
  aspectByDesign: Record<string, number>;
  garmentSpecByDesign: Record<string, { fit: GarmentFit; size: GarmentSize }>;
  layerOverridesByKey: Record<string, Record<string, LayerOverride>>;
}

function openSessionDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
        resolve(null);
        return;
      }
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        } else {
          // Purge legacy unowned 'last-session' key so guest drafts never leak across accounts
          const tx = req.transaction;
          if (tx) {
            try {
              tx.objectStore(STORE_NAME).delete(LEGACY_SESSION_KEY);
            } catch {
              // ignore cleanup errors
            }
          }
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

async function fetchUrlAsBlob(url: string): Promise<Blob | null> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    return await resp.blob();
  } catch {
    return null;
  }
}

export async function saveStudioSession(
  userId: string,
  params: SaveStudioSessionParams
): Promise<void> {
  if (!userId) return;
  try {
    const persistedDesigns: PersistedDesignAsset[] = [];

    for (const d of params.designs) {
      const sourceBlob = await fetchUrlAsBlob(d.sourceUrl);
      if (!sourceBlob) continue;

      let initialSourceBlob: Blob | undefined;
      if (d.initialSourceUrl && d.initialSourceUrl !== d.sourceUrl) {
        const fetchedInitial = await fetchUrlAsBlob(d.initialSourceUrl);
        if (fetchedInitial) {
          initialSourceBlob = fetchedInitial;
        }
      }

      persistedDesigns.push({
        id: d.id,
        name: d.name,
        shortName: d.shortName,
        fileSlug: d.fileSlug,
        kind: d.kind,
        defaultWidthInches: d.defaultWidthInches,
        notes: d.notes,
        isCustomUpload: d.isCustomUpload,
        preserveExactCanvas: d.preserveExactCanvas,
        preserveOpaqueBackground: d.preserveOpaqueBackground,
        vectorSvg: d.vectorSvg,
        noHalftoneStrokes: d.noHalftoneStrokes,
        noHalftoneColors: d.noHalftoneColors,
        manualHalftoneRules: d.manualHalftoneRules,
        sourceBlob,
        initialSourceBlob,
      });
    }

    if (persistedDesigns.length === 0) return;

    const db = await openSessionDb();
    if (!db) return;

    const payload: PersistedStudioSession = {
      version: 2,
      userId,
      savedAt: Date.now(),
      designs: persistedDesigns,
      activeDesignId: params.activeDesignId,
      variation: params.variation,
      workspaceTab: params.workspaceTab,
      surfaceMode: params.surfaceMode,
      apparelId: params.apparelId,
      canvasBgPreset: params.canvasBgPreset,
      canvasBgCustomHex: params.canvasBgCustomHex,
      settingsByDesign: params.settingsByDesign,
      widthByDesign: params.widthByDesign,
      aspectByDesign: params.aspectByDesign,
      garmentSpecByDesign: params.garmentSpecByDesign,
      layerOverridesByKey: params.layerOverridesByKey,
    };

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(payload, getSessionKey(userId));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Ignore storage failures in restricted environments
  }
}

export async function loadStudioSession(userId: string): Promise<PersistedStudioSession | null> {
  if (!userId) return null;
  try {
    const db = await openSessionDb();
    if (!db) return null;

    return await new Promise<PersistedStudioSession | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(getSessionKey(userId));
        req.onsuccess = () => {
          const record = req.result as PersistedStudioSession | undefined;
          db.close();
          if (
            record &&
            record.version === 2 &&
            record.userId === userId &&
            Array.isArray(record.designs) &&
            record.designs.length > 0
          ) {
            resolve(record);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
        tx.onabort = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

export async function clearStudioSession(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const db = await openSessionDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(getSessionKey(userId));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Ignore storage failures
  }
}

export function rehydratePersistedDesigns(persisted: PersistedDesignAsset[]): {
  designs: DesignAsset[];
  createdBlobUrls: string[];
} {
  const createdBlobUrls: string[] = [];
  const designs: DesignAsset[] = persisted.map((item) => {
    const sourceUrl = URL.createObjectURL(item.sourceBlob);
    createdBlobUrls.push(sourceUrl);

    let initialSourceUrl = sourceUrl;
    if (item.initialSourceBlob) {
      initialSourceUrl = URL.createObjectURL(item.initialSourceBlob);
      createdBlobUrls.push(initialSourceUrl);
    }

    return {
      id: item.id,
      name: item.name,
      shortName: item.shortName,
      fileSlug: item.fileSlug,
      sourceUrl,
      initialSourceUrl,
      kind: item.kind,
      defaultWidthInches: item.defaultWidthInches,
      notes: item.notes,
      isCustomUpload: item.isCustomUpload,
      preserveExactCanvas: item.preserveExactCanvas,
      preserveOpaqueBackground: item.preserveOpaqueBackground,
      vectorSvg: item.vectorSvg,
      noHalftoneStrokes: item.noHalftoneStrokes,
      noHalftoneColors: item.noHalftoneColors,
      manualHalftoneRules: item.manualHalftoneRules,
    };
  });

  return { designs, createdBlobUrls };
}
