import type { LinkItem } from '../types';
import type { HealthResultMap } from './healthCheck';
import { bookmarkUrlKey } from './linkMerge';
import { extractHostKey, normalizeUrlForCompare } from './linkHelpers';
import { MAX_TAG_LENGTH, MAX_LINK_TAGS, normalizeTag, normalizeTags } from './tags';
import { PRIVATE_CATEGORY_ID } from './constants';

export type TagMode = 'add' | 'remove' | 'replace' | 'rename';
export const filterKeys = ['all', 'noTags', 'noIcon', 'noDescription', 'pinned', 'dead', 'timeout', 'inactive', 'exact', 'similar', 'domain'] as const;
export type OrganizerFilter = typeof filterKeys[number];

export function planTags(links: LinkItem[], ids: ReadonlySet<string>, mode: TagMode, input: string, target = '') {
  const parts = input.split(/[,，、;；\n]+/);
  const tags = normalizeTags(parts);
  const tooLong = (value: string) => value.trim().replace(/^#+/, '').replace(/\s+/g, ' ').length > MAX_TAG_LENGTH;
  const exceeded = parts.some(tooLong) || (mode === 'rename' && tooLong(target)) ||
    new Set(parts.map(normalizeTag).filter(Boolean).map(tag => tag.toLowerCase())).size > MAX_LINK_TAGS;
  const source = new Set(tags.map(tag => tag.toLowerCase()));
  const destination = normalizeTag(target);
  let changed = 0;
  let full = 0;
  let unchanged = 0;
  const valid = !exceeded && tags.length > 0 && (mode !== 'rename' || Boolean(destination && !/[,，、;；]/.test(target)));
  if (!valid) return { next: links, changed, full, unchanged, valid, exceeded };
  const next = links.map(link => {
    if (!ids.has(link.id) || link.categoryId === PRIVATE_CATEGORY_ID) return link;
    const old = link.tags || [];
    const matches = (tag: string) => source.has(tag.toLowerCase());
    if ((mode === 'rename' || mode === 'remove') && !old.some(matches)) {
      unchanged++;
      return link;
    }
    const candidates = mode === 'add' ? [...old, ...tags]
      : mode === 'remove' ? old.filter(tag => !matches(tag))
      : mode === 'rename' ? old.map(tag => matches(tag) ? destination : tag) : tags;
    const normalized = normalizeTags(candidates);
    if (mode === 'add' && normalized.length === MAX_LINK_TAGS &&
        tags.some(tag => !normalized.some(t => t.toLowerCase() === tag.toLowerCase()))) {
      full++;
      return link;
    }
    if (old.length === normalized.length && old.every((tag, i) => tag === normalized[i])) {
      unchanged++;
      return link;
    }
    changed++;
    return { ...link, tags: normalized.length ? normalized : undefined };
  });
  return { next: changed ? next : links, changed, full, unchanged, valid, exceeded };
}

export function filterOrganizer(links: LinkItem[], filter: OrganizerFilter, health: HealthResultMap,
  ignored: ReadonlySet<string>, visits: Record<string, number>, now = Date.now()): LinkItem[] {
  if (filter === 'all') return links;
  if (filter === 'exact' || filter === 'similar' || filter === 'domain') {
    // Similar and same-host groups are hints only. Never use these keys for destructive merging.
    const groups = new Map<string, LinkItem[]>();
    for (const link of links) {
      const key = filter === 'exact' ? bookmarkUrlKey(link.url)
        : filter === 'similar' ? normalizeUrlForCompare(link.url) : extractHostKey(link.url);
      if (!key) continue;
      const group = groups.get(key);
      if (group) group.push(link);
      else groups.set(key, [link]);
    }
    return [...groups.values()].filter(group => {
      if (group.length < 2) return false;
      if (filter === 'exact') return true;
      const key = filter === 'similar' ? bookmarkUrlKey : normalizeUrlForCompare;
      const first = key(group[0].url);
      return group.some(link => key(link.url) !== first);
    }).flat();
  }
  return links.filter(link => {
    switch (filter) {
      case 'noIcon': return !link.icon?.trim();
      case 'noDescription': return !link.description?.trim();
      case 'noTags': return !link.tags?.length;
      case 'pinned': return link.pinned;
      case 'inactive': return Number.isFinite(visits[link.id]) && visits[link.id] > 0 && now - visits[link.id] >= 90 * 86400000;
      case 'timeout':
      case 'dead': return !ignored.has(link.id) && health[link.id]?.state === filter;
    }
  });
}

export function planMove(links: LinkItem[], ids: ReadonlySet<string>, target: string, hidden: ReadonlySet<string>) {
  let changed = 0;
  let protectedCount = 0;
  const next = links.map(link => {
    if (!target || target === PRIVATE_CATEGORY_ID || !ids.has(link.id) || link.categoryId === PRIVATE_CATEGORY_ID || link.categoryId === target) return link;
    changed++;
    const protect = !link.hidden && hidden.has(link.categoryId) && !hidden.has(target);
    if (protect) protectedCount++;
    return { ...link, categoryId: target, ...(protect ? { hidden: true } : {}) };
  });
  return { next: changed ? next : links, changed, protectedCount };
}
