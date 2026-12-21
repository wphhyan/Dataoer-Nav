import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { fetchSyncJson, SyncTimeoutError, isRetryableSyncStatus, getSyncRetryDelay, parseSyncRetryAt } = await loadTsModule('src/utils/syncTransport.ts');

test('sync timeout aborts a stalled fetch and a stalled response body', async () => {
    const original = globalThis.fetch;
    try {
        const stalled = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
        globalThis.fetch = (_url, { signal }) => stalled(signal);
        await assert.rejects(fetchSyncJson('/api/sync', {}, 10), SyncTimeoutError);
        globalThis.fetch = async (_url, { signal }) => ({ ok: true, json: () => stalled(signal) });
        await assert.rejects(fetchSyncJson('/api/sync', {}, 10), SyncTimeoutError);
    } finally {
        globalThis.fetch = original;
    }
});

test('sync transport retains HTTP error status for non-JSON transient responses', async () => {
    const original = globalThis.fetch;
    try {
        globalThis.fetch = async () => new Response('<h1>Unavailable</h1>', { status: 503 });
        const { response, result } = await fetchSyncJson('/api/sync');
        assert.equal(response.status, 503);
        assert.equal(result, null);
    } finally {
        globalThis.fetch = original;
    }
});

test('sync retry policy retries transient failures, respects Retry-After and stops on permanent errors', () => {
    for (const status of [0, 408, 425, 429, 500, 503]) assert.equal(isRetryableSyncStatus(status), true);
    for (const status of [200, 400, 401, 403, 409, 413]) assert.equal(isRetryableSyncStatus(status), false);
    assert.equal(getSyncRetryDelay(1), 5000);
    assert.equal(getSyncRetryDelay(2), 10000);
    assert.equal(getSyncRetryDelay(20), 300000);
    assert.equal(parseSyncRetryAt('20', 1000), 21000);
    assert.equal(getSyncRetryDelay(1, 21000, 1000), 20000);
    assert.equal(parseSyncRetryAt('invalid', 1000), undefined);
});
