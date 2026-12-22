import { translate } from '../i18n';

export const ICONIFY_API_BASE = 'https://api.iconify.design';

const ICONIFY_SEARCH_TIMEOUT_MS = 8000;
const ICONIFY_ID_PATTERN = /^[a-z0-9-]+:[a-z0-9-]+$/i;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export interface IconifySearchItem {
  id: string;
  prefix: string;
  name: string;
  svgUrl: string;
  collectionName: string;
  isMulticolor: boolean;
}

export interface IconifySearchResult {
  ok: boolean;
  items: IconifySearchItem[];
  total: number;
  error?: string;
}

export const ICONIFY_QUICK_TAGS: Array<{ label: string; query: string }> = [
  { label: 'NAS / 服务器', query: 'server' },
  { label: 'Docker', query: 'docker' },
  { label: '路由 / 网络', query: 'router' },
  { label: '云盘', query: 'cloud' },
  { label: '数据库', query: 'database' },
  { label: '终端', query: 'terminal' },
  { label: '影音', query: 'media' },
  { label: '智能家居', query: 'home-assistant' }
];

const HIGH_PRIORITY_COLOR_SETS = new Set([
  'logos',
  'skill-icons',
  'devicon',
  'flat-color-icons',
  'vscode-icons',
  'thesvg-color'
]);

const CLEAN_MONO_SETS = new Set([
  'simple-icons',
  'mdi',
  'lucide',
  'tabler'
]);

const getCollectionPriorityBucket = (prefix: string, isMulticolor: boolean): number => {
  if (prefix === 'selfhst') return 0;
  if (HIGH_PRIORITY_COLOR_SETS.has(prefix)) return 1;
  if (isMulticolor) return 2;
  if (CLEAN_MONO_SETS.has(prefix)) return 3;
  return 4;
};

/**
 * 将 Iconify 图标 ID（如 `selfhst:docker`）拼接成 SVG 直链。
 */
export function buildIconifySvgUrl(iconId: string, color?: string): string {
  const trimmed = (iconId || '').trim();
  if (!ICONIFY_ID_PATTERN.test(trimmed)) return '';

  const [prefix, name] = trimmed.split(':');
  const baseUrl = `${ICONIFY_API_BASE}/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg`;
  const trimmedColor = (color || '').trim();
  if (trimmedColor && HEX_COLOR_PATTERN.test(trimmedColor)) {
    return `${baseUrl}?color=${encodeURIComponent(trimmedColor)}`;
  }
  return baseUrl;
}

/**
 * 调用官方公开免鉴权 Iconify Search API 检索开源图标。
 */
export async function searchIconifyIcons(
  query: string,
  options?: { prefix?: string; limit?: number; signal?: AbortSignal }
): Promise<IconifySearchResult> {
  const trimmedQuery = (query || '').trim();
  if (!trimmedQuery) {
    return { ok: true, items: [], total: 0 };
  }

  const limit = Math.min(96, Math.max(1, options?.limit ?? 48));
  const prefixFilter = (options?.prefix || '').trim();
  const params = new URLSearchParams({
    query: trimmedQuery,
    limit: String(limit)
  });
  if (prefixFilter) {
    params.set('prefix', prefixFilter);
  }

  const controller = new AbortController();
  const externalSignal = options?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { ok: false, items: [], total: 0, error: translate('iconify.aborted') };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = setTimeout(() => controller.abort(), ICONIFY_SEARCH_TIMEOUT_MS);

  try {
    const response = await fetch(`${ICONIFY_API_BASE}/search?${params.toString()}`, {
      signal: controller.signal
    });
    if (!response.ok) {
      return {
        ok: false,
        items: [],
        total: 0,
        error: translate('iconify.badStatus', undefined, { status: response.status })
      };
    }

    const data = (await response.json()) as {
      icons?: unknown;
      total?: unknown;
      collections?: Record<string, { name?: string; palette?: boolean }>;
    };

    const rawIcons = Array.isArray(data?.icons) ? data.icons : [];
    const collections = data?.collections && typeof data.collections === 'object' ? data.collections : {};

    const mapped: IconifySearchItem[] = [];
    for (const rawId of rawIcons) {
      if (typeof rawId !== 'string' || !ICONIFY_ID_PATTERN.test(rawId)) continue;
      const [prefix, name] = rawId.split(':');
      const col = collections[prefix];
      const svgUrl = buildIconifySvgUrl(rawId);
      if (!svgUrl) continue;

      mapped.push({
        id: rawId,
        prefix,
        name,
        svgUrl,
        collectionName: col?.name || prefix,
        isMulticolor: Boolean(col?.palette)
      });
    }

    const sorted = prefixFilter
      ? mapped
      : mapped
          .map((item, idx) => ({ item, idx, bucket: getCollectionPriorityBucket(item.prefix, item.isMulticolor) }))
          .sort((a, b) => (a.bucket !== b.bucket ? a.bucket - b.bucket : a.idx - b.idx))
          .map((entry) => entry.item);

    return {
      ok: true,
      items: sorted,
      total: typeof data?.total === 'number' ? data.total : sorted.length
    };
  } catch (error) {
    const isAbort = (error instanceof DOMException && error.name === 'AbortError')
      || (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError');
    if (isAbort && externalSignal?.aborted) {
      return { ok: false, items: [], total: 0, error: translate('iconify.aborted') };
    }
    return {
      ok: false,
      items: [],
      total: 0,
      error: isAbort ? translate('iconify.timeout') : translate('iconify.networkError')
    };
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
