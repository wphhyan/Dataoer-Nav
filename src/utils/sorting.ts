import { Category, LinkItem } from '../types';
import { getChildCategories, getSiblingCategories, isTopLevelCategory } from './categoryTree';

export type SortPreset = 'title' | 'url' | 'createdDesc' | 'createdAsc' | 'recent';

export function moveArrayItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  const next = list.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export const getLinkOrderValue = (link: LinkItem): number =>
  link.order !== undefined ? link.order : link.createdAt;

export const getPinnedOrderValue = (a: LinkItem, b: LinkItem): number => {
  if (a.pinnedOrder !== undefined && b.pinnedOrder !== undefined) {
    return a.pinnedOrder - b.pinnedOrder;
  }
  if (a.pinnedOrder !== undefined) return -1;
  if (b.pinnedOrder !== undefined) return 1;
  return a.createdAt - b.createdAt;
};

/**
 * 在指定分类内重排链接顺序：
 * - 若传入 visibleOrderedIds 且仅为该分类子集（如开启标签筛选），
 *   仅交换可见项各自占用的排序槽位，绝不打乱隐藏项的相对顺序。
 * - 若未传入或覆盖整个分类，则按 0..n-1 归一化写入 order。
 */
export function reorderLinksPreservingHidden(
  allLinks: LinkItem[],
  categoryId: string,
  activeId: string,
  overId: string,
  visibleOrderedIds?: string[]
): LinkItem[] {
  if (activeId === overId) return allLinks;

  const categoryLinks = allLinks
    .filter((link) => categoryId === 'all' || link.categoryId === categoryId)
    .slice()
    .sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));

  if (categoryLinks.length < 2) return allLinks;

  const visibleSet = visibleOrderedIds && visibleOrderedIds.length > 0
    ? new Set(visibleOrderedIds)
    : null;
  const isPartialView = Boolean(
    visibleSet && categoryLinks.some((link) => !visibleSet.has(link.id))
  );

  if (isPartialView && visibleSet) {
    const visibleLinks = categoryLinks.filter((link) => visibleSet.has(link.id));
    const activeIndex = visibleLinks.findIndex((link) => link.id === activeId);
    const overIndex = visibleLinks.findIndex((link) => link.id === overId);
    if (activeIndex === -1 || overIndex === -1) return allLinks;

    // 先为整个分类计算当前稳定的槽位索引（0..n-1），确保无 order / 重复 order 时交换仍精确
    const slotById = new Map<string, number>();
    categoryLinks.forEach((link, idx) => slotById.set(link.id, idx));

    const reorderedVisible = moveArrayItem(visibleLinks, activeIndex, overIndex);
    const visibleSlots = visibleLinks.map((link) => slotById.get(link.id) ?? 0);
    const nextOrderById = new Map<string, number>(slotById);
    reorderedVisible.forEach((link, idx) => {
      nextOrderById.set(link.id, visibleSlots[idx]);
    });

    const updated = allLinks.map((link) => {
      const nextOrder = nextOrderById.get(link.id);
      return nextOrder !== undefined ? { ...link, order: nextOrder } : link;
    });
    return updated.sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));
  }

  const activeIndex = categoryLinks.findIndex((link) => link.id === activeId);
  const overIndex = categoryLinks.findIndex((link) => link.id === overId);
  if (activeIndex === -1 || overIndex === -1) return allLinks;

  const reorderedCategoryLinks = moveArrayItem(categoryLinks, activeIndex, overIndex);
  const orderMap = new Map<string, number>();
  reorderedCategoryLinks.forEach((link, idx) => orderMap.set(link.id, idx));

  const updated = allLinks.map((link) => {
    const nextOrder = orderMap.get(link.id);
    return nextOrder !== undefined ? { ...link, order: nextOrder } : link;
  });
  return updated.sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));
}

