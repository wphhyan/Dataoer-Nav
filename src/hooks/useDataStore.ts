import { useState, useEffect, useCallback } from 'react';
import { LinkItem, Category, DEFAULT_CATEGORIES, INITIAL_LINKS } from '../types';
import { LOCAL_STORAGE_KEY, FAVICON_CACHE_KEY } from '../utils/constants';
import { isFaviconServiceUrl } from '../utils/iconUrl';
import { getCategoryCascadeIds, normalizeCategoryParents } from '../utils/categoryTree';
import { sanitizeLinkRoutes } from '../utils/linkRoutes';
import { normalizeSafeHttpUrl } from '../utils/urlSafety';
import { generateId } from '../utils/id';
import { safeGetJsonStorage, safeGetStorage, safeSetJsonStorage } from '../utils/storage';
import { useDialog } from '../components/ui/DialogProvider';

function moveArrayItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
    const next = list.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
}

export const useDataStore = () => {
    const [links, setLinks] = useState<LinkItem[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [isLoaded, setIsLoaded] = useState(false);
    const [hasPersistedData, setHasPersistedData] = useState(false);
    const { notify } = useDialog();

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
                let loadedLinks = parsed.links || INITIAL_LINKS;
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
        setLinks(newLinks);
        setCategories(newCategories);

        // 2. Save to Local Cache
        const saved = safeSetJsonStorage(LOCAL_STORAGE_KEY, { links: newLinks, categories: newCategories });
        if (!saved) {
            notify('本地浏览器缓存已满，当前改动将继续尝试云端同步', 'warning');
        }
    }, [notify]);

    const addLink = useCallback((data: Omit<LinkItem, 'id' | 'createdAt'>) => {
        const processedUrl = normalizeSafeHttpUrl(data.url);
        if (!processedUrl) {
            notify('仅支持 http:// 或 https:// 协议的链接', 'warning');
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

    const updateLink = useCallback((data: Omit<LinkItem, 'createdAt'>) => {
        const processedUrl = normalizeSafeHttpUrl(data.url);
        if (!processedUrl) {
            notify('仅支持 http:// 或 https:// 协议的链接', 'warning');
            return;
        }
        const sanitizedRoutes = sanitizeLinkRoutes(data.routes);
        const updated = links.map(l => (
            l.id === data.id
                ? {
                    ...l,
                    ...data,
                    url: processedUrl,
                    ...(sanitizedRoutes ? { routes: sanitizedRoutes } : { routes: undefined })
                }
                : l
        ));
        updateData(updated, categories);
    }, [links, categories, updateData, notify]);

    const deleteLink = useCallback((id: string) => {
        updateData(links.filter(l => l.id !== id), categories);
    }, [links, categories, updateData]);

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

    const deleteCategory = useCallback((catId: string) => {
        // 级联：删除父分类时，其子分类一并删除
        const removedIds = new Set(getCategoryCascadeIds(categories, [catId]));
        const newCats = categories.filter(c => !removedIds.has(c.id));
        if (newCats.length === 0) {
            notify('至少保留一个分类', 'warning');
            return;
        }
        const fallbackCategory = newCats.find(c => c.id === 'common') || newCats[0];
        const newLinks = links.map(l => removedIds.has(l.categoryId) ? { ...l, categoryId: fallbackCategory.id } : l);
        updateData(newLinks, newCats);
    }, [links, categories, updateData, notify]);

    const deleteCategories = useCallback((catIds: string[]) => {
        if (catIds.length === 0) return;

        // 级联：选中父分类时，其子分类一并删除
        const removedIds = new Set(getCategoryCascadeIds(categories, catIds));
        const newCats = categories.filter(c => !removedIds.has(c.id));
        if (newCats.length <= 0) {
            notify('至少保留一个分类', 'warning');
            return;
        }

        const fallbackCategory = newCats.find(c => c.id === 'common') || newCats[0];
        const newLinks = links.map(l => removedIds.has(l.categoryId) ? { ...l, categoryId: fallbackCategory.id } : l);
        updateData(newLinks, newCats);
    }, [links, categories, updateData, notify]);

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
            acc.push({
                ...link,
                url: safeUrl,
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
        updateLink,
        deleteLink,
        togglePin,
        reorderLinks,
        reorderPinnedLinks,
        deleteCategory,
        deleteCategories,
        importData
    };
};
