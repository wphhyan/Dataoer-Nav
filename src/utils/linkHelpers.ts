import { LinkItem } from '../types';
import { normalizeSafeHttpUrl } from './urlSafety';

export const MAX_LINK_NOTE_LENGTH = 2000;

/**
 * 规范化 URL 用于稳定去重比较：
 * 补齐协议、主机名小写、去除默认端口、清除 #hash、统一非根路径末尾斜杠。
 */
export function normalizeUrlForCompare(input: string): string {
  const raw = (input || '').trim();
  if (!raw) return '';
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw);
  const withScheme = hasScheme ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    if ((url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443')) {
      url.port = '';
    }
    if (url.pathname !== '/' && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.replace(/\/+$/, '');
    }
    return url.toString();
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

/**
 * 提取站点根地址（保留 http:// 与非默认端口）。
 * 若输入本就是根地址或协议非法，返回 null。
 */
export function extractRootOriginUrl(input: string): string | null {
  const safeUrl = normalizeSafeHttpUrl(input);
  if (!safeUrl) return null;
  try {
    const parsed = new URL(safeUrl);
    const trimmed = safeUrl.replace(/\/+$/, '');
    if (trimmed === parsed.origin) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * 提取小写域名键（含非默认端口），用于同域名查重。
 */
export function extractHostKey(input: string): string {
  const safeUrl = normalizeSafeHttpUrl(input);
  if (!safeUrl) return '';
  try {
    const parsed = new URL(safeUrl);
    if ((parsed.protocol === 'http:' && parsed.port === '80') || (parsed.protocol === 'https:' && parsed.port === '443')) {
      parsed.port = '';
    }
    return parsed.host.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * 查找现有链接中的精确重复与同域名重复（排除指定 ID）。
 */
export function findDuplicateLinks(
  rawUrl: string,
  existingLinks: LinkItem[],
  excludeId?: string
): { exactMatches: LinkItem[]; domainMatches: LinkItem[] } {
  const safeUrl = normalizeSafeHttpUrl(rawUrl);
  if (!safeUrl || existingLinks.length === 0) {
    return { exactMatches: [], domainMatches: [] };
  }

  const targetNormalized = normalizeUrlForCompare(safeUrl);
  const targetHostKey = extractHostKey(safeUrl);
  const exactMatches: LinkItem[] = [];
  const domainMatches: LinkItem[] = [];

  for (const link of existingLinks) {
    if (excludeId && link.id === excludeId) continue;
    if (!link?.url) continue;

    if (normalizeUrlForCompare(link.url) === targetNormalized) {
      exactMatches.push(link);
    } else if (targetHostKey && extractHostKey(link.url) === targetHostKey) {
      domainMatches.push(link);
    }
  }

  return { exactMatches, domainMatches };
}

/**
 * 清理并截断多行备注内容，空文本返回 undefined。
 */
export function normalizeLinkNote(raw?: string | null): string | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_LINK_NOTE_LENGTH);
}