export function reorderPinnedLinksList(
  allLinks: LinkItem[],
  activeId: string,
  overId: string
): LinkItem[] {
  if (activeId === overId) return allLinks;

  const pinnedLinksList = allLinks
    .filter((link) => link.pinned)
    .slice()
    .sort(getPinnedOrderValue);

  const activeIndex = pinnedLinksList.findIndex((link) => link.id === activeId);
  const overIndex = pinnedLinksList.findIndex((link) => link.id === overId);
  if (activeIndex === -1 || overIndex === -1) return allLinks;

  const reordered = moveArrayItem(pinnedLinksList, activeIndex, overIndex);
  const pinnedOrderMap = new Map<string, number>();
  reordered.forEach((link, idx) => pinnedOrderMap.set(link.id, idx));

  const updated = allLinks.map((link) =>
    link.pinned ? { ...link, pinnedOrder: pinnedOrderMap.get(link.id) } : link
  );
  return updated.sort((a, b) => {
    if (a.pinned && b.pinned) return (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0);
    if (a.pinned) return -1;
    if (b.pinned) return 1;
    return getLinkOrderValue(a) - getLinkOrderValue(b);
  });
}

export function moveCategoryLinkToEdge(
  allLinks: LinkItem[],
  categoryId: string,
  linkId: string,
  edge: 'top' | 'bottom',
  visibleOrderedIds?: string[]
): LinkItem[] {
  const scope = visibleOrderedIds && visibleOrderedIds.length > 0
    ? allLinks
        .filter((link) => (categoryId === 'all' || link.categoryId === categoryId) && visibleOrderedIds.includes(link.id))
        .slice()
        .sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b))
    : allLinks
        .filter((link) => categoryId === 'all' || link.categoryId === categoryId)
        .slice()
        .sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));

  if (scope.length < 2) return allLinks;
  const target = edge === 'top' ? scope[0] : scope[scope.length - 1];
  if (!target || target.id === linkId) return allLinks;
  return reorderLinksPreservingHidden(allLinks, categoryId, linkId, target.id, visibleOrderedIds);
}

/**
 * 将链接移动到当前分类（或可见子集）内的指定 1-based 序号位置。
 * 超出范围的序号会自动夹紧到 [1, scope.length]。
 */
export function moveCategoryLinkToPosition(
  allLinks: LinkItem[],
  categoryId: string,
  linkId: string,
  targetPositionOneBased: number,
  visibleOrderedIds?: string[]
): LinkItem[] {
  if (!Number.isFinite(targetPositionOneBased)) return allLinks;
  const visibleSet = visibleOrderedIds && visibleOrderedIds.length > 0
    ? new Set(visibleOrderedIds)
    : null;
  const scope = allLinks
    .filter((link) => (categoryId === 'all' || link.categoryId === categoryId) && (!visibleSet || visibleSet.has(link.id)))
    .slice()
    .sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));

  if (scope.length < 2) return allLinks;
  const clampedIndex = Math.max(0, Math.min(scope.length - 1, Math.floor(targetPositionOneBased) - 1));
  const target = scope[clampedIndex];
  if (!target || target.id === linkId) return allLinks;
  return reorderLinksPreservingHidden(allLinks, categoryId, linkId, target.id, visibleOrderedIds);
}

export function movePinnedLinkItemToEdge(
  allLinks: LinkItem[],
  linkId: string,
  edge: 'top' | 'bottom'
): LinkItem[] {
  const pinnedList = allLinks
    .filter((link) => link.pinned)
    .slice()
    .sort(getPinnedOrderValue);

  if (pinnedList.length < 2) return allLinks;
  const target = edge === 'top' ? pinnedList[0] : pinnedList[pinnedList.length - 1];
  if (!target || target.id === linkId) return allLinks;
  return reorderPinnedLinksList(allLinks, linkId, target.id);
}

const normalizeUrlForSort = (rawUrl: string): string => {
  try {
    const withProtocol = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const parsed = new URL(withProtocol);
    return `${parsed.hostname.replace(/^www\./i, '').toLowerCase()}${parsed.pathname.toLowerCase()}`;
  } catch {
    return rawUrl.toLowerCase();
  }
};

