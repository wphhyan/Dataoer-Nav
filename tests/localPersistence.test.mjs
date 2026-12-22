import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { createCoalescedStorageWriter, serializeOutboxEntry } = await loadTsModule('src/utils/localPersistence.ts');
const { estimateLocalStorageUsage, formatStorageBytes } = await loadTsModule('src/utils/storage.ts');

test('createCoalescedStorageWriter coalesces rapid writes into a single serialization of the latest snapshot', async () => {
  const writes = [];
  let serializeCalls = 0;
  const writer = createCoalescedStorageWriter({
    key: 'test_key',
    delayMs: 30,
    idleTimeoutMs: 50,
    serialize: (value) => {
      serializeCalls += 1;
      return JSON.stringify(value);
    },
    writeRaw: (key, raw) => {
      writes.push({ key, raw });
      return true;
    },
  });

  for (let i = 1; i <= 10; i += 1) {
    writer.write({ revision: i });
  }
  assert.equal(writer.hasPending(), true);
  assert.equal(writes.length, 0);
  assert.equal(serializeCalls, 0);

  await new Promise(resolve => setTimeout(resolve, 100));

  assert.equal(writer.hasPending(), false);
  assert.equal(serializeCalls, 1);
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].raw), { revision: 10 });
});

test('createCoalescedStorageWriter.flush synchronously persists pending data and avoids duplicate delayed writes', async () => {
  const writes = [];
  const writer = createCoalescedStorageWriter({
    key: 'flush_key',
    delayMs: 60,
    writeRaw: (key, raw) => {
      writes.push({ key, raw });
      return true;
    },
  });

  writer.write({ count: 1 });
  writer.write({ count: 2 });
  assert.equal(writer.flush(), true);
  assert.equal(writer.hasPending(), false);
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].raw), { count: 2 });

  // Second flush is a no-op and waiting past delayMs does not write again
  assert.equal(writer.flush(), true);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(writes.length, 1);
});

test('createCoalescedStorageWriter reports write failures via onError without throwing', () => {
  let errorCount = 0;
  const writer = createCoalescedStorageWriter({
    key: 'quota_key',
    delayMs: 50,
    writeRaw: () => false,
    onError: () => { errorCount += 1; },
  });

  writer.write({ big: 'payload' });
  assert.equal(writer.flush(), false);
  assert.equal(errorCount, 1);
});

test('serializeOutboxEntry embeds pre-serialized data without re-traversing entry.data', () => {
  const rawData = { links: [{ id: 'a', title: 'Alpha' }], categories: [{ id: 'c1', name: 'Dev' }] };
  const preSerialized = JSON.stringify(rawData);
  let getterHits = 0;
  const entry = {
    force: false,
    savedAt: 123456,
    attempts: 1,
    mutationId: 'mut-1',
    get data() {
      getterHits += 1;
      return rawData;
    },
  };

  const result = serializeOutboxEntry(entry, preSerialized);
  assert.equal(getterHits, 1); // destructuring touches getter once without JSON.stringify re-serializing nested data
  const parsed = JSON.parse(result);
  assert.deepEqual(parsed, {
    force: false,
    savedAt: 123456,
    attempts: 1,
    mutationId: 'mut-1',
    data: rawData,
  });

  // Fallback without pre-serialized data still matches JSON.stringify
  const plain = serializeOutboxEntry({ force: true, data: rawData });
  assert.deepEqual(JSON.parse(plain), { force: true, data: rawData });
});

test('estimateLocalStorageUsage measures UTF-16 bytes and reports ok, warning, and critical levels', () => {
  const makeMockStorage = (entries) => {
    const keys = Object.keys(entries);
    return {
      get length() { return keys.length; },
      key: (i) => keys[i] ?? null,
      getItem: (k) => entries[k] ?? null,
    };
  };

  const small = estimateLocalStorageUsage(makeMockStorage({ ynav_links: 'abc', other: '1234' }), 1000);
  assert.equal(small.appBytes, ('ynav_links'.length + 3) * 2);
  assert.equal(small.totalBytes, ('ynav_links'.length + 3 + 'other'.length + 4) * 2);
  assert.equal(small.itemCount, 1);
  assert.equal(small.level, 'ok');

  const warn = estimateLocalStorageUsage(makeMockStorage({ ynav_links: 'x'.repeat(390) }), 1000);
  assert.equal(warn.level, 'warning');

  const crit = estimateLocalStorageUsage(makeMockStorage({ ynav_links: 'x'.repeat(460) }), 1000);
  assert.equal(crit.level, 'critical');

  assert.equal(formatStorageBytes(0), '0 KB');
  assert.equal(formatStorageBytes(512), '512 B');
  assert.equal(formatStorageBytes(1536), '1.5 KB');
  assert.equal(formatStorageBytes(2.5 * 1024 * 1024), '2.50 MB');
});
