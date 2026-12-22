import { useState, useEffect, useCallback, useRef } from 'react';
import { LinkItem, Category, DEFAULT_CATEGORIES, INITIAL_LINKS } from '../types';
import { LOCAL_STORAGE_KEY, FAVICON_CACHE_KEY } from '../utils/constants';
import { isFaviconServiceUrl } from '../utils/iconUrl';
import { getCategoryCascadeIds, normalizeCategoryParents } from '../utils/categoryTree';
import { sanitizeLinkRoutes } from '../utils/linkRoutes';
import { normalizeSafeHttpUrl } from '../utils/urlSafety';
import { generateId } from '../utils/id';
import { safeGetJsonStorage, safeGetStorage, safeSetJsonStorage } from '../utils/storage';
import { createCoalescedStorageWriter, type CoalescedStorageWriter } from '../utils/localPersistence';
import { useDialog } from '../components/ui/DialogProvider';
import { translate } from '../i18n';
import { normalizeTags } from '../utils/tags';
import {
    RECYCLE_BIN_KEY,
    RecycleBinEntry,
    appendToRecycleBin,
    pruneRecycleBin,
    removeRecycleEntry
} from '../utils/recycleBin';

function moveArrayItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
    const next = list.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
}

export const useDataStore = () => {
    const [links, setLinks] = useState<LinkItem[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [recycleBin, setRecycleBin] = useState<RecycleBinEntry[]>([]);
    const [isLoaded, setIsLoaded] = useState(false);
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

    const storageWriterRef = useRef<CoalescedStorageWriter<{ links: LinkItem[]; categories: Category[] }> | null>(null);
    if (!storageWriterRef.current) {
        storageWriterRef.current = createCoalescedStorageWriter<{ links: LinkItem[]; categories: Category[] }>({
            key: LOCAL_STORAGE_KEY,
            onError: () => {
                notifyRef.current(translate('dataStore.storageFull'), 'warning');
            }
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
        const stored = safeGetStorage(LOCAL_STORAGE_KEY);
        setHasPersistedData(Boolean(stored));
        if (stored) {
            try {
                const parsed = JSON.parse(stored);
                let loadedCategories = parsed.categories && parsed.categories.length > 0
                    ? parsed.categories
                    : DEFAULT_CATEGORIES;

                // 层级兜底：清掉失效 / 自指 / 会导致三级的 parentId
                loadedCategories = normalizeCategoryParents(loadedCategories);

                // 如果"常用推荐"分类存在，确保它是第一个分类
                const commonIndex = loadedCategories.findIndex((c: Category) => c.id === 'common');
                if (commonIndex > 0) {
                    const commonCategory = loadedCategories[commonIndex];
                    loadedCategories = [
                        commonCategory,
                        ...loadedCategories.slice(0, commonIndex),
                        ...loadedCategories.slice(commonIndex + 1)
                    ];
                }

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
            } catch (e) {
                setLinks(INITIAL_LINKS);
                setCategories(DEFAULT_CATEGORIES);
                setHasPersistedData(false);
            }
        } else {
            setLinks(INITIAL_LINKS);
            setCategories(DEFAULT_CATEGORIES);
        }
        setIsLoaded(true);
    }, [loadLinkIcons]);

    const updateData = useCallback((newLinks: LinkItem[], newCategories: Category[]) => {
        // 1. Optimistic UI Update
        linksRef.current = newLinks;
        categoriesRef.current = newCategories;
        setLinks(newLinks);
        setCategories(newCategories);

        // 2. Coalesced idle write to Local Cache (auto-flushed on hide/unload)
        storageWriterRef.current?.write({ links: newLinks, categories: newCategories });
    }, []);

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
        const removed = links.filter(link => idSet.has(link.id));
        if (removed.length === 0) return [];
        const previousIds = new Set(recycleBin.map(entry => entry.id));
        const nextBin = appendToRecycleBin(recycleBin, removed);
        persistRecycleBin(nextBin);
        updateData(links.filter(link => !idSet.has(link.id)), categories);
        return nextBin.filter(entry => !previousIds.has(entry.id));
    }, [links, categories, recycleBin, persistRecycleBin, updateData]);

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

    const reorderLinks = useCallback((activeId: string, overId: string, selectedCategory: string) => {
        if (activeId === overId) return;

        const getOrderValue = (link: LinkItem) => (
            link.order !== undefined ? link.order : link.createdAt
        );

        const categoryLinks = links
            .filter(link => selectedCategory === 'all' || link.categoryId === selectedCategory)
            .slice()
            .sort((a, b) => getOrderValue(a) - getOrderValue(b));

        const activeIndex = categoryLinks.findIndex(link => link.id === activeId);
        const overIndex = categoryLinks.findIndex(link => link.id === overId);

        if (activeIndex !== -1 && overIndex !== -1) {
            const reorderedCategoryLinks = moveArrayItem<LinkItem>(categoryLinks, activeIndex, overIndex);
            const updatedLinks = links.map(link => {
                const reorderedIndex = reorderedCategoryLinks.findIndex(l => l.id === link.id);
                if (reorderedIndex !== -1) {
                    return { ...link, order: reorderedIndex };
                }
                return link;
            });
            updatedLinks.sort((a, b) => getOrderValue(a) - getOrderValue(b));
            updateData(updatedLinks, categories);
        }
    }, [links, categories, updateData]);

    const reorderPinnedLinks = useCallback((activeId: string, overId: string) => {
        if (activeId === overId) return;

        const pinnedLinksList = links
            .filter(link => link.pinned)
            .slice()
            .sort((a, b) => {
                if (a.pinnedOrder !== undefined && b.pinnedOrder !== undefined) {
                    return a.pinnedOrder - b.pinnedOrder;
                }
                if (a.pinnedOrder !== undefined) return -1;
                if (b.pinnedOrder !== undefined) return 1;
                return a.createdAt - b.createdAt;
            });
        const activeIndex = pinnedLinksList.findIndex(link => link.id === activeId);
        const overIndex = pinnedLinksList.findIndex(link => link.id === overId);

        if (activeIndex !== -1 && overIndex !== -1) {
            const reorderedPinnedLinks = moveArrayItem<LinkItem>(pinnedLinksList, activeIndex, overIndex);
            const pinnedOrderMap = new Map<string, number>();
            reorderedPinnedLinks.forEach((link, index) => {
                pinnedOrderMap.set(link.id, index);
            });

            const updatedLinks = links.map(link => {
                if (link.pinned) {
                    return { ...link, pinnedOrder: pinnedOrderMap.get(link.id) };
                }
                return link;
            });

            updatedLinks.sort((a, b) => {
                if (a.pinned && b.pinned) {
                    return (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0);
                }
                if (a.pinned) return -1;
                if (b.pinned) return 1;
                const aOrder = a.order !== undefined ? a.order : a.createdAt;
                const bOrder = b.order !== undefined ? b.order : b.createdAt;
                return aOrder - bOrder;
            });
            updateData(updatedLinks, categories);
        }
    }, [links, categories, updateData]);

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

        const sanitizedLinks = newLinks.reduce<LinkItem[]>((acc, link) => {
            const safeUrl = normalizeSafeHttpUrl(link.url);
            if (!safeUrl) return acc;
            const routes = sanitizeLinkRoutes(link.routes);
            const tags = normalizeTags(link.tags);
            acc.push({
                ...link,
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
        addLink,
        addLinks,
        updateLink,
        deleteLink,
        trashLinks,
        recycleBin,
        restoreFromRecycleBin,
        restoreRecycleEntries,
        deleteRecycleEntry,
        emptyRecycleBin,
        togglePin,
        reorderLinks,
        reorderPinnedLinks,
        deleteCategory,
        deleteCategories,
        importData
    };
};
