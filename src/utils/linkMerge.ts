import { LinkItem, LinkRoute } from '../types';

// Exact identity for automatic deduplication. Preserve fragments, query and trailing slash.
export const bookmarkUrlKey = (url: string) => url.trim();

export function getDuplicateLinkGroups<T extends Pick<LinkItem, 'url'>>(links: T[]): T[][] {
  const byUrl = new Map<string, T[]>();
  for (const link of links) {
    const key = bookmarkUrlKey(link.url);
    if (!key) continue;
    const group = byUrl.get(key);
    if (group) group.push(link);
    else byUrl.set(key, [link]);
  }
  return [...byUrl.values()].filter(group => group.length > 1);
}

const normalizeTagKey = (tag: string) => tag.trim().toLowerCase();

/**
 * 智能合并一组重复链接：
 * - 保留 primary 的 id、categoryId、order、url 与标题（若 primary 标题为空则回退首个非空标题）
 * - 合并所有重复项的 tags（大小写不敏感去重）、routes（按 name+url 去重）、pinned 状态与最早 createdAt
 * - description / note 若主项为空则自动补全首个非空值
 */
export function mergeDuplicateLinkGroup(primary: LinkItem, duplicates: LinkItem[], hiddenCategories?: ReadonlySet<string>): LinkItem {
  const others = duplicates.filter((item) => item.id !== primary.id);
  if (others.length === 0) return primary;

  const seenTags = new Set<string>();
  const mergedTags: string[] = [];
  for (const source of [primary, ...others]) {
    for (const rawTag of source.tags || []) {
      const trimmed = rawTag.trim();
      if (!trimmed) continue;
      const key = normalizeTagKey(trimmed);
      if (!seenTags.has(key)) {
        seenTags.add(key);
        mergedTags.push(trimmed);
      }
    }
  }

  const seenRoutes = new Set<string>();
  const mergedRoutes: LinkRoute[] = [];
  for (const source of [primary, ...others]) {
    for (const route of source.routes || []) {
      const url = route.url?.trim();
      const name = route.name?.trim();
      if (!url || !name) continue;
      const key = JSON.stringify([name.toLowerCase(), url]);
      if (!seenRoutes.has(key)) {
        seenRoutes.add(key);
        mergedRoutes.push({ ...route, name, url });
      }
    }
  }

  const firstNonEmpty = (getter: (item: LinkItem) => string | undefined): string | undefined => {
    for (const source of [primary, ...others]) {
      const val = getter(source)?.trim();
      if (val) return val;
    }
    return undefined;
  };

  const earliestCreatedAt = Math.min(
    ...[primary, ...others].map((item) => item.createdAt).filter((v) => Number.isFinite(v))
  );

  const anyPinned = [primary, ...others].some((item) => Boolean(item.pinned));

  return {
    ...primary,
    hidden: [primary, ...others].some(link => link.hidden || hiddenCategories?.has(link.categoryId)) || undefined,
    title: firstNonEmpty((i) => i.title) || primary.title,
    description: firstNonEmpty((i) => i.description),
    note: firstNonEmpty((i) => i.note),
    icon: firstNonEmpty((i) => i.icon),
    tags: mergedTags.length > 0 ? mergedTags : undefined,
    routes: mergedRoutes.length > 0 ? mergedRoutes : undefined,
    pinned: anyPinned || undefined,
    createdAt: Number.isFinite(earliestCreatedAt) ? earliestCreatedAt : primary.createdAt,
  };
}

export function mergeDuplicateLinksByGroups(
  allLinks: LinkItem[],
  groups: LinkItem[][],
  hiddenCategories?: ReadonlySet<string>
): { links: LinkItem[]; mergedCount: number } {
  const removeIds = new Set<string>();
  const replacements = new Map<string, LinkItem>();

  for (const group of groups) {
    if (group.length < 2) continue;
    const [primary, ...rest] = group;
    const merged = mergeDuplicateLinkGroup(primary, rest, hiddenCategories);
    replacements.set(primary.id, merged);
    for (const dup of rest) {
      removeIds.add(dup.id);
    }
  }

  if (removeIds.size === 0) {
    return { links: allLinks, mergedCount: 0 };
  }

  const nextLinks = allLinks
    .filter((link) => !removeIds.has(link.id))
    .map((link) => replacements.get(link.id) ?? link);

  return { links: nextLinks, mergedCount: removeIds.size };
}
