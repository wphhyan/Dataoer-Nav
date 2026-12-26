import type { LinkItem } from '../types';
import { normalizeTags } from './tags';
import { isSafeBookmarkIconUrl, normalizeSafeHttpUrl } from './urlSafety';
import { sanitizeLinkRoutes } from './linkRoutes';

export type BackupLink = Omit<LinkItem, 'id' | 'createdAt'>;

export function readBackupLink(raw: unknown): BackupLink | null {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Partial<LinkItem>;
    const url = typeof item.url === 'string' && normalizeSafeHttpUrl(item.url);
    if (!url || item.categoryId === '__private__') return null;
    return {
        url,
        title: typeof item.title === 'string' && item.title.trim() ? item.title : url,
        categoryId: typeof item.categoryId === 'string' ? item.categoryId : '',
        description: typeof item.description === 'string' ? item.description : undefined,
        note: typeof item.note === 'string' ? item.note : undefined,
        tags: normalizeTags(item.tags),
        icon: typeof item.icon === 'string' && isSafeBookmarkIconUrl(item.icon) ? item.icon : undefined,
        iconTone: typeof item.iconTone === 'string' ? item.iconTone : undefined,
        routes: sanitizeLinkRoutes(Array.isArray(item.routes) ? item.routes.filter(r => typeof r?.url === 'string') : []),
        pinned: item.pinned === true,
        hidden: Boolean(item.hidden)
    };
}

export function matchesBookmark(link: Pick<LinkItem, 'title' | 'url' | 'tags'>, query: string) {
    const term = query.trim().toLowerCase();
    return !term || [link.title, link.url, ...(Array.isArray(link.tags) ? link.tags : [])]
        .some(value => typeof value === 'string' && value.toLowerCase().includes(term));
}
