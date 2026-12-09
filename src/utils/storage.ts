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
