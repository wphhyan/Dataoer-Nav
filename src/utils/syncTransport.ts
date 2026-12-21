export const SYNC_REQUEST_TIMEOUT_MS = 15_000;

export class SyncTimeoutError extends Error {
    constructor() {
        super('Sync request timed out');
        this.name = 'SyncTimeoutError';
    }
}

export async function fetchSyncJson(url: string, init: RequestInit = {}, timeoutMs = SYNC_REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        const result = await response.json().catch(error => {
            if (controller.signal.aborted || response.ok) throw error;
            return null;
        });
        return { response, result };
    } catch (error) {
        if (controller.signal.aborted) throw new SyncTimeoutError();
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

export const isRetryableSyncStatus = (status: number): boolean =>
    status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;

export function getSyncRetryDelay(attempts: number, retryAt?: number, now = Date.now()): number {
    const backoff = Math.min(5_000 * 2 ** Math.min(Math.max(attempts - 1, 0), 6), 300_000);
    return Math.max(backoff, (retryAt ?? 0) - now);
}

export function parseSyncRetryAt(value: string | null, now = Date.now()): number | undefined {
    if (!value) return undefined;
    const seconds = Number(value);
    const when = Number.isFinite(seconds) ? now + Math.max(0, seconds) * 1000 : Date.parse(value);
    return Number.isFinite(when) && when > now ? when : undefined;
}