export function captureCategoryOrderSnapshot(
  allLinks: LinkItem[],
  categoryId: string
): Map<string, number | undefined> {
  const snapshot = new Map<string, number | undefined>();
  for (const link of allLinks) {
    if (categoryId === 'all' || link.categoryId === categoryId) {
      snapshot.set(link.id, link.order);
    }
  }
  return snapshot;
}

export function restoreCategoryOrderSnapshot(
  currentLinks: LinkItem[],
  snapshot: Map<string, number | undefined>
): LinkItem[] {
  if (snapshot.size === 0) return currentLinks;
  let changed = false;
  const restored = currentLinks.map((link) => {
    if (!snapshot.has(link.id)) return link;
    const prevOrder = snapshot.get(link.id);
    if (link.order === prevOrder) return link;
    changed = true;
    if (prevOrder === undefined) {
      const next = { ...link };
      delete next.order;
      return next;
    }
    return { ...link, order: prevOrder };
  });
  if (!changed) return currentLinks;
  return restored.sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));
}

export function capturePinnedOrderSnapshot(
  allLinks: LinkItem[]
): Map<string, number | undefined> {
  const snapshot = new Map<string, number | undefined>();
  for (const link of allLinks) {
    if (link.pinned) {
      snapshot.set(link.id, link.pinnedOrder);
    }
  }
  return snapshot;
}

export function restorePinnedOrderSnapshot(
  currentLinks: LinkItem[],
  snapshot: Map<string, number | undefined>
): LinkItem[] {
  if (snapshot.size === 0) return currentLinks;
  let changed = false;
  const restored = currentLinks.map((link) => {
    if (!link.pinned || !snapshot.has(link.id)) return link;
    const prevPinnedOrder = snapshot.get(link.id);
    if (link.pinnedOrder === prevPinnedOrder) return link;
    changed = true;
    if (prevPinnedOrder === undefined) {
      const next = { ...link };
      delete next.pinnedOrder;
      return next;
    }
    return { ...link, pinnedOrder: prevPinnedOrder };
  });
  if (!changed) return currentLinks;
  return restored.sort((a, b) => {
    if (a.pinned && b.pinned) return getPinnedOrderValue(a, b);
    if (a.pinned) return -1;
    if (b.pinned) return 1;
    return getLinkOrderValue(a) - getLinkOrderValue(b);
  });
}

export function sortCategoryLinksByPreset(
  allLinks: LinkItem[],
  categoryId: string,
  preset: SortPreset,
  recentOrderIds: string[] = [],
  visibleOrderedIds?: string[]
): LinkItem[] {
  const categoryLinks = allLinks
    .filter((link) => categoryId === 'all' || link.categoryId === categoryId)
    .slice()
    .sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));

  if (categoryLinks.length < 2) return allLinks;

  const visibleSet = visibleOrderedIds && visibleOrderedIds.length > 0
    ? new Set(visibleOrderedIds)
    : null;
  const isPartialView = Boolean(
    visibleSet && categoryLinks.some((link) => !visibleSet.has(link.id))
  );

  const targetLinks = isPartialView && visibleSet
    ? categoryLinks.filter((link) => visibleSet.has(link.id))
    : categoryLinks;

  if (targetLinks.length < 2) return allLinks;

  const currentRank = new Map<string, number>();
  targetLinks.forEach((link, idx) => currentRank.set(link.id, idx));

  const recentRank = new Map<string, number>();
  recentOrderIds.forEach((id, idx) => {
    if (!recentRank.has(id)) recentRank.set(id, idx);
  });

  const sorted = targetLinks.slice().sort((a, b) => {
    let diff = 0;
    if (preset === 'title') {
      diff = a.title.localeCompare(b.title, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
    } else if (preset === 'url') {
      diff = normalizeUrlForSort(a.url).localeCompare(normalizeUrlForSort(b.url), 'en', { numeric: true, sensitivity: 'base' });
    } else if (preset === 'createdDesc') {
      diff = (b.createdAt ?? 0) - (a.createdAt ?? 0);
    } else if (preset === 'createdAsc') {
      diff = (a.createdAt ?? 0) - (b.createdAt ?? 0);
    } else if (preset === 'recent') {
      const ra = recentRank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const rb = recentRank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      diff = ra - rb;
    }
    return diff !== 0 ? diff : (currentRank.get(a.id) ?? 0) - (currentRank.get(b.id) ?? 0);
  });

  const orderMap = new Map<string, number>();
  if (isPartialView && visibleSet) {
    const slotById = new Map<string, number>();
    categoryLinks.forEach((link, idx) => slotById.set(link.id, idx));
    const visibleSlots = targetLinks.map((link) => slotById.get(link.id) ?? 0);
    categoryLinks.forEach((link, idx) => orderMap.set(link.id, idx));
    sorted.forEach((link, idx) => orderMap.set(link.id, visibleSlots[idx]));
  } else {
    sorted.forEach((link, idx) => orderMap.set(link.id, idx));
  }

  const updated = allLinks.map((link) => {
    const nextOrder = orderMap.get(link.id);
    return nextOrder !== undefined ? { ...link, order: nextOrder } : link;
  });
  return updated.sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));
}

