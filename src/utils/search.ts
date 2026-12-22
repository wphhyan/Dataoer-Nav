import { LinkItem } from '../types';
import { getPinyinMatchRanges, getPinyinRevision, isPinyinLoaded, toPinyinFull, toPinyinInitials } from './pinyin';

export { ensurePinyinLoaded } from './pinyin';

export interface SearchOptions {
    pinyin?: boolean;
    includeTags?: boolean;
}

export interface ParsedSearchQuery {
    groups: string[][];
    terms: string[];
    exactTitle: string;
}

const FIELD_WEIGHTS = {
    title: 100,
    tag: 72,
    description: 44,
    note: 28,
    url: 18,
    route: 10
} as const;

export function parseSearchQuery(query: string): ParsedSearchQuery {
    const groups: string[][] = [];
    let current: string[] = [];
    for (const match of query.matchAll(/"([^"]*)"|“([^”]*)”|([|｜])|([^\s,，、|｜"“”]+)/g)) {
        if (match[3]) {
            if (current.length) groups.push(current);
            current = [];
            continue;
        }
        const term = (match[1] ?? match[2] ?? match[4] ?? '').trim().toLowerCase();
        if (term && !current.includes(term)) current.push(term);
    }
    if (current.length) groups.push(current);
    return {
        groups,
        terms: [...new Set(groups.flat())],
        exactTitle: groups.length === 1 ? groups[0].join(' ') : ''
    };
}

const isPinyinToken = (token: string): boolean => /^[a-z0-9]{2,}$/.test(token);

export function queryNeedsPinyin(query: string | ParsedSearchQuery): boolean {
    return (typeof query === 'string' ? parseSearchQuery(query) : query).terms.some(isPinyinToken);
}

interface IndexedField {
    text: string;
    lower: string;
    weight: number;
    isTag?: boolean;
    pinyin?: { revision: number; full: string; initials: string };
}

interface IndexedLink {
    title: string;
    fields: IndexedField[];
}

const searchIndex = new WeakMap<LinkItem, IndexedLink>();
const containsHan = /[\u4e00-\u9fff]/;

function getIndexedLink(link: LinkItem): IndexedLink {
    const cached = searchIndex.get(link);
    if (cached) return cached;
    const fields: IndexedField[] = [];
    const addField = (text: string | undefined, weight: number, isTag = false) => {
        if (typeof text === 'string' && text) fields.push({ text, lower: text.toLowerCase(), weight, ...(isTag ? { isTag: true } : {}) });
    };
    addField(link.title, FIELD_WEIGHTS.title);
    if (Array.isArray(link.tags)) link.tags.forEach(tag => addField(tag, FIELD_WEIGHTS.tag, true));
    addField(link.description, FIELD_WEIGHTS.description);
    addField(link.note, FIELD_WEIGHTS.note);
    addField(link.url, FIELD_WEIGHTS.url);
    if (Array.isArray(link.routes)) {
        for (const route of link.routes) {
            addField(route.name, FIELD_WEIGHTS.route);
            addField(route.url, FIELD_WEIGHTS.route);
        }
    }
    const indexed = { title: link.title.toLowerCase(), fields };
    searchIndex.set(link, indexed);
    return indexed;
}

function getFieldPinyin(field: IndexedField) {
    const revision = getPinyinRevision();
    if (field.pinyin?.revision === revision) return field.pinyin;
    const ascii = containsHan.test(field.text) ? null : field.lower.replace(/[^a-z0-9]/g, '');
    field.pinyin = { revision, full: ascii ?? toPinyinFull(field.text), initials: ascii ?? toPinyinInitials(field.text) };
    return field.pinyin;
}

function scoreIndexedToken(indexed: IndexedLink, token: string, enablePinyin: boolean, includeTags: boolean): number {
    let best = 0;
    const tryPinyin = enablePinyin && isPinyinToken(token);
    for (const field of indexed.fields) {
        if (!includeTags && field.isTag) continue;
        if (best >= Math.round(field.weight * 1.4)) break;
        let score = 0;
        if (field.lower === token) score = Math.round(field.weight * 1.4);
        else if (field.lower.startsWith(token)) score = Math.round(field.weight * 1.2);
        else if (field.lower.includes(token)) score = field.weight;
        else if (tryPinyin && best < Math.round(field.weight * 0.75)) {
            const pinyin = getFieldPinyin(field);
            if (pinyin.full.includes(token) || pinyin.initials.includes(token)) score = Math.round(field.weight * 0.75);
        }
        if (score > best) best = score;
    }
    return best;
}

