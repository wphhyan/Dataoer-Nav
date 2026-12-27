import type { LinkItem, Category, SearchConfig, AIConfig } from '../types';
import { readBackupLink } from './backupLinks';
import { PRIVATE_CATEGORY_ID } from './constants';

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
    // Resolve visibility before merging by category name or flattening into a public folder.
    const categories: Category[] = data.categories.filter((c: Category) => c.id !== PRIVATE_CATEGORY_ID);
    const byId = new Map(categories.map(c => [c.id, c]));
    const visibility = new Map<string, boolean>();
    function protectedCategory(id: string) {
        const path = new Set<string>();
        while (id && !visibility.has(id)) {
            if (path.has(id)) throw new Error('Cyclic category tree');
            path.add(id);
            const category = byId.get(id);
            if (!category || category.hidden) {
                visibility.set(id, true);
                break;
            }
            id = category.parentId || '';
        }
        const hidden = visibility.get(id) ?? false;
        for (const key of path) visibility.set(key, hidden);
        return hidden;
    }
    for (const category of categories) {
        if (protectedCategory(category.id)) category.hidden = true;
    }
    const sanitizedLinks: LinkItem[] = [];
    for (const item of data.links) {
        const clean = readBackupLink(item);
        if (!clean) continue;
        sanitizedLinks.push({
            ...clean,
            id: typeof item.id === 'string' ? item.id : '',
            createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
            order: Number.isFinite(item.order) ? item.order : undefined,
            pinnedOrder: Number.isFinite(item.pinnedOrder) ? item.pinnedOrder : undefined,
            hidden: clean.hidden || protectedCategory(clean.categoryId)
        });
    }

    return {
        links: sanitizedLinks,
        categories,
        searchConfig: data.searchConfig,
        aiConfig: data.aiConfig
    };
}
