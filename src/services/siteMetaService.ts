import { SITE_META_API_ENDPOINT, SYNC_PASSWORD_KEY } from '../utils/constants';
import { buildFaviconProxyUrl, extractHostname } from '../utils/iconUrl';
import { safeGetStorage } from '../utils/storage';
import { normalizeSafeHttpUrl } from '../utils/urlSafety';

export interface SiteIconCandidate {
  url: string;
  label: string;
}

export interface SiteMetaResult {
  ok: boolean;
  finalUrl?: string;
  title: string;
  description: string;
  icons: SiteIconCandidate[];
  error?: string;
  code?: string;
}

const SITE_META_CLIENT_TIMEOUT_MS = 10000;

function buildFallbackCandidates(safeUrl: string): SiteIconCandidate[] {
  const host = extractHostname(safeUrl);
  const proxyUrl = buildFaviconProxyUrl(host);
  return proxyUrl ? [{ url: proxyUrl, label: '同源缓存' }] : [];
}

function mergeIconCandidates(
  primary: unknown,
  fallback: SiteIconCandidate[]
): SiteIconCandidate[] {
  const result: SiteIconCandidate[] = [];
  const seen = new Set<string>();

  const pushItem = (url: unknown, label: unknown) => {
    if (typeof url !== 'string' || !url.trim() || seen.has(url)) return;
    if (result.length >= 6) return;
    seen.add(url);
    result.push({
      url: url.trim(),
      label: typeof label === 'string' && label.trim() ? label.trim() : '候选图标'
    });
  };

  if (Array.isArray(primary)) {
    primary.forEach((item) => {
      if (item && typeof item === 'object') {
        const candidate = item as { url?: unknown; label?: unknown };
        pushItem(candidate.url, candidate.label);
      }
    });
  }

  fallback.forEach((item) => pushItem(item.url, item.label));
  return result;
}

export async function fetchSiteMetadata(rawUrl: string): Promise<SiteMetaResult> {
  const safeUrl = normalizeSafeHttpUrl(rawUrl);
  if (!safeUrl) {
    return {
      ok: false,
      title: '',
      description: '',
      icons: [],
      code: 'INVALID_URL',
      error: '请输入有效的 http:// 或 https:// 网址'
    };
  }

  const fallbackIcons = buildFallbackCandidates(safeUrl);
  const syncPassword = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(syncPassword ? { 'X-Sync-Password': syncPassword } : {})
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SITE_META_CLIENT_TIMEOUT_MS);

  try {
    const response = await fetch(SITE_META_API_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url: safeUrl }),
      signal: controller.signal
    });

    if (response.status === 404) {
      return {
        ok: false,
        title: '',
        description: '',
        icons: fallbackIcons,
        code: 'META_API_UNAVAILABLE',
        error: '当前环境未启用 Worker 元数据接口，已生成同源图标候选'
      };
    }

    let payload: {
      ok?: boolean;
      finalUrl?: string;
      title?: unknown;
      description?: unknown;
      icons?: unknown;
      code?: string;
      error?: string;
    } | null = null;

    try {
      const parsed = await response.json();
      if (parsed && typeof parsed === 'object') {
        payload = parsed;
      }
    } catch {
      payload = null;
    }

    if (!payload) {
      return {
        ok: false,
        title: '',
        description: '',
        icons: fallbackIcons,
        code: 'INVALID_RESPONSE',
        error: '元数据接口返回格式异常'
      };
    }

    const icons = mergeIconCandidates(payload.icons, fallbackIcons);
    if (payload.ok === true) {
      return {
        ok: true,
        finalUrl: typeof payload.finalUrl === 'string' ? payload.finalUrl : safeUrl,
        title: typeof payload.title === 'string' ? payload.title.trim() : '',
        description: typeof payload.description === 'string' ? payload.description.trim() : '',
        icons
      };
    }

    return {
      ok: false,
      finalUrl: typeof payload.finalUrl === 'string' ? payload.finalUrl : safeUrl,
      title: '',
      description: '',
      icons,
      code: payload.code,
      error: typeof payload.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : '未能抓取网页信息，请手动填写'
    };
  } catch (error) {
    if ((error instanceof DOMException && error.name === 'AbortError') ||
        (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError')) {
      return {
        ok: false,
        title: '',
        description: '',
        icons: fallbackIcons,
        code: 'TIMEOUT',
        error: '抓取网页信息超时，请手动填写'
      };
    }

    return {
      ok: false,
      title: '',
      description: '',
      icons: fallbackIcons,
      code: 'NETWORK_ERROR',
      error: '无法连接元数据抓取服务，已保留同源图标候选'
    };
  } finally {
    clearTimeout(timer);
  }
}
