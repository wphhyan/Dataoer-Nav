const readStorage = (storage: Storage | undefined, key: string): string | null => {
    if (!storage) return null;
    try {
        return storage.getItem(key);
    } catch (error) {
        console.warn(`[Storage] Failed to read key "${key}"`, error);
        return null;
    }
};

const writeStorage = (storage: Storage | undefined, key: string, value: string): boolean => {
    if (!storage) return false;
    try {
        storage.setItem(key, value);
        return true;
    } catch (error) {
        console.warn(`[Storage] Failed to write key "${key}"`, error);
        return false;
    }
};

const deleteStorage = (storage: Storage | undefined, key: string): boolean => {
    if (!storage) return false;
    try {
        storage.removeItem(key);
        return true;
    } catch (error) {
        console.warn(`[Storage] Failed to remove key "${key}"`, error);
        return false;
    }
};

const getLocalStorageSafe = (): Storage | undefined => (
    typeof window !== 'undefined' ? window.localStorage : undefined
);

const getSessionStorageSafe = (): Storage | undefined => (
    typeof window !== 'undefined' ? window.sessionStorage : undefined
);

export function safeGetStorage(key: string): string | null {
    return readStorage(getLocalStorageSafe(), key);
}

export function safeSetStorage(key: string, value: string): boolean {
    return writeStorage(getLocalStorageSafe(), key, value);
}

export function safeRemoveStorage(key: string): boolean {
    return deleteStorage(getLocalStorageSafe(), key);
}

export function safeGetJsonStorage<T>(key: string, fallback: T): T {
    const raw = safeGetStorage(key);
    if (!raw) return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

export function safeSetJsonStorage(key: string, value: unknown): boolean {
    try {
        return safeSetStorage(key, JSON.stringify(value));
    } catch (error) {
        console.warn(`[Storage] Failed to serialize key "${key}"`, error);
        return false;
    }
}

export function safeGetSession(key: string): string | null {
    return readStorage(getSessionStorageSafe(), key);
}

export function safeSetSession(key: string, value: string): boolean {
    return writeStorage(getSessionStorageSafe(), key, value);
}

export function safeRemoveSession(key: string): boolean {
    return deleteStorage(getSessionStorageSafe(), key);
}

export interface LocalStorageUsage {
    appBytes: number;
    totalBytes: number;
    quotaBytes: number;
    ratio: number;
    itemCount: number;
    level: 'ok' | 'warning' | 'critical';
}

export const DEFAULT_LOCAL_STORAGE_QUOTA_BYTES = 5 * 1024 * 1024;

export function estimateLocalStorageUsage(
    storage: Storage | undefined = getLocalStorageSafe(),
    quotaBytes: number = DEFAULT_LOCAL_STORAGE_QUOTA_BYTES,
    appPrefix = 'ynav_'
): LocalStorageUsage {
    if (!storage) {
        return { appBytes: 0, totalBytes: 0, quotaBytes, ratio: 0, itemCount: 0, level: 'ok' };
    }
    let appBytes = 0;
    let totalBytes = 0;
    let itemCount = 0;
    try {
        for (let i = 0; i < storage.length; i += 1) {
            const key = storage.key(i);
            if (!key) continue;
            const value = storage.getItem(key) ?? '';
            // localStorage quota is measured in UTF-16 code units (2 bytes per char).
            const bytes = (key.length + value.length) * 2;
            totalBytes += bytes;
            if (key.startsWith(appPrefix)) {
                appBytes += bytes;
                itemCount += 1;
            }
        }
    } catch {
        return { appBytes: 0, totalBytes: 0, quotaBytes, ratio: 0, itemCount: 0, level: 'ok' };
    }
    const safeQuota = Math.max(1, quotaBytes);
    const ratio = Math.min(1, totalBytes / safeQuota);
    const level: LocalStorageUsage['level'] = ratio >= 0.9 ? 'critical' : ratio >= 0.7 ? 'warning' : 'ok';
    return { appBytes, totalBytes, quotaBytes: safeQuota, ratio, itemCount, level };
}

export function formatStorageBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
