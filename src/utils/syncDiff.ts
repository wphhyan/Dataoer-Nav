import { Category, LinkItem, SyncConflict, YNavSyncData } from '../types';

export interface ChangedItem<T> {
    before: T;
    after: T;
    fields: string[];
}

export interface CollectionDiff<T> {
    /** 本地有、云端没有（本地新增） */
    added: T[];
    /** 云端有、本地没有（本地删除） */
    removed: T[];
    /** 两边都有但字段不同 */
    changed: Array<ChangedItem<T>>;
}

export interface SyncDiffSummary {
    links: CollectionDiff<LinkItem>;
    categories: CollectionDiff<Category>;
    totalChanges: number;
}

const LINK_COMPARE_FIELDS: Array<keyof LinkItem> = [
    'title', 'url', 'categoryId', 'description', 'note', 'icon', 'iconTone',
    'hidden', 'pinned', 'tags', 'routes', 'order', 'pinnedOrder'
];

const CATEGORY_COMPARE_FIELDS: Array<keyof Category> = ['name', 'icon', 'hidden', 'parentId'];

function stableStringify(value: unknown): string {
    if (value === undefined) return '';
    if (value === null) return 'null';
    if (Array.isArray(value)) {
        return `[${value.map(stableStringify).join(',')}]`;
    }
    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        const keys = Object.keys(obj).sort();
        return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

function diffCollections<T extends { id: string }>(
    local: T[] | undefined,
    remote: T[] | undefined,
    fields: Array<keyof T>
): CollectionDiff<T> {
    const localList = Array.isArray(local) ? local : [];
    const remoteList = Array.isArray(remote) ? remote : [];
    const localMap = new Map(localList.map(item => [item.id, item]));
    const remoteMap = new Map(remoteList.map(item => [item.id, item]));

    const added = localList.filter(item => !remoteMap.has(item.id));
    const removed = remoteList.filter(item => !localMap.has(item.id));
    const changed: Array<ChangedItem<T>> = [];

    for (const localItem of localList) {
        const remoteItem = remoteMap.get(localItem.id);
        if (!remoteItem) continue;
        const changedFields = fields.filter(field => (
            stableStringify((localItem as any)[field]) !== stableStringify((remoteItem as any)[field])
        )) as string[];
        if (changedFields.length > 0) {
            changed.push({ before: remoteItem, after: localItem, fields: changedFields });
        }
    }

    return { added, removed, changed };
}

/** 以本地为基准，对比本地与云端的链接 / 分类差异 */
export function diffSyncData(
    localData: YNavSyncData | Omit<YNavSyncData, 'meta'>,
    remoteData: YNavSyncData | Omit<YNavSyncData, 'meta'>
): SyncDiffSummary {
    const links = diffCollections<LinkItem>(localData.links, remoteData.links, LINK_COMPARE_FIELDS);
    const categories = diffCollections<Category>(localData.categories, remoteData.categories, CATEGORY_COMPARE_FIELDS);
    const totalChanges = links.added.length + links.removed.length + links.changed.length
        + categories.added.length + categories.removed.length + categories.changed.length;
    return { links, categories, totalChanges };
}

export function diffConflict(conflict: SyncConflict): SyncDiffSummary {
    return diffSyncData(conflict.localData, conflict.remoteData);
}

/**
 * 合并本地与云端：按 id 取并集，重复 id 以本地为准（本地优先），
 * 仅存在于云端的链接 / 分类补入结果。其余配置沿用本地。
 */
export function mergeSyncData(localData: YNavSyncData, remoteData: YNavSyncData): YNavSyncData {
    const mergeById = <T extends { id: string }>(local: T[] | undefined, remote: T[] | undefined): T[] => {
        const result: T[] = [];
        const seen = new Set<string>();
        for (const item of Array.isArray(local) ? local : []) {
            result.push(item);
            seen.add(item.id);
        }
        for (const item of Array.isArray(remote) ? remote : []) {
            if (seen.has(item.id)) continue;
            result.push(item);
            seen.add(item.id);
        }
        return result;
    };

    return {
        ...localData,
        links: mergeById(localData.links, remoteData.links),
        categories: mergeById(localData.categories, remoteData.categories),
        meta: {
            ...localData.meta,
            updatedAt: Date.now()
        }
    };
}
