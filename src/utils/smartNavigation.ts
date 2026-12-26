import type { Category, LinkItem } from '../types';
import type { HealthResultMap } from './healthCheck';
import { filterOrganizer, type OrganizerFilter } from './organizer';
import { searchLinks } from './search';
import { getSafeHref } from './urlSafety';

const states: Record<string, OrganizerFilter> = {
  'is:pinned': 'pinned', 'is:dead': 'dead', 'is:untagged': 'noTags',
  'is:inactive': 'inactive', 'is:duplicate': 'exact'
};
const token = /^(?:[#@][^\s]+|domain:[\w.-]+|added:[1-9]\d{0,3}d|is:(?:pinned|dead|untagged|inactive|duplicate|frequent))$/i;

export function parseSmartQuery(value: string) {
  const filters: string[] = [];
  const text = value.replace(/(^|\s)("[^"]*"|“[^”]*”|\S+)/g, (match, space, word) => {
    if (!token.test(word)) return match;
    filters.push(word.toLowerCase());
    return space;
  }).trim();
  return { filters: [...new Set(filters)], text };
}

export function safeRule(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length <= 160 && !!raw.trim()
    && !/[:][/]|[?=&\r\n]|\S@|password|token|secret|api[_-]?key|密码|密钥/i.test(raw);
}

export function validatedAIQuery(raw: string) {
  const q = raw.trim();
  return safeRule(q) && q.split(/\s+/).every(word => token.test(word)) ? q : '';
}

export function storedRules(raw: unknown, max: number): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(safeRule))].slice(0, max) : [];
}

export function visitCount(counts: Record<string, number> | null, id: string) {
  const n = counts?.[id];
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
}

interface Context {
  categories: Category[];
  health: HealthResultMap;
  ignored: ReadonlySet<string>;
  visits: Record<string, number>;
  counts: Record<string, number>;
  pinyin: boolean;
  includeTags: boolean;
  now?: number;
}

export function smartResults(links: LinkItem[], query: string, context: Context) {
  const { health, ignored, visits, counts, categories, now = Date.now() } = context;
  const { filters, text } = parseSmartQuery(query);
  let rows = links;
  // Determine duplicates in the full allowed scope regardless of token order.
  if (filters.includes('is:duplicate')) rows = filterOrganizer(rows, 'exact', health, ignored, visits, now);
  for (const filter of filters) {
    if (filter === 'is:duplicate') continue;
    const arg = filter.slice(1);
    if (!context.includeTags && (filter.startsWith('#') || filter === 'is:untagged')) return [];
    if (filter.startsWith('#')) {
      rows = rows.filter(l => l.tags?.some(t => t.toLowerCase() === arg));
    } else if (filter.startsWith('@')) {
      const ids = new Set(categories.filter(c => c.name.toLowerCase() === arg).map(c => c.id));
      const children = categories.filter(c => c.parentId && ids.has(c.parentId));
      children.forEach(c => ids.add(c.id));
      rows = rows.filter(l => ids.has(l.categoryId));
    } else if (filter.startsWith('domain:')) {
      const host = filter.slice(7);
      rows = rows.filter(l => {
        const href = getSafeHref(l.url);
        if (!href) return false;
        const name = new URL(href).hostname;
        return name === host || name.endsWith('.' + host);
      });
    } else if (filter.startsWith('added:')) {
      const since = now - Number(filter.slice(6, -1)) * 86400000;
      rows = rows.filter(l => l.createdAt > 0 && l.createdAt >= since && l.createdAt <= now);
    } else if (filter === 'is:frequent') {
      rows = rows.filter(l => visitCount(counts, l.id));
    } else {
      rows = filterOrganizer(rows, states[filter], health, ignored, visits, now);
    }
  }
  if (text) rows = searchLinks(rows, text, { pinyin: context.pinyin, includeTags: context.includeTags });
  if (filters.includes('is:frequent')) return rows.sort((a,b) => visitCount(counts,b.id) - visitCount(counts,a.id));
  if (filters.some(f => f.startsWith('added:'))) return rows.sort((a,b) => b.createdAt - a.createdAt);
  return rows;
}
