import { useState, useEffect, useCallback, useRef } from 'react';
import { LinkItem, Category, SyncMetadata, DEFAULT_CATEGORIES, INITIAL_LINKS } from '../types';
import { LOCAL_STORAGE_KEY, FAVICON_CACHE_KEY, PRIVATE_CATEGORY_ID } from '../utils/constants';
import { isFaviconServiceUrl } from '../utils/iconUrl';
import { getCategoryCascadeIds, normalizeCategoryParents } from '../utils/categoryTree';
import { sanitizeLinkRoutes } from '../utils/linkRoutes';
import { normalizeSafeHttpUrl } from '../utils/urlSafety';
import { generateId } from '../utils/id';
import { safeGetJsonStorage, safeSetStorage, safeSetJsonStorage } from '../utils/storage';
import { createCoalescedStorageWriter, type CoalescedStorageWriter } from '../utils/localPersistence';
import { readBookmarkDatabase, writeBookmarkDatabase } from '../utils/bookmarkDatabase';
import { recordChangeLog } from '../utils/changeLog';
import { useDialog } from '../components/ui/DialogProvider';
import { translate } from '../i18n';
import { normalizeTags } from '../utils/tags';
import {
    RECYCLE_BIN_KEY,
    RecycleBinEntry,
    RECYCLE_BIN_MAX_ITEMS,
    appendToRecycleBin,
    pruneRecycleBin,
    removeRecycleEntry
} from '../utils/recycleBin';

import {
    SortPreset,
    moveCategoryLinkToEdge,
    movePinnedLinkItemToEdge,
    reorderLinksPreservingHidden,
    reorderPinnedLinksList,
    sortCategoryLinksByPreset
} from '../utils/sorting';

interface StoredBookmarks {
    links: LinkItem[];
    categories: Category[];
    savedAt: number;
    syncBase?: SyncMetadata | null;
}

