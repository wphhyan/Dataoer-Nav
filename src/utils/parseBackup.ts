import type { LinkItem, Category, SearchConfig, AIConfig } from '../types';
import { normalizeSafeHttpUrl } from './urlSafety';
import { sanitizeLinkRoutes } from './linkRoutes';

export interface ParsedBackup {
    links: LinkItem[];
    categories: Category[];
    searchConfig?: SearchConfig;
    aiConfig?: AIConfig;
}

export function parseBackup(text: string): ParsedBackup {
    const data = JSON.parse(text);

    // Validate the structure
    if (!data.links || !Array.isArray(data.links) || !data.categories || !Array.isArray(data.categories)) {
        throw new Error('Invalid backup file format');
    }

    const ids = new Set<string>();
    for (const category of data.categories) {
        if (typeof category?.id !== 'string' || !category.id.trim() || ids.has(category.id)
            || typeof category.name !== 'string' || !category.name.trim()) {
            throw new Error('Invalid or duplicate category');
        }
        ids.add(category.id);
    }
    const sanitizedLinks = (data.links as LinkItem[]).reduce<LinkItem[]>((acc, item) => {
        const safeUrl = normalizeSafeHttpUrl(item?.url);
        if (!safeUrl) return acc;
        const routes = sanitizeLinkRoutes(item?.routes);
        acc.push({
            ...item,
            url: safeUrl,
            ...(routes ? { routes } : { routes: undefined })
        });
        return acc;
    }, []);

    return {
        links: sanitizedLinks,
        categories: data.categories,
        searchConfig: data.searchConfig,
        aiConfig: data.aiConfig
    };
}
