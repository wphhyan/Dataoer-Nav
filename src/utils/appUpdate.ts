export const APP_UPDATE_EVENT = 'ynav:app-update-available';
export const APP_UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
export const APP_UPDATE_MIN_CHECK_GAP_MS = 5 * 60 * 1000;
export const APP_UPDATE_FETCH_TIMEOUT_MS = 8_000;
export const APP_UPDATE_SW_WAIT_TIMEOUT_MS = 1_500;

const ENTRY_SCRIPT_SRC_RE = /^\/assets\/index-[^/?#]+\.js$/;
const SCRIPT_TAG_RE = /<script\b[^>]*>/gi;
const MODULE_TYPE_RE = /\btype\s*=\s*["']module["']/i;
const SRC_ATTR_RE = /\bsrc\s*=\s*["']([^"']+)["']/i;

export interface ServiceWorkerRegistrationLike {
  waiting: { postMessage(message: unknown): void } | null;
  installing: { state: string; addEventListener(type: string, listener: () => void): void } | null;
  addEventListener(type: string, listener: () => void): void;
  update?(): Promise<void>;
}

export interface ServiceWorkerContainerLike {
  controller: unknown;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface CheckEntryBuildOptions {
  currentEntryPath: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ApplyAppUpdateOptions {
  waitingWorker?: { postMessage(message: unknown): void } | null;
  serviceWorker?: ServiceWorkerContainerLike | null;
  reload?: () => void;
  waitTimeoutMs?: number;
}

let activeRegistration: ServiceWorkerRegistrationLike | null = null;
let updateListeners = new Set<(source: 'sw' | 'entry') => void>();

export const extractEntryScriptPath = (html: string): string | null => {
  if (!html) return null;
  const tags = html.match(SCRIPT_TAG_RE);
  if (!tags) return null;
  for (const tag of tags) {
    if (!MODULE_TYPE_RE.test(tag)) continue;
    const match = tag.match(SRC_ATTR_RE);
    if (!match) continue;
    const raw = match[1].trim();
    const pathOnly = raw.split(/[?#]/)[0];
    if (ENTRY_SCRIPT_SRC_RE.test(pathOnly)) {
      return pathOnly;
    }
  }
  return null;
};

export const getCurrentEntryScriptPath = (doc: Document | null = typeof document !== 'undefined' ? document : null): string | null => {
  if (!doc) return null;
  const scripts = doc.querySelectorAll('script[type="module"][src]');
  for (const script of scripts) {
    const raw = script.getAttribute('src') || '';
    const pathOnly = raw.trim().split(/[?#]/)[0];
    if (ENTRY_SCRIPT_SRC_RE.test(pathOnly)) {
      return pathOnly;
    }
  }
  return null;
};

export const checkForNewEntryBuild = async (options: CheckEntryBuildOptions): Promise<boolean> => {
  const { currentEntryPath, timeoutMs = APP_UPDATE_FETCH_TIMEOUT_MS } = options;
  if (!ENTRY_SCRIPT_SRC_RE.test(currentEntryPath)) return false;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl('/', {
      headers: { Accept: 'text/html' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('text/html')) return false;
    const html = await response.text();
    const latestEntryPath = extractEntryScriptPath(html);
    if (!latestEntryPath) return false;
    return latestEntryPath !== currentEntryPath;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

export const notifyAppUpdateAvailable = (source: 'sw' | 'entry' = 'sw'): void => {
  updateListeners.forEach(listener => listener(source));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APP_UPDATE_EVENT, { detail: { source } }));
  }
};

export const bindServiceWorkerUpdates = (
  registration: ServiceWorkerRegistrationLike,
  serviceWorker: ServiceWorkerContainerLike | null = typeof navigator !== 'undefined' ? navigator.serviceWorker : null
): void => {
  activeRegistration = registration;
  if (registration.waiting && serviceWorker?.controller) {
    notifyAppUpdateAvailable('sw');
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && serviceWorker?.controller) {
        notifyAppUpdateAvailable('sw');
      }
    });
  });
};

export const applyAppUpdate = async (options: ApplyAppUpdateOptions = {}): Promise<void> => {
  const reload = options.reload ?? (() => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  });
  const waitingWorker = options.waitingWorker !== undefined
    ? options.waitingWorker
    : activeRegistration?.waiting ?? null;
  const serviceWorker = options.serviceWorker !== undefined
    ? options.serviceWorker
    : (typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null);
  const waitTimeoutMs = options.waitTimeoutMs ?? APP_UPDATE_SW_WAIT_TIMEOUT_MS;

  if (!waitingWorker || !serviceWorker) {
    reload();
    return;
  }

  let settled = false;
  await new Promise<void>((resolve) => {
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      serviceWorker.removeEventListener('controllerchange', finish);
      resolve();
    };
    const timer = setTimeout(finish, waitTimeoutMs);
    serviceWorker.addEventListener('controllerchange', finish);
    try {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      finish();
    }
  });

  reload();
};

export const subscribeAppUpdate = (onUpdate: (source: 'sw' | 'entry') => void): (() => void) => {
  updateListeners.add(onUpdate);
  if (typeof window !== 'undefined') {
    const handleCustomEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: 'sw' | 'entry' }>).detail;
      onUpdate(detail?.source === 'entry' ? 'entry' : 'sw');
    };
    window.addEventListener(APP_UPDATE_EVENT, handleCustomEvent);
    return () => {
      updateListeners.delete(onUpdate);
      window.removeEventListener(APP_UPDATE_EVENT, handleCustomEvent);
    };
  }
  return () => {
    updateListeners.delete(onUpdate);
  };
};

export const startAppUpdateMonitor = (
  onUpdate: (source: 'sw' | 'entry') => void
): (() => void) => {
  const unsubscribe = subscribeAppUpdate(onUpdate);

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return unsubscribe;
  }

  const currentEntryPath = getCurrentEntryScriptPath(document);
  let lastCheckAt = Date.now();
  let checking = false;

  const hasExistingController = Boolean(
    'serviceWorker' in navigator && navigator.serviceWorker.controller
  );

  const handleControllerChange = () => {
    if (hasExistingController) {
      onUpdate('sw');
    }
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    if (activeRegistration?.waiting && navigator.serviceWorker.controller) {
      onUpdate('sw');
    }
  }

  const runCheck = () => {
    if (checking || document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    if (now - lastCheckAt < APP_UPDATE_MIN_CHECK_GAP_MS) return;
    lastCheckAt = now;

    if (activeRegistration?.update) {
      void activeRegistration.update().catch(() => undefined);
    }

    if (!currentEntryPath) return;
    checking = true;
    void checkForNewEntryBuild({ currentEntryPath })
      .then((hasUpdate) => {
        if (hasUpdate) {
          onUpdate('entry');
        }
      })
      .finally(() => {
        checking = false;
      });
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      runCheck();
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  const intervalId = currentEntryPath
    ? window.setInterval(runCheck, APP_UPDATE_CHECK_INTERVAL_MS)
    : null;

  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (intervalId !== null) {
      window.clearInterval(intervalId);
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    }
  };
};