/**
 * 仅在同级分类内重排（禁止把子分类拖入其他父分类）。
 * 重排后重建紧凑数组：顶级分类紧随其自身子分类。
 */
export function reorderCategoriesWithinSiblings(
  categories: Category[],
  activeId: string,
  overId: string
): Category[] {
  if (activeId === overId) return categories;

  const active = categories.find((c) => c.id === activeId);
  const over = categories.find((c) => c.id === overId);
  if (!active || !over) return categories;

  const activeIsTop = isTopLevelCategory(categories, active);
  const overIsTop = isTopLevelCategory(categories, over);
  if (activeIsTop !== overIsTop) return categories;
  if (!activeIsTop && active.parentId !== over.parentId) return categories;

  const siblings = getSiblingCategories(categories, active);
  const fromIndex = siblings.findIndex((c) => c.id === activeId);
  const toIndex = siblings.findIndex((c) => c.id === overId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return categories;

  const reorderedSiblings = moveArrayItem(siblings, fromIndex, toIndex);
  const siblingIds = new Set(siblings.map((c) => c.id));
  let cursor = 0;

  // 在原数组中按原同级槽位替换顺序，保持其他层级相对位置稳定
  const replaced = categories.map((cat) => {
    if (!siblingIds.has(cat.id)) return cat;
    const next = reorderedSiblings[cursor++];
    return next ?? cat;
  });

  // 额外保证顶级分类的子分类紧随其后（树形紧凑）
  const result: Category[] = [];
  const placed = new Set<string>();
  const topLevels = replaced.filter((c) => isTopLevelCategory(replaced, c));
  for (const parent of topLevels) {
    result.push(parent);
    placed.add(parent.id);
    for (const child of getChildCategories(replaced, parent.id)) {
      if (!placed.has(child.id)) {
        result.push(child);
        placed.add(child.id);
      }
    }
  }
  for (const cat of replaced) {
    if (!placed.has(cat.id)) result.push(cat);
  }
  return result;
}

export function moveCategoryToEdgeWithinSiblings(
  categories: Category[],
  categoryId: string,
  edge: 'top' | 'bottom'
): Category[] {
  const cat = categories.find((c) => c.id === categoryId);
  if (!cat) return categories;
  const siblings = getSiblingCategories(categories, cat);
  if (siblings.length < 2) return categories;
  const target = edge === 'top' ? siblings[0] : siblings[siblings.length - 1];
  if (!target || target.id === categoryId) return categories;
  return reorderCategoriesWithinSiblings(categories, categoryId, target.id);
}
