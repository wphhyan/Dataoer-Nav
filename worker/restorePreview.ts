import type { YNavSyncData } from './types';

function equal(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key =>
        Object.hasOwn(b, key) && equal(Reflect.get(a, key), Reflect.get(b, key)));
}

function summarize<T extends { id: string }>(current: T[], target: T[]) {
    const before = new Map(current.map(item => [item.id, item]));
    const after = new Map(target.map(item => [item.id, item]));
    if (before.size !== current.length || after.size !== target.length) throw new Error('Duplicate IDs');
    let added = 0;
    let changed = 0;
    for (const item of target) {
        if (!before.has(item.id)) added++;
        else if (!equal(before.get(item.id), item)) changed++;
    }
    return { before: current.length, after: target.length, added, removed: current.length + added - target.length, changed };
}

// Only counts and change flags leave the server. Never return credentials or vault contents.
export function restorePreview(current: YNavSyncData | null, target: YNavSyncData) {
    return {
        links: summarize(current?.links ?? [], target.links),
        categories: summarize(current?.categories ?? [], target.categories),
        settingsChanged: !equal(current?.siteSettings, target.siteSettings)
            || !equal(current?.searchConfig, target.searchConfig) || !equal(current?.aiConfig, target.aiConfig),
        vaultChanged: current?.privateVault !== target.privateVault,
        version: current?.meta?.version ?? 0,
        revision: current?.meta?.revision ?? null
    };
}

export async function backupFingerprint(data: YNavSyncData) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}
