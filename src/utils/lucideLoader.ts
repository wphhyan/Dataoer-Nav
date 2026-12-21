import type { LucideIcon } from 'lucide-react';
import groupLoaders from 'virtual:lucide-icons-loaders';
import { getLucideIconGroup, normalizeLucideName } from './lucideNames';

export type { LucideIcon };

const groupCache = new Map<string, Promise<Record<string, LucideIcon>>>();

async function findLucideIcon(name: string): Promise<{ name: string; icon: LucideIcon } | null> {
    const trimmed = name.trim();
    const normalized = normalizeLucideName(trimmed);
    if (!normalized) return null;

    const group = getLucideIconGroup(trimmed);
    const loader = Object.hasOwn(groupLoaders, group) ? groupLoaders[group] : undefined;
    if (!loader) return null;

    let pending = groupCache.get(group);
    if (!pending) {
        pending = loader().catch(error => {
            groupCache.delete(group);
            throw error;
        });
        groupCache.set(group, pending);
    }

    try {
        const icons = await pending;
        const key = Object.hasOwn(icons, trimmed)
            ? trimmed
            : Object.keys(icons).find(candidate => normalizeLucideName(candidate) === normalized);
        return key ? { name: key, icon: icons[key] } : null;
    } catch {
        return null;
    }
}

export const resolveLucideIconName = async (name: string): Promise<string | null> =>
    (await findLucideIcon(name))?.name ?? null;

export const loadLucideIcon = async (name: string): Promise<LucideIcon | null> =>
    (await findLucideIcon(name))?.icon ?? null;