function scoreIndexedLink(indexed: IndexedLink, query: ParsedSearchQuery, enablePinyin: boolean, includeTags: boolean): number {
    let best = 0;
    for (const group of query.groups) {
        let score = 0;
        for (const token of group) {
            const matched = scoreIndexedToken(indexed, token, enablePinyin, includeTags);
            if (!matched) {
                score = 0;
                break;
            }
            score += matched;
        }
        if (score > best) best = score;
    }
    return best > 0 && indexed.title === query.exactTitle ? best + 120 : best;
}

export function scoreLink(link: LinkItem, query: string | ParsedSearchQuery, options: SearchOptions = {}): number {
    const parsed = typeof query === 'string' ? parseSearchQuery(query) : query;
    if (!parsed.groups.length) return 0;
    return scoreIndexedLink(getIndexedLink(link), parsed, options.pinyin !== false && isPinyinLoaded(), options.includeTags !== false);
}

export function searchLinks(links: LinkItem[], query: string | ParsedSearchQuery, options: SearchOptions = {}): LinkItem[] {
    const parsed = typeof query === 'string' ? parseSearchQuery(query) : query;
    if (!parsed.groups.length) return links;
    const enablePinyin = options.pinyin !== false && isPinyinLoaded();
    const includeTags = options.includeTags !== false;
    const scored: Array<{ link: LinkItem; score: number }> = [];
    for (const link of links) {
        const score = scoreIndexedLink(getIndexedLink(link), parsed, enablePinyin, includeTags);
        if (score > 0) scored.push({ link, score });
    }
    scored.sort((left, right) => right.score - left.score);
    return scored.map(item => item.link);
}

export interface SearchTextPart {
    text: string;
    matched: boolean;
}

export function getSearchHighlightRanges(text: string, terms: string[], enablePinyin = true): Array<[number, number]> {
    if (!text || !terms.length) return [];
    const lower = text.toLowerCase();
    const ranges: Array<[number, number]> = [];
    const source: Array<[number, number]> | null = lower.length === text.length ? null : [];
    if (source) {
        let offset = 0;
        for (const character of text) {
            for (let index = 0; index < character.toLowerCase().length; index++) source.push([offset, offset + character.length]);
            offset += character.length;
        }
    }
    for (const term of terms) {
        if (!term) continue;
        let found = false;
        for (let index = lower.indexOf(term); index >= 0; index = lower.indexOf(term, index + term.length)) {
            found = true;
            ranges.push(source ? [source[index][0], source[index + term.length - 1][1]] : [index, index + term.length]);
        }
        if (!found && enablePinyin && isPinyinToken(term)) ranges.push(...getPinyinMatchRanges(text, term));
    }
    ranges.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
    const merged: Array<[number, number]> = [];
    for (const range of ranges) {
        const last = merged.at(-1);
        if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
        else merged.push(range);
    }
    return merged;
}

export function splitSearchText(text: string, terms: string[], enablePinyin = true, limit?: number): SearchTextPart[] {
    const ranges = getSearchHighlightRanges(text, terms, enablePinyin);
    if (!ranges.length) return [{ text, matched: false }];
    const start = limit && text.length > limit ? Math.max(0, ranges[0][0] - Math.floor(limit / 3)) : 0;
    const end = limit ? Math.min(text.length, Math.max(start + limit, ranges[0][1])) : text.length;
    const parts: SearchTextPart[] = [];
    if (start > 0) parts.push({ text: '…', matched: false });
    let cursor = start;
    for (const [rangeStart, rangeEnd] of ranges) {
        const from = Math.max(start, rangeStart);
        const to = Math.min(end, rangeEnd);
        if (from >= to) continue;
        if (from > cursor) parts.push({ text: text.slice(cursor, from), matched: false });
        parts.push({ text: text.slice(from, to), matched: true });
        cursor = to;
    }
    if (cursor < end) parts.push({ text: text.slice(cursor, end), matched: false });
    if (end < text.length) parts.push({ text: '…', matched: false });
    return parts;
}
