import { normalizeSafeHttpUrl } from './urlSafety';
import { normalizeUrlForCompare } from './linkHelpers';

/**
 * 从任意文本中提取 HTTP(S) 链接并去重（用于批量粘贴多条网址）。
 * 支持每行一个 URL，也支持从含标题/备注的文本中提取。
 */
export function extractUrlsFromText(text: string, existingUrls: Iterable<string> = []): string[] {
    if (!text) return [];
    const existing = new Set<string>();
    for (const url of existingUrls) {
        const normalized = normalizeUrlForCompare(url);
        if (normalized) existing.add(normalized);
    }

    const result: string[] = [];
    const seen = new Set<string>();
    const tokens = text.split(/[\s,，;；、]+/).map(token => token.trim()).filter(Boolean);

    for (const token of tokens) {
        const hasScheme = /^https?:\/\//i.test(token);
        const looksLikeDomain = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(:\d+)?([/?#].*)?$/.test(token);
        if (!hasScheme && !looksLikeDomain) continue;
        const candidate = normalizeSafeHttpUrl(token);
        if (!candidate) continue;
        try {
            // 拒绝没有点号的主机名（如把普通中文词误判成 https://标题）
            if (!new URL(candidate).hostname.includes('.')) continue;
        } catch {
            continue;
        }
        const key = normalizeUrlForCompare(candidate);
        if (!key || existing.has(key) || seen.has(key)) continue;
        seen.add(key);
        result.push(candidate);
    }
    return result;
}
