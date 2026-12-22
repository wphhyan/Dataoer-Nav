import { safeSetStorage } from './storage';

export interface CoalescedStorageWriterOptions<T> {
  key: string;
  delayMs?: number;
  idleTimeoutMs?: number;
  writeRaw?: (key: string, value: string) => boolean;
  onError?: () => void;
  serialize?: (value: T) => string;
}

export interface CoalescedStorageWriter<T> {
  write: (value: T) => void;
  flush: () => boolean;
  cancel: () => void;
  hasPending: () => boolean;
}

type IdleHandle = number;

const scheduleIdle = (callback: () => void, timeoutMs: number): { cancel: () => void } => {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    const handle: IdleHandle = window.requestIdleCallback(() => callback(), { timeout: timeoutMs });
    return {
      cancel: () => {
        if (typeof window.cancelIdleCallback === 'function') {
          window.cancelIdleCallback(handle);
        }
      }
    };
  }
  const timer = setTimeout(callback, 0);
  return { cancel: () => clearTimeout(timer) };
};

/**
 * Coalesces rapid localStorage writes into a single idle-time serialization,
 * while exposing synchronous flush() for pagehide / beforeunload / visibilitychange.
 */
export function createCoalescedStorageWriter<T>({
  key,
  delayMs = 180,
  idleTimeoutMs = 600,
  writeRaw = safeSetStorage,
  onError,
  serialize = JSON.stringify
}: CoalescedStorageWriterOptions<T>): CoalescedStorageWriter<T> {
  let hasPendingValue = false;
  let pendingValue: T | undefined;
  let delayTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTask: { cancel: () => void } | null = null;

  const clearScheduled = () => {
    if (delayTimer !== null) {
      clearTimeout(delayTimer);
      delayTimer = null;
    }
    if (idleTask) {
      idleTask.cancel();
      idleTask = null;
    }
  };

  const flush = (): boolean => {
    clearScheduled();
    if (!hasPendingValue) return true;
    const snapshot = pendingValue as T;
    hasPendingValue = false;
    pendingValue = undefined;
    try {
      const serialized = serialize(snapshot);
      const ok = writeRaw(key, serialized);
      if (!ok) onError?.();
      return ok;
    } catch (error) {
      console.warn(`[Storage] Failed to serialize key "${key}"`, error);
      onError?.();
      return false;
    }
  };

  const write = (value: T) => {
    pendingValue = value;
    hasPendingValue = true;
    clearScheduled();
    delayTimer = setTimeout(() => {
      delayTimer = null;
      idleTask = scheduleIdle(() => {
        idleTask = null;
        flush();
      }, idleTimeoutMs);
    }, delayMs);
  };

  const cancel = () => {
    clearScheduled();
    hasPendingValue = false;
    pendingValue = undefined;
  };

  return {
    write,
    flush,
    cancel,
    hasPending: () => hasPendingValue
  };
}

/**
 * Serializes a SyncOutboxEntry without re-stringifying entry.data when
 * a pre-serialized JSON string of entry.data is already available.
 */
export function serializeOutboxEntry<T extends { data: unknown }>(
  entry: T,
  preSerializedData?: string
): string {
  if (!preSerializedData) {
    return JSON.stringify(entry);
  }
  const { data: _data, ...meta } = entry;
  const metaJson = JSON.stringify(meta);
  if (metaJson === '{}') {
    return `{"data":${preSerializedData}}`;
  }
  return `${metaJson.slice(0, -1)},"data":${preSerializedData}}`;
}
