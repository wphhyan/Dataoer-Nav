import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    encryptPrivateVault,
    decryptPrivateVault,
    decryptPrivateVaultWithMeta,
    VAULT_VERSION_V1,
    VAULT_VERSION_V2,
} = await loadTsModule('src/utils/privateVault.ts');

function createStorageMock() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
        key: (index) => Array.from(map.keys())[index] ?? null,
        get length() { return map.size; },
    };
}

test('privateVault encrypts with v2 (600k PBKDF2) and transparently decrypts legacy v1 with upgrade flag', async () => {
    const payload = {
        links: [{
            id: 'priv-1',
            title: 'Secret Note',
            url: 'https://secret.example/doc',
            categoryId: '__private__',
            createdAt: 1,
        }],
    };

    const v2Cipher = await encryptPrivateVault('strong-pass', payload);
    assert.ok(v2Cipher.startsWith(`${VAULT_VERSION_V2}.`), `expected v2 prefix, got ${v2Cipher.slice(0, 8)}`);

    const v2Result = await decryptPrivateVaultWithMeta('strong-pass', v2Cipher);
    assert.equal(v2Result.version, 'v2');
    assert.equal(v2Result.needsUpgrade, false);
    assert.deepEqual(v2Result.payload, payload);

    const v1Cipher = await encryptPrivateVault('legacy-pass', payload, VAULT_VERSION_V1);
    assert.ok(v1Cipher.startsWith(`${VAULT_VERSION_V1}.`));

    const v1Result = await decryptPrivateVaultWithMeta('legacy-pass', v1Cipher);
    assert.equal(v1Result.version, 'v1');
    assert.equal(v1Result.needsUpgrade, true);
    assert.deepEqual(v1Result.payload, payload);

    const legacyDirect = await decryptPrivateVault('legacy-pass', v1Cipher);
    assert.deepEqual(legacyDirect, payload);

    await assert.rejects(() => decryptPrivateVault('wrong-pass', v2Cipher));
    await assert.rejects(() => decryptPrivateVault('strong-pass', 'v3.a.b.c'));
});

test('credentialStorage migrates sync/view passwords between localStorage and sessionStorage', async () => {
    const localStorage = createStorageMock();
    const sessionStorage = createStorageMock();
    const prevWindow = globalThis.window;
    globalThis.window = { localStorage, sessionStorage };
    try {
        const {
            SYNC_PASSWORD_KEY,
            VIEW_PASSWORD_KEY,
            SESSION_ONLY_CREDENTIALS_KEY,
        } = await loadTsModule('src/utils/constants.ts');
        const {
            isSessionOnlyCredentialsEnabled,
            getStoredCredential,
            setStoredCredential,
            removeStoredCredential,
            setSessionOnlyCredentialsEnabled,
        } = await loadTsModule('src/utils/credentialStorage.ts');

        assert.equal(isSessionOnlyCredentialsEnabled(), false);
        setStoredCredential(SYNC_PASSWORD_KEY, 'sync-secret');
        setStoredCredential(VIEW_PASSWORD_KEY, 'view-secret');
        assert.equal(localStorage.getItem(SYNC_PASSWORD_KEY), 'sync-secret');
        assert.equal(sessionStorage.getItem(SYNC_PASSWORD_KEY), null);

        // Toggle session-only ON -> migrates to sessionStorage and wipes localStorage
        setSessionOnlyCredentialsEnabled(true);
        assert.equal(localStorage.getItem(SESSION_ONLY_CREDENTIALS_KEY), '1');
        assert.equal(localStorage.getItem(SYNC_PASSWORD_KEY), null);
        assert.equal(localStorage.getItem(VIEW_PASSWORD_KEY), null);
        assert.equal(sessionStorage.getItem(SYNC_PASSWORD_KEY), 'sync-secret');
        assert.equal(sessionStorage.getItem(VIEW_PASSWORD_KEY), 'view-secret');
        assert.equal(getStoredCredential(SYNC_PASSWORD_KEY), 'sync-secret');

        // Subsequent writes while session-only stay out of localStorage
        setStoredCredential(SYNC_PASSWORD_KEY, 'updated-secret');
        assert.equal(sessionStorage.getItem(SYNC_PASSWORD_KEY), 'updated-secret');
        assert.equal(localStorage.getItem(SYNC_PASSWORD_KEY), null);

        // Toggle session-only OFF -> migrates back to localStorage and wipes sessionStorage
        setSessionOnlyCredentialsEnabled(false);
        assert.equal(localStorage.getItem(SYNC_PASSWORD_KEY), 'updated-secret');
        assert.equal(localStorage.getItem(VIEW_PASSWORD_KEY), 'view-secret');
        assert.equal(sessionStorage.getItem(SYNC_PASSWORD_KEY), null);
        assert.equal(sessionStorage.getItem(VIEW_PASSWORD_KEY), null);

        // removeStoredCredential clears both storages
        sessionStorage.setItem(SYNC_PASSWORD_KEY, 'stale-copy');
        removeStoredCredential(SYNC_PASSWORD_KEY);
        assert.equal(localStorage.getItem(SYNC_PASSWORD_KEY), null);
        assert.equal(sessionStorage.getItem(SYNC_PASSWORD_KEY), null);
    } finally {
        globalThis.window = prevWindow;
    }
});
