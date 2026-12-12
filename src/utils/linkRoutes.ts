import { LinkItem, LinkRoute, NetworkRouteRule } from '../types';
import { generateId } from './id';
import { isSafeHttpUrl, normalizeSafeHttpUrl } from './urlSafety';

export const DEFAULT_ROUTE_PRESETS = ['内网', '公网', 'Tailscale'] as const;
export const MAX_LINK_ROUTES = 6;
export const MAX_ROUTE_RULES = 20;

const MAX_ROUTE_NAME_LENGTH = 24;
const MAX_HOST_PATTERN_LENGTH = 120;

/**
 * 清理与校验单张卡片的附加线路列表，过滤危险协议与空名称，去重并限制上限。
 */
export function sanitizeLinkRoutes(routes?: LinkRoute[] | null): LinkRoute[] | undefined {
  if (!Array.isArray(routes) || routes.length === 0) return undefined;

  const seen = new Set<string>();
  const cleaned: LinkRoute[] = [];

  for (const item of routes) {
    if (!item || typeof item !== 'object') continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, MAX_ROUTE_NAME_LENGTH) : '';
    const normalizedUrl = normalizeSafeHttpUrl(item.url);
    if (!name || !normalizedUrl) continue;

    const dedupeKey = `${name.toLowerCase()}::${normalizedUrl}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : generateId();
    cleaned.push({ id, name, url: normalizedUrl });

    if (cleaned.length >= MAX_LINK_ROUTES) break;
  }

  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * 清理与校验站点设置中的自动切线规则，按 hostPattern 去重并限制上限。
 */
export function sanitizeNetworkRouteRules(rules?: NetworkRouteRule[] | null): NetworkRouteRule[] {
  if (!Array.isArray(rules) || rules.length === 0) return [];

  const seen = new Set<string>();
  const cleaned: NetworkRouteRule[] = [];

  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue;
    const hostPattern = typeof rule.hostPattern === 'string'
      ? rule.hostPattern.trim().slice(0, MAX_HOST_PATTERN_LENGTH)
      : '';
    const routeName = typeof rule.routeName === 'string'
      ? rule.routeName.trim().slice(0, MAX_ROUTE_NAME_LENGTH)
      : '';
    if (!hostPattern || !routeName) continue;

    const dedupeKey = hostPattern.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const id = typeof rule.id === 'string' && rule.id.trim() ? rule.id.trim() : generateId();
    cleaned.push({ id, hostPattern, routeName });

    if (cleaned.length >= MAX_ROUTE_RULES) break;
  }

  return cleaned;
}

const stripHostPortAndPath = (raw: string): string => {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  let candidate = trimmed.replace(/^https?:\/\//i, '');
  const slashIdx = candidate.indexOf('/');
  if (slashIdx !== -1) {
    candidate = candidate.slice(0, slashIdx);
  }
  const bracketMatch = /^\[([^\]]+)\](?::\d+)?$/.exec(candidate);
  if (bracketMatch) {
    return bracketMatch[1];
  }
  return candidate.replace(/:\d+$/, '');
};

/**
 * 判断主机名是否属于局域网、本机或 Tailscale/CGNAT 内网地址。
 */
export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = stripHostPortAndPath(hostname);
  if (!host) return false;

  if (
    host === 'localhost'
    || host === '::1'
    || host.endsWith('.local')
    || host.endsWith('.lan')
    || host.endsWith('.home')
    || host.endsWith('.internal')
  ) {
    return true;
  }

  if (!host.includes('.') && !host.includes(':')) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4Match) return false;

  const octets = ipv4Match.slice(1).map((n) => Number(n));
  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;

  const [a, b] = octets;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  // CGNAT / Tailscale 100.64.0.0/10
  if (a === 100 && b >= 64 && b <= 127) return true;

  return false;
}

/**
 * 使用主机名模式匹配当前访问域名（支持 * 通配符与 lan/private/内网ip 内置别名）。
 */
export function matchHostPattern(hostname: string, pattern: string): boolean {
  const normalizedHost = stripHostPortAndPath(hostname);
  const normalizedPattern = stripHostPortAndPath(pattern);
  if (!normalizedHost || !normalizedPattern) return false;

  if (normalizedPattern === 'lan' || normalizedPattern === 'private' || normalizedPattern === '内网ip') {
    return isPrivateOrLocalHostname(normalizedHost);
  }

  const escaped = normalizedPattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  const regex = new RegExp(`^${escaped}$`, 'i');
  return regex.test(normalizedHost);
}

/**
 * 根据顶栏选择模式（auto/default/具体线路名）、当前访问域名和规则，计算当前生效线路名称。
 */
export function resolveEffectiveRouteName(
  selectedMode: string,
  hostname: string,
  rules?: NetworkRouteRule[]
): { routeName: string | null; matchedRule?: NetworkRouteRule } {
  const mode = (selectedMode || '').trim();
  const modeLower = mode.toLowerCase();

  if (modeLower === 'default' || mode === '默认') {
    return { routeName: null };
  }

  if (!mode || modeLower === 'auto') {
    if (Array.isArray(rules) && hostname.trim()) {
      for (const rule of rules) {
        if (!rule?.hostPattern || !rule?.routeName) continue;
        if (!matchHostPattern(hostname, rule.hostPattern)) continue;
        const target = rule.routeName.trim();
        const targetLower = target.toLowerCase();
        if (!target || targetLower === 'default' || target === '默认') {
          return { routeName: null, matchedRule: rule };
        }
        return { routeName: target, matchedRule: rule };
      }
    }
    return { routeName: null };
  }

  return { routeName: mode };
}

/**
 * 解析单张卡片在当前生效线路下应当使用的目标链接。
 */
export function resolveLinkActiveUrl(
  link: Pick<LinkItem, 'url' | 'routes'>,
  effectiveRouteName: string | null
): { url: string; routeName: string | null; isFallback: boolean } {
  const targetName = (effectiveRouteName || '').trim().toLowerCase();
  if (targetName && Array.isArray(link.routes) && link.routes.length > 0) {
    const matched = link.routes.find(
      (route) => route.name.trim().toLowerCase() === targetName && isSafeHttpUrl(route.url)
    );
    if (matched) {
      return { url: matched.url, routeName: matched.name, isFallback: false };
    }
  }

  return {
    url: link.url,
    routeName: null,
    isFallback: Boolean(targetName)
  };
}

/**
 * 汇总全部链接与规则中定义的线路名称及数量，供顶栏切线器展示。
 */
export function collectAvailableRouteNames(
  links: LinkItem[],
  rules?: NetworkRouteRule[]
): Array<{ name: string; count: number }> {
  const presetOrder = new Map<string, number>();
  const presetDisplay = new Map<string, string>();
  DEFAULT_ROUTE_PRESETS.forEach((preset, index) => {
    const key = preset.toLowerCase();
    presetOrder.set(key, index);
    presetDisplay.set(key, preset);
  });

  const bucket = new Map<string, { name: string; count: number }>();

  for (const link of links) {
    if (!Array.isArray(link.routes) || link.routes.length === 0) continue;
    const perLinkSeen = new Set<string>();
    for (const route of link.routes) {
      const trimmed = typeof route?.name === 'string' ? route.name.trim() : '';
      if (!trimmed || !isSafeHttpUrl(route.url)) continue;
      const key = trimmed.toLowerCase();
      if (perLinkSeen.has(key)) continue;
      perLinkSeen.add(key);

      const existing = bucket.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        bucket.set(key, {
          name: presetDisplay.get(key) || trimmed,
          count: 1
        });
      }
    }
  }

  if (Array.isArray(rules)) {
    for (const rule of rules) {
      const trimmed = typeof rule?.routeName === 'string' ? rule.routeName.trim() : '';
      const key = trimmed.toLowerCase();
      if (!trimmed || key === 'default' || trimmed === '默认') continue;
      if (!bucket.has(key)) {
        bucket.set(key, {
          name: presetDisplay.get(key) || trimmed,
          count: 0
        });
      }
    }
  }

  return Array.from(bucket.entries())
    .sort(([keyA, valA], [keyB, valB]) => {
      const presetIdxA = presetOrder.get(keyA);
      const presetIdxB = presetOrder.get(keyB);
      if (presetIdxA !== undefined && presetIdxB !== undefined) return presetIdxA - presetIdxB;
      if (presetIdxA !== undefined) return -1;
      if (presetIdxB !== undefined) return 1;
      if (valB.count !== valA.count) return valB.count - valA.count;
      return valA.name.localeCompare(valB.name, 'zh-CN');
    })
    .map(([, value]) => value);
}
