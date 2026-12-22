export const CHUNK_RELOAD_STORAGE_KEY = 'ynav_chunk_reload_at';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ChunkReloadOptions {
  storage?: StorageLike | null;
  reload?: () => void;
  now?: number;
  cooldownMs?: number;
  isOnline?: boolean;
}

export interface PreloadErrorEventLike {
  payload?: unknown;
  preventDefault?: () => void;
}

export interface EventTargetLike {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /unable to preload css/i,
  /loading (?:css )?chunk\s+\S+\s+failed/i,
];

export const isChunkLoadError = (error: unknown): boolean => {
  if (!error) return false;
  if (typeof error === 'object' && error !== null && 'name' in error && (error as { name?: unknown }).name === 'ChunkLoadError') {
    return true;
  }
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : '';
  if (!message) return false;
  return CHUNK_ERROR_PATTERNS.some(pattern => pattern.test(message));
};

const getDefaultSessionStorage = (): StorageLike | null => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

export const attemptChunkErrorReload = (options: ChunkReloadOptions = {}): boolean => {
  const isOnline = options.isOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  if (!isOnline) return false;

  const storage = options.storage !== undefined ? options.storage : getDefaultSessionStorage();
  if (!storage) return false;

  const now = options.now ?? Date.now();
  const cooldownMs = options.cooldownMs ?? CHUNK_RELOAD_COOLDOWN_MS;

  try {
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (raw !== null) {
      const lastReloadAt = Number(raw);
      if (Number.isFinite(lastReloadAt) && lastReloadAt >= 0 && now >= lastReloadAt && now - lastReloadAt < cooldownMs) {
        return false;
      }
    }
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    return false;
  }

  const reload = options.reload ?? (() => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  });
  reload();
  return true;
};

export const installVitePreloadErrorHandler = (
  target: EventTargetLike | null = typeof window !== 'undefined' ? window : null,
  options: ChunkReloadOptions = {}
): (() => void) => {
  if (!target) return () => {};

  const handlePreloadError = (event: Event) => {
    const didReload = attemptChunkErrorReload(options);
    if (didReload) {
      const preloadEvent = event as PreloadErrorEventLike;
      if (typeof preloadEvent.preventDefault === 'function') {
        preloadEvent.preventDefault();
      }
    }
  };

  target.addEventListener('vite:preloadError', handlePreloadError);
  return () => {
    target.removeEventListener('vite:preloadError', handlePreloadError);
  };
};