export const useDataStore = () => {
    const [links, setLinks] = useState<LinkItem[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [recycleBin, setRecycleBin] = useState<RecycleBinEntry[]>([]);
    const [isLoaded, setIsLoaded] = useState(false);
    const [hydratedSyncBase, setHydratedSyncBase] = useState<SyncMetadata | null>();
    const syncBaseRef = useRef<SyncMetadata | null | undefined>(undefined);
    const [hasPersistedData, setHasPersistedData] = useState(false);
    const { notify } = useDialog();
    const linksRef = useRef<LinkItem[]>(links);
    const categoriesRef = useRef<Category[]>(categories);
    const recycleBinRef = useRef<RecycleBinEntry[]>(recycleBin);
    const notifyRef = useRef(notify);
    linksRef.current = links;
    categoriesRef.current = categories;
    recycleBinRef.current = recycleBin;
    notifyRef.current = notify;

    const storageWriterRef = useRef<CoalescedStorageWriter<StoredBookmarks> | null>(null);
    if (!storageWriterRef.current) {
        storageWriterRef.current = createCoalescedStorageWriter<StoredBookmarks>({
            key: LOCAL_STORAGE_KEY,
            writeRaw: (key, raw) => {
                // The synchronous mirror covers an immediate reload or page close.
                const mirrored = safeSetStorage(key, raw);
                const snapshot: StoredBookmarks = JSON.parse(raw);
                void writeBookmarkDatabase(snapshot).then(saved => {
                    if (!saved && !mirrored) notifyRef.current(translate('dataStore.storageFull'), 'warning');
                });
                return true;
            },
            onError: () => notifyRef.current(translate('dataStore.storageFull'), 'warning')
        });
    }

    useEffect(() => {
        const flushPending = () => {
            storageWriterRef.current?.flush();
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                flushPending();
            }
        };
        window.addEventListener('pagehide', flushPending);
        window.addEventListener('beforeunload', flushPending);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            window.removeEventListener('pagehide', flushPending);
            window.removeEventListener('beforeunload', flushPending);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            flushPending();
        };
    }, []);

    const persistRecycleBin = useCallback((next: RecycleBinEntry[]) => {
        const pruned = pruneRecycleBin(next);
        recycleBinRef.current = pruned;
        setRecycleBin(pruned);
        safeSetJsonStorage(RECYCLE_BIN_KEY, pruned);
    }, []);

    useEffect(() => {
        const stored = safeGetJsonStorage<unknown>(RECYCLE_BIN_KEY, []);
        setRecycleBin(pruneRecycleBin(stored));
    }, []);

    // 加载本地图标缓存
    const loadLinkIcons = useCallback((linksToLoad: LinkItem[]) => {
        const cache = safeGetJsonStorage<Record<string, string>>(FAVICON_CACHE_KEY, {});
        if (!cache || Object.keys(cache).length === 0) return;

        const updatedLinks = linksToLoad.map(link => {
            if (!link.url) return link;
            try {
                let domain = link.url;
                if (!link.url.startsWith('http://') && !link.url.startsWith('https://')) {
                    domain = 'https://' + link.url;
                }
                const urlObj = new URL(domain);
                const cachedIcon = cache[urlObj.hostname];
                if (!cachedIcon) return link;
                if (!link.icon || isFaviconServiceUrl(link.icon) || !isFaviconServiceUrl(cachedIcon)) {
                    return { ...link, icon: cachedIcon };
                }
            } catch (e) {
                return link;
            }
            return link;
        });

        setLinks(updatedLinks);
    }, []);

    useEffect(() => {
        let cancelled = false;
        const hydrate = async () => {
            const legacy = safeGetJsonStorage<StoredBookmarks | null>(LOCAL_STORAGE_KEY, null);
            const persisted = await readBookmarkDatabase<StoredBookmarks>();
            if (cancelled) return;
            const parsed = persisted && (!legacy || persisted.savedAt >= (legacy.savedAt ?? 0))
                ? persisted : legacy;
            syncBaseRef.current = parsed?.syncBase;
            setHydratedSyncBase(parsed?.syncBase);
            setHasPersistedData(Boolean(parsed));
            if (parsed) {
                try {
                    let loadedCategories = parsed.categories && parsed.categories.length > 0
                        ? parsed.categories
                        : DEFAULT_CATEGORIES;

                    // 层级兜底：清掉失效 / 自指 / 会导致三级的 parentId
                    loadedCategories = normalizeCategoryParents(loadedCategories);

                    // 检查是否有链接的categoryId不存在于当前分类中，将这些链接移动到默认分类
                    const validCategoryIds = new Set(loadedCategories.map((c: Category) => c.id));
                    const fallbackCategoryId = loadedCategories.find((c: Category) => c.id === 'common')?.id
                        || loadedCategories[0]?.id;
                    let loadedLinks: LinkItem[] = (parsed.links || INITIAL_LINKS).map((link: LinkItem) => {
                        if (!Array.isArray(link.tags)) return link;
                        const tags = normalizeTags(link.tags);
                        return tags.length > 0 ? { ...link, tags } : { ...link, tags: undefined };
                    });
                    if (fallbackCategoryId) {
                        loadedLinks = loadedLinks.map((link: LinkItem) => {
                            if (!validCategoryIds.has(link.categoryId)) {
                                return { ...link, categoryId: fallbackCategoryId };
                            }
                            return link;
                        });
                    }

                    setLinks(loadedLinks);
                    setCategories(loadedCategories);
                    loadLinkIcons(loadedLinks);
                    if (parsed !== persisted) {
                        void writeBookmarkDatabase({ ...parsed, savedAt: parsed.savedAt ?? 0 });
                    }
                } catch {
                    setLinks(INITIAL_LINKS);
                    setCategories(DEFAULT_CATEGORIES);
                    setHasPersistedData(false);
                }
            } else {
                setLinks(INITIAL_LINKS);
                setCategories(DEFAULT_CATEGORIES);
            }
            setIsLoaded(true);
        };
        void hydrate();
        return () => { cancelled = true; };
    }, [loadLinkIcons]);

    const updateData = useCallback((newLinks: LinkItem[], newCategories: Category[], source: 'local' | 'remote' = 'local') => {
        if (source === 'local') {
            const before = new Map<string, LinkItem>(linksRef.current.filter(link => link.categoryId !== PRIVATE_CATEGORY_ID).map(link => [link.id, link]));
            const after = new Map(newLinks.filter(link => link.categoryId !== PRIVATE_CATEGORY_ID).map(link => [link.id, link]));
            let added = 0;
            let removed = 0;
            let edited = 0;
            for (const [id, link] of after) {
                const previous = before.get(id);
                if (!previous) added++;
                else if (previous !== link && JSON.stringify(previous) !== JSON.stringify(link)) edited++;
            }
            for (const id of before.keys()) if (!after.has(id)) removed++;
            if (added) recordChangeLog({ action: 'add', summary: '', count: added });
            if (removed) recordChangeLog({ action: 'delete', summary: '', count: removed });
            if (edited) recordChangeLog({ action: 'edit', summary: '', count: edited });
            if (!added && !removed && !edited && JSON.stringify(newCategories) !== JSON.stringify(categoriesRef.current)) {
                recordChangeLog({ action: 'categories', summary: '' });
            }
        }
        // 1. Optimistic UI Update
        linksRef.current = newLinks;
        categoriesRef.current = newCategories;
        setLinks(newLinks);
        setCategories(newCategories);

        // 2. Coalesced idle write to Local Cache (auto-flushed on hide/unload)
        storageWriterRef.current?.write({ links: newLinks, categories: newCategories, savedAt: Date.now(), syncBase: syncBaseRef.current });
    }, []);

    const markBookmarkSyncBase = useCallback((meta: SyncMetadata) => {
        syncBaseRef.current = meta;
        storageWriterRef.current?.write({
            links: linksRef.current,
            categories: categoriesRef.current,
            savedAt: Date.now(),
            syncBase: meta
        });
    }, []);

    const applyOrganizerLinks = useCallback((previous: LinkItem[], next: LinkItem[]): boolean => {
        if (linksRef.current !== previous) {
            notify(translate('organizer.dataChanged'), 'warning');
            return false;
        }

        const previousIds = new Set(previous.map(link => link.id));
        const nextIds = new Set(next.map(link => link.id));
        const removed = previous.filter(link => !nextIds.has(link.id));
        const currentBin = recycleBinRef.current;
        const retained = currentBin.filter(entry => !nextIds.has(entry.link.id) || previousIds.has(entry.link.id));
        if (removed.length > RECYCLE_BIN_MAX_ITEMS) {
            notify(translate('organizer.recycleLimit', undefined, { count: RECYCLE_BIN_MAX_ITEMS }), 'warning');
            return false;
        }
        if (removed.length || retained.length !== currentBin.length) {
            const nextBin = appendToRecycleBin(retained, removed);
            if (!safeSetJsonStorage(RECYCLE_BIN_KEY, nextBin)) {
                notify(translate('organizer.recycleWriteFailed'), 'error');
                return false;
            }
            recycleBinRef.current = nextBin;
            setRecycleBin(nextBin);
        }
        updateData(next, categoriesRef.current);
        return true;
    }, [notify, updateData]);

    const addLink = useCallback((data: Omit<LinkItem, 'id' | 'createdAt'>) => {
        const processedUrl = normalizeSafeHttpUrl(data.url);
        if (!processedUrl) {
            notify(translate('dataStore.invalidUrl'), 'warning');
            return;
        }

        const categoryLinks = links.filter(link =>
            !link.pinned && (data.categoryId === 'all' || link.categoryId === data.categoryId)
        );

        const maxOrder = categoryLinks.length > 0
            ? Math.max(...categoryLinks.map(link => link.order || 0))
            : -1;

        const sanitizedRoutes = sanitizeLinkRoutes(data.routes);

        const newLink: LinkItem = {
            ...data,
            url: processedUrl,
            tags: (() => {
                const normalized = normalizeTags(data.tags);
                return normalized.length > 0 ? normalized : undefined;
            })(),
            ...(sanitizedRoutes ? { routes: sanitizedRoutes } : { routes: undefined }),
            id: generateId(),
            createdAt: Date.now(),
            order: maxOrder + 1,
            pinnedOrder: data.pinned ? links.filter(l => l.pinned).length : undefined
        };

        if (newLink.pinned) {
            const firstNonPinnedIndex = links.findIndex(link => !link.pinned);
            if (firstNonPinnedIndex === -1) {
                updateData([...links, newLink], categories);
            } else {
                const updatedLinks = [...links];
                updatedLinks.splice(firstNonPinnedIndex, 0, newLink);
                updateData(updatedLinks, categories);
            }
        } else {
            const updatedLinks = [...links, newLink].sort((a, b) => {
                if (a.pinned && !b.pinned) return -1;
                if (!a.pinned && b.pinned) return 1;
                const aOrder = a.order !== undefined ? a.order : a.createdAt;
                const bOrder = b.order !== undefined ? b.order : b.createdAt;
                return aOrder - bOrder;
            });
            updateData(updatedLinks, categories);
        }
    }, [links, categories, updateData, notify]);

    /** 批量添加（批量粘贴 URL 场景） */
    const addLinks = useCallback((items: Array<Omit<LinkItem, 'id' | 'createdAt'>>) => {
        const prepared: Array<Omit<LinkItem, 'id' | 'createdAt'>> = [];
        const seenUrls = new Set(links.map(link => `${link.url}|${link.categoryId}`));
        for (const item of items) {
            const processedUrl = normalizeSafeHttpUrl(item.url);
            if (!processedUrl) continue;
            const dedupeKey = `${processedUrl}|${item.categoryId}`;
            if (seenUrls.has(dedupeKey)) continue;
            seenUrls.add(dedupeKey);
            const normalizedTags = normalizeTags(item.tags);
            const sanitizedRoutes = sanitizeLinkRoutes(item.routes);
            prepared.push({
                ...item,
                url: processedUrl,
                tags: normalizedTags.length > 0 ? normalizedTags : undefined,
                ...(sanitizedRoutes ? { routes: sanitizedRoutes } : { routes: undefined })
            });
        }
        if (prepared.length === 0) {
            notify(translate('dataStore.noNewLinks'), 'info');
            return 0;
        }

        const maxOrderByCategory = new Map<string, number>();
        links.forEach(link => {
            if (link.pinned) return;
            const current = maxOrderByCategory.get(link.categoryId) ?? -1;
            maxOrderByCategory.set(link.categoryId, Math.max(current, link.order ?? 0));
        });

        const now = Date.now();
        const newLinks: LinkItem[] = prepared.map((item, index) => {
            const nextOrder = (maxOrderByCategory.get(item.categoryId) ?? -1) + 1;
            maxOrderByCategory.set(item.categoryId, nextOrder);
            return {
                ...item,
                id: generateId(),
                createdAt: now + index,
                order: nextOrder
            };
        });

        updateData([...links, ...newLinks], categories);
        return newLinks.length;
    }, [links, categories, updateData, notify]);

    const updateLink = useCallback((data: Omit<LinkItem, 'createdAt'>) => {
        const processedUrl = normalizeSafeHttpUrl(data.url);
        if (!processedUrl) {
            notify(translate('dataStore.invalidUrl'), 'warning');
            return;
        }
        const sanitizedRoutes = sanitizeLinkRoutes(data.routes);
        const updated = links.map(l => (
            l.id === data.id
                ? {
                    ...l,
                    ...data,
                    url: processedUrl,
                    tags: (() => {
                        const normalized = normalizeTags(data.tags);
                        return normalized.length > 0 ? normalized : undefined;
                    })(),
                    ...(sanitizedRoutes ? { routes: sanitizedRoutes } : { routes: undefined })
                }
                : l
        ));
        updateData(updated, categories);
    }, [links, categories, updateData, notify]);

    /** 软删除：把链接移入回收站（保留 30 天，可恢复），返回本次新增的回收站条目 */
    const trashLinks = useCallback((ids: string[]): RecycleBinEntry[] => {
        const idSet = new Set(ids);
        const next = links.filter(link => !idSet.has(link.id));
        if (next.length === links.length || !applyOrganizerLinks(links, next)) return [];
        return recycleBinRef.current.filter(entry => idSet.has(entry.link.id));
    }, [links, applyOrganizerLinks]);

    const deleteLink = useCallback((id: string) => {
        trashLinks([id]);
    }, [trashLinks]);

    const restoreRecycleEntries = useCallback((entryIds: string[]): number => {
        const idSet = new Set(entryIds);
        const entries = recycleBinRef.current.filter(item => idSet.has(item.id));
        if (entries.length === 0) return 0;

        persistRecycleBin(recycleBinRef.current.filter(item => !idSet.has(item.id)));
        const currentLinks = linksRef.current;
        const currentCategories = categoriesRef.current;
        const existingLinkIds = new Set(currentLinks.map(link => link.id));
        const categoryIds = new Set(currentCategories.map(cat => cat.id));
        const fallbackCategoryId = currentCategories.find(cat => cat.id === 'common')?.id
            || currentCategories[0]?.id
            || 'common';
        const restoredLinks = entries
            .filter(entry => !existingLinkIds.has(entry.link.id))
            .map(entry => ({
                ...entry.link,
                categoryId: categoryIds.has(entry.link.categoryId) ? entry.link.categoryId : fallbackCategoryId
            }));

        if (restoredLinks.length > 0) {
            updateData([...currentLinks, ...restoredLinks], currentCategories);
        }
        notify(
            restoredLinks.length === 1
                ? translate('dataStore.restoredOne', undefined, { title: restoredLinks[0].title })
                : translate('dataStore.restoredMany', undefined, { count: restoredLinks.length }),
            'success'
        );
        return restoredLinks.length;
    }, [persistRecycleBin, updateData, notify]);

    const restoreFromRecycleBin = useCallback((entryId: string) => {
        restoreRecycleEntries([entryId]);
    }, [restoreRecycleEntries]);

    const deleteRecycleEntry = useCallback((entryId: string) => {
        persistRecycleBin(removeRecycleEntry(recycleBin, entryId));
    }, [recycleBin, persistRecycleBin]);

    const emptyRecycleBin = useCallback(() => {
        persistRecycleBin([]);
    }, [persistRecycleBin]);

    const togglePin = useCallback((id: string) => {
        const linkToToggle = links.find(l => l.id === id);
        if (!linkToToggle) return;

        const updated = links.map(l => {
            if (l.id === id) {
                const isPinned = !l.pinned;
                return {
                    ...l,
                    pinned: isPinned,
                    pinnedOrder: isPinned ? links.filter(link => link.pinned).length : undefined
                };
            }
            return l;
        });
        updateData(updated, categories);
    }, [links, categories, updateData]);

    const reorderLinks = useCallback((activeId: string, overId: string, selectedCategory: string, visibleOrderedIds?: string[]) => {
        if (activeId === overId) return;
        const current = linksRef.current;
        const updatedLinks = reorderLinksPreservingHidden(current, selectedCategory, activeId, overId, visibleOrderedIds);
        if (updatedLinks !== current) {
            updateData(updatedLinks, categoriesRef.current);
        }
    }, [updateData]);

    const moveLinkToEdge = useCallback((linkId: string, edge: 'top' | 'bottom', selectedCategory: string, visibleOrderedIds?: string[]) => {
        const current = linksRef.current;
        const updatedLinks = moveCategoryLinkToEdge(current, selectedCategory, linkId, edge, visibleOrderedIds);
        if (updatedLinks !== current) {
            updateData(updatedLinks, categoriesRef.current);
        }
    }, [updateData]);

    const sortCategoryLinks = useCallback((
        categoryId: string,
        preset: SortPreset,
        recentOrderIds: string[] = [],
        visibleOrderedIds?: string[]
    ) => {
        const current = linksRef.current;
        const updatedLinks = sortCategoryLinksByPreset(current, categoryId, preset, recentOrderIds, visibleOrderedIds);
        if (updatedLinks !== current) {
            updateData(updatedLinks, categoriesRef.current);
        }
    }, [updateData]);

    const reorderPinnedLinks = useCallback((activeId: string, overId: string) => {
        if (activeId === overId) return;
        const current = linksRef.current;
        const updatedLinks = reorderPinnedLinksList(current, activeId, overId);
        if (updatedLinks !== current) {
            updateData(updatedLinks, categoriesRef.current);
        }
    }, [updateData]);

    const movePinnedLinkToEdge = useCallback((linkId: string, edge: 'top' | 'bottom') => {
        const current = linksRef.current;
        const updatedLinks = movePinnedLinkItemToEdge(current, linkId, edge);
        if (updatedLinks !== current) {
            updateData(updatedLinks, categoriesRef.current);
        }
    }, [updateData]);

    const deleteCategories = useCallback((catIds: string[]) => {
        const original = categoriesRef.current;
        const removedIds = new Set(getCategoryCascadeIds(original, catIds));
        const remaining = original.filter(category => !removedIds.has(category.id));
        if (remaining.length === original.length) return;
        if (!remaining.length) {
            notify(translate('dataStore.keepOneCategory'), 'warning');
            return;
        }

        const fallback = remaining.find(category => category.id === 'common') || remaining[0];
        const moved = new Map<string, string>();
        const nextLinks = linksRef.current.map(link => {
            if (!removedIds.has(link.categoryId)) return link;
            moved.set(link.id, link.categoryId);
            return { ...link, categoryId: fallback.id };
        });
        updateData(nextLinks, remaining);
        notify(translate('dataStore.deletedCategories', undefined, { count: original.length - remaining.length }), 'info', {
            actionLabel: translate('dataStore.undo'),
            onAction: () => {
                // 只恢复本次删除的分类和仍在接收分类里的链接，保留后续编辑。
                const restored = [...categoriesRef.current];
                const existing = new Set(restored.map(category => category.id));
                original.forEach((category, index) => {
                    if (removedIds.has(category.id) && !existing.has(category.id)) {
                        const parentId = category.parentId;
                        const missingParent = parentId && !existing.has(parentId) && !removedIds.has(parentId);
                        restored.splice(index, 0, missingParent ? { ...category, parentId: undefined } : category);
                    }
                });
                const restoredLinks = linksRef.current.map(link => {
                    const categoryId = moved.get(link.id);
                    return categoryId && link.categoryId === fallback.id ? { ...link, categoryId } : link;
                });
                updateData(restoredLinks, restored);
            }
        });
    }, [updateData, notify]);

    const deleteCategory = useCallback((id: string) => deleteCategories([id]), [deleteCategories]);

    const importData = useCallback((newLinks: LinkItem[], newCategories: Category[]) => {
        const mergedCategories = [...categories];
        const knownIds = new Set(mergedCategories.map(c => c.id));
        const incomingIds = new Set(newCategories.map(c => c.id));

        newCategories.forEach(nc => {
            // 同名 + 同父级才算重复（不同父分类下允许同名子分类）
            const duplicated = mergedCategories.some(
                c => c.id === nc.id || (c.name === nc.name && (c.parentId || '') === (nc.parentId || ''))
            );
            if (duplicated) return;

            // 父分类既不在现有分类里、也不在本批导入里 → 降级为顶级，避免孤儿分类
            const parentAvailable = nc.parentId
                ? (knownIds.has(nc.parentId) || incomingIds.has(nc.parentId))
                : false;
            const next = parentAvailable ? nc : { ...nc, parentId: undefined };
            mergedCategories.push(next);
            knownIds.add(next.id);
        });

        // 兜底：导入的数据本身若含三级 / 自指 / 失效父级，一并修正，保证只存在两级
        const normalizedCategories = normalizeCategoryParents(mergedCategories);

        const usedLinkIds = new Set([...links.map(link => link.id), ...recycleBinRef.current.map(entry => entry.link.id)]);
        const sanitizedLinks = newLinks.reduce<LinkItem[]>((acc, link) => {
            const safeUrl = normalizeSafeHttpUrl(link.url);
            if (!safeUrl) return acc;
            const routes = sanitizeLinkRoutes(link.routes);
            const tags = normalizeTags(link.tags);
            let id = typeof link.id === 'string' ? link.id.trim() : '';
            while (!id || usedLinkIds.has(id)) id = generateId();
            usedLinkIds.add(id);
            acc.push({
                ...link,
                id,
                url: safeUrl,
                ...(tags.length > 0 ? { tags } : { tags: undefined }),
                ...(routes ? { routes } : { routes: undefined })
            });
            return acc;
        }, []);

        const mergedLinks = [...links, ...sanitizedLinks];
        updateData(mergedLinks, normalizedCategories);
    }, [links, categories, updateData]);

    return {
        links,
        categories,
        setLinks,
        setCategories,
        updateData,
        isLoaded,
        hasPersistedData,
        hydratedSyncBase,
        markBookmarkSyncBase,
        addLink,
        addLinks,
        updateLink,
        deleteLink,
        trashLinks,
        applyOrganizerLinks,
        recycleBin,
        restoreFromRecycleBin,
        restoreRecycleEntries,
        deleteRecycleEntry,
        emptyRecycleBin,
        togglePin,
        reorderLinks,
        moveLinkToEdge,
        sortCategoryLinks,
        reorderPinnedLinks,
        movePinnedLinkToEdge,
        deleteCategory,
        deleteCategories,
        importData
    };
};
