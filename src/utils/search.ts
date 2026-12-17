import { LinkItem } from '../types';
import { matchesPinyin } from './pinyin';

export { ensurePinyinLoaded } from './pinyin';

export interface SearchOptions {
    /** 是否启用拼音 / 首字母匹配（拼音数据未加载时会自动降级为纯文本） */
    pinyin?: boolean;
}

const FIELD_WEIGHTS = {
    title: 100,
    tag: 72,
    description: 44,
    note: 28,
    url: 18,
    route: 10
} as const;

function scoreText(text: string | undefined, token: string, weight: number, enablePinyin: boolean): number {
    if (!text) return 0;
    const lower = text.toLowerCase();
    // 前缀/精确匹配的加成按字段权重比例计算，避免低权重字段的前缀反超高权重字段的包含匹配
    if (lower === token) return Math.round(weight * 1.4);
    if (lower.startsWith(token)) return Math.round(weight * 1.2);
    if (lower.includes(token)) return weight;
    if (enablePinyin && matchesPinyin(text, token)) {
        return Math.round(weight * 0.75);
    }
    return 0;
}

function scoreToken(link: LinkItem, token: string, enablePinyin: boolean): number {
    let best = 0;
    best = Math.max(best, scoreText(link.title, token, FIELD_WEIGHTS.title, enablePinyin));

    if (Array.isArray(link.tags)) {
        for (const tag of link.tags) {
            best = Math.max(best, scoreText(tag, token, FIELD_WEIGHTS.tag, enablePinyin));
        }
    }

    best = Math.max(best, scoreText(link.description, token, FIELD_WEIGHTS.description, enablePinyin));
    best = Math.max(best, scoreText(link.note, token, FIELD_WEIGHTS.note, enablePinyin));
    best = Math.max(best, scoreText(link.url, token, FIELD_WEIGHTS.url, enablePinyin));

    if (Array.isArray(link.routes)) {
        for (const route of link.routes) {
            best = Math.max(
                best,
                scoreText(route.name, token, FIELD_WEIGHTS.route, enablePinyin),
                scoreText(route.url, token, FIELD_WEIGHTS.route, enablePinyin)
            );
        }
    }
    return best;
}

/**
 * 计算链接与查询的相关度分数；所有词项都命中才算匹配。
 * 权重：标题 > 标签 > 描述 > 备注 > URL > 线路，精确/前缀匹配额外加分。
 */
export function scoreLink(link: LinkItem, query: string, options: SearchOptions = {}): number {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return 0;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return 0;

    const enablePinyin = options.pinyin !== false;
    let total = 0;
    for (const token of tokens) {
        const tokenScore = scoreToken(link, token, enablePinyin);
        if (tokenScore <= 0) return 0;
        total += tokenScore;
    }

    // 整个查询串与标题完全一致时给一个额外加权，方便排在最前
    if (link.title.toLowerCase() === trimmed) total += 120;
    return total;
}

/**
 * 按相关度筛选并排序；没有查询词时保持原顺序。
 * 分数相同则按原数组顺序（通常已是用户自定义排序）稳定排列。
 */
export function searchLinks(links: LinkItem[], query: string, options: SearchOptions = {}): LinkItem[] {
    if (!query.trim()) return links;
    const scored = links
        .map((link, index) => ({ link, index, score: scoreLink(link, query, options) }))
        .filter(item => item.score > 0);
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.map(item => item.link);
}
