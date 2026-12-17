import { LinkItem } from '../types';

export const MAX_LINK_TAGS = 20;
export const MAX_TAG_LENGTH = 24;

/** 规范化单个标签：去除 # 前缀与多余空白，超长截断 */
export function normalizeTag(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH);
    return cleaned;
}

/**
 * 规范化标签数组；也接受用逗号（中英文）、顿号、换行分隔的字符串。
 * 同一标签大小写不同只保留第一次出现的写法。
 */
export function normalizeTags(input: unknown): string[] {
    let rawList: unknown[] = [];
    if (Array.isArray(input)) {
        rawList = input;
    } else if (typeof input === 'string') {
        rawList = input.split(/[,，、;；\s]+/);
    }

    const result: string[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
        const tag = normalizeTag(item);
        if (!tag) continue;
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(tag);
        if (result.length >= MAX_LINK_TAGS) break;
    }
    return result;
}

/** 收集所有链接的标签（按出现次数降序、同次数按本地化排序） */
export function collectAllTags(links: LinkItem[]): Array<{ tag: string; count: number }> {
    const counts = new Map<string, { tag: string; count: number }>();
    for (const link of links) {
        if (!Array.isArray(link.tags)) continue;
        for (const tag of normalizeTags(link.tags)) {
            const key = tag.toLowerCase();
            const existing = counts.get(key);
            if (existing) {
                existing.count += 1;
            } else {
                counts.set(key, { tag, count: 1 });
            }
        }
    }
    return Array.from(counts.values()).sort((a, b) => (
        b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN')
    ));
}

export function linkHasTag(link: LinkItem, tag: string): boolean {
    if (!Array.isArray(link.tags)) return false;
    const key = tag.toLowerCase();
    return link.tags.some(item => item.toLowerCase() === key);
}

/** 标签多选筛选：mode=and 需包含全部所选标签，or 包含任意一个即可 */
export function filterLinksByTags(
    links: LinkItem[],
    selectedTags: string[],
    mode: 'and' | 'or' = 'and'
): LinkItem[] {
    const active = normalizeTags(selectedTags);
    if (active.length === 0) return links;
    if (mode === 'or') {
        return links.filter(link => active.some(tag => linkHasTag(link, tag)));
    }
    return links.filter(link => active.every(tag => linkHasTag(link, tag)));
}
