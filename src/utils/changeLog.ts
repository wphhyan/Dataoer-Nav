export type ChangeLogAction =
  | 'add'
  | 'edit'
  | 'delete'
  | 'sort'
  | 'move'
  | 'merge'
  | 'restore'
  | 'categories';

export interface ChangeLogEntry {
  id: string;
  action: ChangeLogAction;
  summary: string;
  count?: number;
  timestamp: number;
}

export const CHANGE_LOG_STORAGE_KEY = 'ynav_change_log_v1';
export const CHANGE_LOG_UPDATED_EVENT = 'dataoer:history-updated';
export const MAX_CHANGE_LOG_ENTRIES = 50;

export function appendChangeLogEntry(
  existing: ChangeLogEntry[],
  entry: Omit<ChangeLogEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: number },
  maxEntries = MAX_CHANGE_LOG_ENTRIES
): ChangeLogEntry[] {
  const nextEntry: ChangeLogEntry = {
    id: entry.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    action: entry.action,
    summary: entry.summary.trim(),
    count: entry.count,
    timestamp: entry.timestamp ?? Date.now(),
  };
  return [nextEntry, ...existing].slice(0, Math.max(1, maxEntries));
}

export function readChangeLog(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): ChangeLogEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CHANGE_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChangeLogEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.action === 'string' &&
        typeof item.summary === 'string' &&
        typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) && Math.abs(item.timestamp) <= 8.64e15
    );
  } catch {
    return [];
  }
}

export function recordChangeLog(
  entry: Omit<ChangeLogEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: number },
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null
): ChangeLogEntry[] {
  const current = readChangeLog(storage);
  const next = appendChangeLogEntry(current, entry);
  if (storage) {
    try {
      storage.setItem(CHANGE_LOG_STORAGE_KEY, JSON.stringify(next));
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE_LOG_UPDATED_EVENT));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function clearChangeLog(
  storage: Pick<Storage, 'removeItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null
): void {
  if (!storage) return;
  try {
    storage.removeItem(CHANGE_LOG_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
