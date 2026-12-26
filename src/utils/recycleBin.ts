import { LinkItem } from '../types';

export const RECYCLE_BIN_KEY = 'ynav_recycle_bin';
export const RECYCLE_BIN_RETENTION_DAYS = 30;
export const RECYCLE_BIN_MAX_ITEMS = 200;

export interface RecycleBinEntry {
    id: string;
    link: LinkItem;
    deletedAt: number;
}

/** 清理超过保留期或损坏的记录 */
export function pruneRecycleBin(entries: unknown, now: number = Date.now()): RecycleBinEntry[] {
    if (!Array.isArray(entries)) return [];
    const cutoff = now - RECYCLE_BIN_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    return entries
        .filter((entry): entry is RecycleBinEntry => (
            Boolean(entry)
            && typeof entry === 'object'
            && typeof (entry as RecycleBinEntry).id === 'string'
            && typeof (entry as RecycleBinEntry).deletedAt === 'number'
            && Boolean((entry as RecycleBinEntry).link)
            && typeof (entry as RecycleBinEntry).link?.id === 'string'
        ))
        .filter(entry => entry.deletedAt >= cutoff)
        .sort((a, b) => b.deletedAt - a.deletedAt)
        .slice(0, RECYCLE_BIN_MAX_ITEMS);
}

/** 把一批链接加入回收站（同 id 再次删除时刷新时间并置于最前） */
export function appendToRecycleBin(
    entries: RecycleBinEntry[],
    links: LinkItem[],
    now: number = Date.now()
): RecycleBinEntry[] {
    const incomingIds = new Set(links.map(link => link.id));
    const incoming = links.map(link => ({
        id: `${link.id}:${now}`,
        link: { ...link },
        deletedAt: now
    }));
    const merged = [...incoming, ...entries.filter(entry => !incomingIds.has(entry.link.id))];
    return pruneRecycleBin(merged, now);
}

export function removeRecycleEntry(entries: RecycleBinEntry[], entryId: string): RecycleBinEntry[] {
    return entries.filter(entry => entry.id !== entryId);
}

export function planRecycleRestore(
    entries: RecycleBinEntry[], requested: string[], current: LinkItem[], categoryIds: string[]
) {
    const selected = new Set(requested);
    const used = new Set(current.map(link => link.id));
    const categories = new Set(categoryIds);
    const fallback = categories.has('common') ? 'common' : categoryIds[0];
    const restored: LinkItem[] = [];
    const remaining: RecycleBinEntry[] = [];
    let skipped = 0;
    for (const entry of entries) {
        const link = entry.link;
        if (!selected.has(entry.id)) {
            remaining.push(entry);
        } else if (used.has(link.id) || !fallback || link.categoryId === '__private__') {
            remaining.push(entry);
            skipped++;
        } else {
            used.add(link.id);
            restored.push(categories.has(link.categoryId) ? link : { ...link, categoryId: fallback, hidden: true });
        }
    }
    return { restored, remaining, skipped };
}
