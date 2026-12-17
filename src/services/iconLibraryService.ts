import {
  CustomIconItem,
  CustomIconLibraryFormat,
  CustomIconLibrarySource
} from '../types';
import { ICON_LIBRARY_API_ENDPOINT, SYNC_PASSWORD_KEY } from '../utils/constants';
import { generateId } from '../utils/id';
import { safeGetStorage } from '../utils/storage';
import { isSafeBookmarkIconUrl, normalizeSafeHttpUrl } from '../utils/urlSafety';
import { buildIconifySvgUrl } from './iconifyService';
import { translate } from '../i18n';

export const MAX_CUSTOM_ICON_LIBRARIES = 10;
export const MAX_CUSTOM_ICONS = 80;
export const MAX_CUSTOM_ICON_DATA_URL_CHARS = 32 * 1024;
export const MAX_CUSTOM_ICONS_TOTAL_DATA_CHARS = 512 * 1024;
export const MAX_PARSED_LIBRARY_ITEMS = 10000;

const LIBRARY_FETCH_TIMEOUT_MS = 10000;
const LIBRARY_CACHE_TTL_MS = 30 * 60 * 1000;
const ICONIFY_ID_PATTERN = /^[a-z0-9-]+:[a-z0-9-]+$/i;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const HAS_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

export interface BuiltinIconLibraryMeta {
  id: 'hd-icons' | 'dashboard-icons' | 'selfhst' | 'iconify';
  name: string;
  shortName: string;
  kind: 'indexed' | 'iconify';
  format?: CustomIconLibraryFormat;
  url: string;
  description: string;
}

export const BUILTIN_ICON_LIBRARIES: BuiltinIconLibraryMeta[] = [
  {
    id: 'hd-icons',
    name: 'HD-Icons 高清',
    shortName: 'HD-Icons',
    kind: 'indexed',
    format: 'hd-icons',
    url: 'https://cdn.jsdelivr.net/gh/xushier/HD-Icons/icons.json',
    description: '1800+ 高清彩色圆角图标，覆盖大量国内与 NAS 服务'
  },
  {
    id: 'dashboard-icons',
    name: 'Dashboard Icons',
    shortName: 'Dashboard',
    kind: 'indexed',
    format: 'dashboard-icons',
    url: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/metadata.json',
    description: '3600+ 主流自托管与 SaaS 彩色图标'
  },
  {
    id: 'selfhst',
    name: 'selfh.st/icons',
    shortName: 'selfh.st',
    kind: 'indexed',
    format: 'selfhst',
    url: 'https://cdn.jsdelivr.net/gh/selfhst/icons/index.json',
    description: '3000+ 现代自托管应用矢量图标'
  },
  {
    id: 'iconify',
    name: 'Iconify 矢量库',
    shortName: 'Iconify',
    kind: 'iconify',
    url: 'https://api.iconify.design',
    description: '20 万+ 开源矢量图标，支持单色配色'
  }
];

const BUILTIN_ICON_LIBRARY_IDS = new Set<string>(BUILTIN_ICON_LIBRARIES.map((item) => item.id));

export const ICON_LIBRARY_QUICK_TAGS: Array<{ label: string; query: string }> = [
  { label: 'NAS', query: 'nas' },
  { label: 'Docker', query: 'docker' },
  { label: '路由', query: 'router' },
  { label: '网盘', query: 'cloud' },
  { label: '影音', query: 'media' },
  { label: 'AI', query: 'ai' },
  { label: '终端', query: 'terminal' },
  { label: '数据库', query: 'database' },
  { label: '监控', query: 'monitor' },
  { label: '笔记', query: 'note' }
];

export const TEXT_BADGE_COLOR_PRESETS: Array<{
  id: string;
  name: string;
  bgColor: string;
  bgColorEnd: string;
  textColor: string;
}> = [
  { id: 'indigo', name: '靛蓝', bgColor: '#6366f1', bgColorEnd: '#4338ca', textColor: '#ffffff' },
  { id: 'sky', name: '晴空', bgColor: '#0ea5e9', bgColorEnd: '#0369a1', textColor: '#ffffff' },
  { id: 'emerald', name: '翠绿', bgColor: '#10b981', bgColorEnd: '#047857', textColor: '#ffffff' },
  { id: 'amber', name: '琥珀', bgColor: '#f59e0b', bgColorEnd: '#d97706', textColor: '#ffffff' },
  { id: 'rose', name: '玫红', bgColor: '#f43f5e', bgColorEnd: '#be123c', textColor: '#ffffff' },
  { id: 'violet', name: '紫罗兰', bgColor: '#8b5cf6', bgColorEnd: '#6d28d9', textColor: '#ffffff' },
  { id: 'slate', name: '石墨', bgColor: '#334155', bgColorEnd: '#0f172a', textColor: '#ffffff' },
  { id: 'white', name: '素白', bgColor: '#f8fafc', bgColorEnd: '#e2e8f0', textColor: '#0f172a' }
];

export const CHINESE_ICON_KEYWORD_ALIASES: Record<string, string[]> = {
  '群晖': ['synology', 'dsm'],
  '飞牛': ['fnos', 'feiniu'],
  '极空间': ['zspace'],
  '绿联': ['ugreen'],
  '威联通': ['qnap'],
  '铁威马': ['terra', 'terramaster'],
  '爱快': ['ikuai'],
  '软路由': ['openwrt', 'immortalwrt', 'router', 'ikuai', 'istoreos'],
  '路由': ['router', 'openwrt', 'ikuai', 'mikrotik', 'asus'],
  '路由器': ['router', 'openwrt', 'ikuai', 'wifi'],
  '网盘': ['drive', 'cloud', 'alist', 'openlist', 'nextcloud', 'cloudreve', '115', 'pan'],
  '云盘': ['cloud', 'drive', 'alist', 'nextcloud', 'onedrive', 'pan'],
  '影音': ['plex', 'jellyfin', 'emby', 'media', 'video', 'kodi', 'moviepilot'],
  '电影': ['movie', 'plex', 'jellyfin', 'emby', 'radarr'],
  '剧集': ['sonarr', 'tv', 'plex', 'jellyfin'],
  '音乐': ['music', 'navidrome', 'spotify', 'netease', 'qqmusic', 'audio'],
  '相册': ['immich', 'photo', 'mtphotos', 'gallery'],
  '照片': ['photo', 'immich', 'mtphotos'],
  '下载': ['qbittorrent', 'transmission', 'aria2', 'download', 'thunder'],
  '密码': ['vaultwarden', 'bitwarden', '1password', '2fauth', 'password', 'lock'],
  '笔记': ['note', 'obsidian', 'notion', 'memos', 'trilium', 'siyuan', 'joplin'],
  '智能家居': ['home-assistant', 'homeassistant', 'homekit', 'mihome', 'iot'],
  '监控': ['grafana', 'prometheus', 'uptime', 'komari', 'nezha', 'monitor', 'beszel'],
  '哪吒': ['nezha', 'monitor'],
  '代理': ['clash', 'mihomo', 'singbox', 'v2ray', 'proxy', 'vpn'],
  '穿透': ['frp', 'tailscale', 'wireguard', 'zerotier', 'easytier', 'cloudflare'],
  '内网穿透': ['frp', 'tailscale', 'wireguard', 'zerotier', 'easytier'],
  '容器': ['docker', 'portainer', 'dockge', 'podman'],
  '虚拟机': ['proxmox', 'pve', 'esxi', 'unraid', 'vmware', 'kvm'],
  '防火墙': ['opnsense', 'pfsense', 'firewall', 'adguard'],
  '广告拦截': ['adguard', 'pihole', 'dns'],
  '微信': ['wechat', 'weixin'],
  '企微': ['wecom', 'wechat'],
  'b站': ['bilibili'],
  '哔哩': ['bilibili'],
  '哔哩哔哩': ['bilibili'],
  '知乎': ['zhihu'],
  '小红书': ['xiaohongshu', 'redbook'],
  '抖音': ['douyin', 'tiktok'],
  '微博': ['weibo'],
  '淘宝': ['taobao'],
  '京东': ['jd', 'jingdong'],
  '拼多多': ['pinduoduo', 'pdd'],
  '网易': ['netease', '163'],
  '百度': ['baidu'],
  '阿里': ['aliyun', 'alibaba'],
  '阿里云': ['aliyun', 'alibaba'],
  '腾讯': ['tencent', 'qq'],
  '腾讯云': ['tencent'],
  '华为': ['huawei'],
  '小米': ['xiaomi', 'mi', 'mihome'],
  '苹果': ['apple', 'icloud', 'macos'],
  '谷歌': ['google', 'chrome', 'gmail'],
  '微软': ['microsoft', 'azure', 'onedrive', 'office'],
  '终端': ['terminal', 'ssh', 'shell', 'console', 'iterm', 'tabby'],
  '数据库': ['database', 'mysql', 'postgres', 'redis', 'mongodb', 'sqlite'],
  '邮箱': ['mail', 'email', 'gmail', 'outlook', 'stalwart'],
  '博客': ['blog', 'hexo', 'hugo', 'wordpress', 'halo'],
  '日历': ['calendar', 'schedule'],
  '书签': ['bookmark', 'karakeep', 'linkwarden', 'hoarder'],
  '代码': ['git', 'github', 'gitlab', 'gitea', 'vscode', 'code'],
  '人工智能': ['ai', 'openai', 'chatgpt', 'claude', 'gemini', 'ollama', 'openwebui'],
  '大模型': ['ollama', 'openwebui', 'openai', 'claude', 'deepseek'],
  '服务器': ['server', 'linux', 'ubuntu', 'debian', 'vps'],
  '阅读': ['read', 'audiobookshelf', 'calibre', 'kavita', 'komga', 'rss'],
  '漫画': ['komga', 'kavita', 'manga'],
  '电子书': ['calibre', 'book', 'ereader'],
  '图床': ['lsky', 'chevereto', 'picgo', 'image'],
  '游戏': ['game', 'steam', 'epic', 'switch', 'playstation', 'xbox'],
  '电视': ['tv', 'iptv', 'appletv'],
  '翻译': ['translate', 'deepl', 'immersive'],
  '财务': ['finance', 'wallos', 'actual', 'firefly'],
  '工作流': ['n8n', 'activepieces', 'dify', 'workflow'],
  '文档': ['doc', 'outline', 'bookstack', 'wiki', 'onlyoffice'],
  '搜索': ['search', 'searxng', 'google', 'bing'],
  '看板': ['kanban', 'vikunja', 'planka', 'trello'],
  '统计': ['analytics', 'umami', 'plausible'],
  '商店': ['store', 'app', '1panel', 'casaos'],
  '面板': ['panel', '1panel', 'bt', 'baota', 'casaos', 'sun-panel'],
  '宝塔': ['bt', 'baota', 'panel'],
  '文档库': ['wiki', 'doc', 'bookstack'],
  '音乐库': ['navidrome', 'music', 'plexamp']
};

export interface ThirdPartyIconItem {
  id: string;
  name: string;
  url: string;
  sourceId: string;
  sourceName: string;
  tags: string[];
  category?: string;
}

export interface FetchIconLibraryResult {
  ok: boolean;
  items: ThirdPartyIconItem[];
  total: number;
  fromCache?: boolean;
  error?: string;
}

const VALID_LIBRARY_FORMATS = new Set<CustomIconLibraryFormat>([
  'auto',
  'hd-icons',
  'selfhst',
  'dashboard-icons',
  'simple-list'
]);

const libraryCache = new Map<string, { items: ThirdPartyIconItem[]; expiresAt: number }>();

const getLibraryCacheKey = (sourceId: string, normalizedUrl: string): string =>
  `${sourceId}::${normalizedUrl}`;

export function getCachedIconLibraryCount(sourceId: string, rawUrl: string): number | null {
  const normalizedUrl = normalizeIconLibraryUrl(rawUrl);
  if (!normalizedUrl) return null;
  const cached = libraryCache.get(getLibraryCacheKey(sourceId, normalizedUrl));
  if (!cached || cached.expiresAt <= Date.now()) return null;
  return cached.items.length;
}

export function clearIconLibraryCache(sourceId?: string): void {
  if (!sourceId) {
    libraryCache.clear();
    return;
  }
  const prefix = `${sourceId}::`;
  for (const key of libraryCache.keys()) {
    if (key.startsWith(prefix)) {
      libraryCache.delete(key);
    }
  }
}

/**
 * 将 raw.githubusercontent.com 直链改写为国内访问更稳定的 jsDelivr CDN 链接。
 */
export function rewriteGitHubRawToJsDelivr(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== 'raw.githubusercontent.com') {
      return trimmed;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 4) return trimmed;

    const [owner, repo, maybeRefs, maybeHeads, ...rest] = segments;
    if (maybeRefs === 'refs' && maybeHeads === 'heads' && rest.length >= 2) {
      const [branch, ...fileParts] = rest;
      return `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${fileParts.join('/')}`;
    }

    const branch = maybeRefs;
    const fileParts = [maybeHeads, ...rest].filter(Boolean);
    if (!branch || fileParts.length === 0) return trimmed;
    return `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${fileParts.join('/')}`;
  } catch {
    return trimmed;
  }
}

/**
 * 校验并规范化第三方图标库 JSON 地址（自动将 GitHub blob/raw 链接转为 jsDelivr）。
 */
export function normalizeIconLibraryUrl(rawUrl: string): string {
  const safeUrl = normalizeSafeHttpUrl(rawUrl);
  if (!safeUrl) return '';

  try {
    const parsed = new URL(safeUrl);
    const host = parsed.hostname.toLowerCase();

    if (host === 'raw.githubusercontent.com') {
      return rewriteGitHubRawToJsDelivr(parsed.toString());
    }

    if (host === 'github.com') {
      const segments = parsed.pathname.split('/').filter(Boolean);
      // https://github.com/{owner}/{repo}/blob/{branch}/{path...}
      if (segments.length >= 5 && segments[2] === 'blob') {
        const [owner, repo, , branch, ...fileParts] = segments;
        if (owner && repo && branch && fileParts.length > 0) {
          return `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${fileParts.join('/')}`;
        }
      }
      // https://github.com/{owner}/{repo}/raw/{branch}/{path...}
      if (segments.length >= 5 && segments[2] === 'raw') {
        const [owner, repo, , branch, ...fileParts] = segments;
        if (owner && repo && branch && fileParts.length > 0) {
          return `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${fileParts.join('/')}`;
        }
      }
    }

    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * 解析自定义图标输入（支持 http/https 图片、/favicon/、data:image/ 或 Iconify 简写如 `selfhst:docker`）。
 */
export function resolveCustomIconInputUrl(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';

  if (ICONIFY_ID_PATTERN.test(trimmed)) {
    return buildIconifySvgUrl(trimmed);
  }

  return isSafeBookmarkIconUrl(trimmed) ? trimmed : '';
}

const normalizeTagList = (rawTags: unknown, extra?: string[]): string[] => {
  const collected: string[] = [];
  const pushText = (val: string) => {
    val
      .split(/[,;/|]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .forEach((item) => collected.push(item));
  };

  if (Array.isArray(rawTags)) {
    rawTags.forEach((item) => {
      if (typeof item === 'string') pushText(item);
    });
  } else if (typeof rawTags === 'string') {
    pushText(rawTags);
  }

  if (extra) {
    extra.filter(Boolean).forEach((item) => pushText(item));
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const tag of collected) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(tag);
  }
  return deduped;
};

const resolveIconItemUrl = (rawUrl: unknown, sourceUrl?: string): string => {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (ICONIFY_ID_PATTERN.test(trimmed)) {
    return buildIconifySvgUrl(trimmed);
  }

  if (trimmed.startsWith('//')) {
    return '';
  }

  if (HAS_SCHEME_PATTERN.test(trimmed) || trimmed.startsWith('/favicon/')) {
    const rewritten = rewriteGitHubRawToJsDelivr(trimmed);
    return isSafeBookmarkIconUrl(rewritten) ? rewritten : '';
  }

  if (sourceUrl && !trimmed.startsWith('/')) {
    try {
      const resolved = new URL(trimmed, sourceUrl).toString();
      const rewritten = rewriteGitHubRawToJsDelivr(resolved);
      return isSafeBookmarkIconUrl(rewritten) ? rewritten : '';
    } catch {
      return '';
    }
  }

  return '';
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const detectPayloadFormat = (
  payload: unknown,
  sourceUrl?: string
): Exclude<CustomIconLibraryFormat, 'auto'> => {
  if (Array.isArray(payload)) {
    const first = payload.find((entry) => isPlainObject(entry)) as Record<string, unknown> | undefined;
    if (first && ('Reference' in first || ('Name' in first && ('SVG' in first || 'PNG' in first || 'WebP' in first)))) {
      return 'selfhst';
    }
    return 'simple-list';
  }

  if (isPlainObject(payload)) {
    const iconsCandidate = Array.isArray(payload.icons)
      ? payload.icons
      : Array.isArray(payload.data)
        ? payload.data
        : null;
    if (iconsCandidate) {
      const first = iconsCandidate.find((entry) => isPlainObject(entry)) as Record<string, unknown> | undefined;
      if (!first || 'url' in first || 'src' in first || 'icon' in first) {
        return 'hd-icons';
      }
    }

    const values = Object.values(payload);
    const firstObj = values.find((v) => isPlainObject(v)) as Record<string, unknown> | undefined;
    if (
      firstObj &&
      ('base' in firstObj || 'aliases' in firstObj || 'categories' in firstObj)
    ) {
      return 'dashboard-icons';
    }
    if (sourceUrl && sourceUrl.toLowerCase().includes('dashboard-icons') && firstObj) {
      return 'dashboard-icons';
    }

    return 'simple-list';
  }

  return 'simple-list';
};

/**
 * 解析常见第三方图标库 JSON 数据结构并执行安全 URL 校验与去重。
 */
export function parseIconLibraryPayload(
  payload: unknown,
  options: {
    sourceId: string;
    sourceName: string;
    sourceUrl?: string;
    format?: CustomIconLibraryFormat;
  }
): ThirdPartyIconItem[] {
  const format = !options.format || options.format === 'auto'
    ? detectPayloadFormat(payload, options.sourceUrl)
    : options.format;

  const results: ThirdPartyIconItem[] = [];
  const seenUrls = new Set<string>();

  const pushItem = (
    id: string,
    name: string,
    url: string,
    tags: string[],
    category?: string
  ) => {
    if (results.length >= MAX_PARSED_LIBRARY_ITEMS) return;
    if (!url || !isSafeBookmarkIconUrl(url)) return;
    if (seenUrls.has(url)) return;
    seenUrls.add(url);
    const cleanName = (name || id).trim() || id;
    results.push({
      id: id.trim() || cleanName,
      name: cleanName,
      url,
      sourceId: options.sourceId,
      sourceName: options.sourceName,
      tags,
      ...(category ? { category } : {})
    });
  };

  if (format === 'hd-icons') {
    const rawList = isPlainObject(payload)
      ? (Array.isArray(payload.icons) ? payload.icons : Array.isArray(payload.data) ? payload.data : [])
      : Array.isArray(payload)
        ? payload
        : [];

    for (const entry of rawList) {
      if (results.length >= MAX_PARSED_LIBRARY_ITEMS) break;
      if (!isPlainObject(entry)) continue;
      const rawUrl = entry.url ?? entry.src ?? entry.icon;
      const url = resolveIconItemUrl(rawUrl, options.sourceUrl);
      if (!url) continue;
      const name = typeof entry.name === 'string'
        ? entry.name
        : typeof entry.title === 'string'
          ? entry.title
          : '';
      const id = typeof entry.id === 'string' ? entry.id : name || url;
      const category = typeof entry.category === 'string' ? entry.category.trim() : undefined;
      const tags = normalizeTagList(entry.tags, category ? [category] : undefined);
      pushItem(id, name || id, url, tags, category);
    }
    return results;
  }

  if (format === 'selfhst') {
    const rawList = Array.isArray(payload)
      ? payload
      : isPlainObject(payload) && Array.isArray(payload.icons)
        ? payload.icons
        : [];

    for (const entry of rawList) {
      if (results.length >= MAX_PARSED_LIBRARY_ITEMS) break;
      if (!isPlainObject(entry)) continue;
      const refRaw = typeof entry.Reference === 'string'
        ? entry.Reference.trim()
        : typeof entry.reference === 'string'
          ? entry.reference.trim()
          : '';
      if (!refRaw || refRaw.includes('/') || refRaw.includes('..')) continue;

      const hasSvg = String(entry.SVG || '').toLowerCase() === 'yes';
      const hasWebp = String(entry.WebP || '').toLowerCase() === 'yes';
      const hasPng = String(entry.PNG || '').toLowerCase() === 'yes';
      const ext = hasSvg ? 'svg' : hasWebp ? 'webp' : hasPng ? 'png' : 'svg';
      const url = `https://cdn.jsdelivr.net/gh/selfhst/icons/${ext}/${encodeURIComponent(refRaw)}.${ext}`;
      const name = typeof entry.Name === 'string' && entry.Name.trim()
        ? entry.Name.trim()
        : refRaw;
      const category = typeof entry.Category === 'string' ? entry.Category.trim() : undefined;
      const tags = normalizeTagList(entry.Tags, [refRaw, ...(category ? [category] : [])]);
      pushItem(refRaw, name, url, tags, category);
    }
    return results;
  }

  if (format === 'dashboard-icons') {
    if (!isPlainObject(payload)) return results;
    for (const [slug, meta] of Object.entries(payload)) {
      if (results.length >= MAX_PARSED_LIBRARY_ITEMS) break;
      const cleanSlug = slug.trim();
      if (!cleanSlug || cleanSlug.includes('/') || cleanSlug.includes('..')) continue;
      if (!isPlainObject(meta)) continue;

      const rawBase = typeof meta.base === 'string' ? meta.base.trim().toLowerCase() : 'svg';
      const ext = rawBase === 'png' || rawBase === 'webp' || rawBase === 'svg' ? rawBase : 'svg';
      const url = `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/${ext}/${encodeURIComponent(cleanSlug)}.${ext}`;
      const aliases = Array.isArray(meta.aliases)
        ? meta.aliases.filter((a): a is string => typeof a === 'string')
        : [];
      const categories = Array.isArray(meta.categories)
        ? meta.categories.filter((c): c is string => typeof c === 'string')
        : [];
      const category = categories[0];
      const tags = normalizeTagList([...aliases, ...categories]);
      pushItem(cleanSlug, cleanSlug, url, tags, category);
    }
    return results;
  }

  // simple-list: 数组或扁平字典 { name: url }
  if (Array.isArray(payload)) {
    for (const entry of payload) {
      if (results.length >= MAX_PARSED_LIBRARY_ITEMS) break;
      if (!isPlainObject(entry)) continue;
      const rawUrl = entry.url ?? entry.src ?? entry.icon;
      const url = resolveIconItemUrl(rawUrl, options.sourceUrl);
      if (!url) continue;
      const name = typeof entry.name === 'string'
        ? entry.name
        : typeof entry.title === 'string'
          ? entry.title
          : typeof entry.label === 'string'
            ? entry.label
            : typeof entry.id === 'string'
              ? entry.id
              : '';
      const id = typeof entry.id === 'string' ? entry.id : name || url;
      const category = typeof entry.category === 'string' ? entry.category.trim() : undefined;
      const tags = normalizeTagList(entry.tags, category ? [category] : undefined);
      pushItem(id, name || id, url, tags, category);
    }
    return results;
  }

  if (isPlainObject(payload)) {
    const nestedArray = Array.isArray(payload.icons)
      ? payload.icons
      : Array.isArray(payload.items)
        ? payload.items
        : Array.isArray(payload.data)
          ? payload.data
          : null;
    if (nestedArray) {
      return parseIconLibraryPayload(nestedArray, { ...options, format: 'simple-list' });
    }

    for (const [key, val] of Object.entries(payload)) {
      if (results.length >= MAX_PARSED_LIBRARY_ITEMS) break;
      if (typeof val === 'string') {
        const url = resolveIconItemUrl(val, options.sourceUrl);
        if (!url) continue;
        pushItem(key, key, url, []);
      } else if (isPlainObject(val)) {
        const rawUrl = val.url ?? val.src ?? val.icon;
        const url = resolveIconItemUrl(rawUrl, options.sourceUrl);
        if (!url) continue;
        const name = typeof val.name === 'string' ? val.name : key;
        const category = typeof val.category === 'string' ? val.category.trim() : undefined;
        const tags = normalizeTagList(val.tags, category ? [category] : undefined);
        pushItem(key, name, url, tags, category);
      }
    }
  }

  return results;
}

/**
 * 将中英文搜索词扩展为同义词/拼音词表，同时给出适合 Iconify 检索的英文主词。
 */
export function expandIconSearchTerms(query: string): {
  rawTerms: string[];
  expandedTerms: string[];
  primaryIconifyQuery: string;
} {
  const rawTerms = (query || '')
    .trim()
    .toLowerCase()
    .split(/[\s,，、/|]+/)
    .filter(Boolean);

  if (rawTerms.length === 0) {
    return { rawTerms: [], expandedTerms: [], primaryIconifyQuery: '' };
  }

  const expandedSet = new Set<string>();
  const aliasEntries = Object.entries(CHINESE_ICON_KEYWORD_ALIASES);

  for (const term of rawTerms) {
    expandedSet.add(term);
    const directAliases = CHINESE_ICON_KEYWORD_ALIASES[term];
    if (directAliases) {
      directAliases.forEach((alias) => expandedSet.add(alias.toLowerCase()));
    }
    for (const [cnKey, aliases] of aliasEntries) {
      if (term !== cnKey && term.includes(cnKey)) {
        aliases.forEach((alias) => expandedSet.add(alias.toLowerCase()));
      }
    }
  }

  const expandedTerms = Array.from(expandedSet);
  const asciiCandidate = expandedTerms.find((t) => /^[a-z0-9-]+$/i.test(t) && t.length >= 2)
    || expandedTerms.find((t) => /[a-z0-9]/i.test(t))
    || rawTerms[0];

  return {
    rawTerms,
    expandedTerms,
    primaryIconifyQuery: asciiCandidate || ''
  };
}

const scoreTermAgainstItem = (term: string, nameLower: string, idLower: string, tagsLower: string[], categoryLower: string): number => {
  if (nameLower === term || idLower === term) return 1000;
  if (nameLower.startsWith(term) || idLower.startsWith(term)) return 500;
  if (nameLower.includes(term) || idLower.includes(term)) return 220;
  if (tagsLower.some((tag) => tag === term)) return 140;
  if (tagsLower.some((tag) => tag.includes(term)) || categoryLower.includes(term)) return 80;
  return 0;
};

/**
 * 在已索引的第三方图标库中进行相关性排序检索（支持中英文混合关键词）。
 */
export function searchIndexedIcons(
  items: ThirdPartyIconItem[],
  query: string,
  limit = 60
): { items: ThirdPartyIconItem[]; totalMatched: number } {
  const safeLimit = Math.max(1, limit);
  const { rawTerms, expandedTerms } = expandIconSearchTerms(query);

  if (rawTerms.length === 0) {
    return {
      items: items.slice(0, safeLimit),
      totalMatched: items.length
    };
  }

  const aliasEntries = Object.entries(CHINESE_ICON_KEYWORD_ALIASES);
  const termGroups: string[][] = rawTerms.map((term) => {
    const group = new Set<string>([term]);
    const direct = CHINESE_ICON_KEYWORD_ALIASES[term];
    if (direct) direct.forEach((a) => group.add(a.toLowerCase()));
    for (const [cnKey, aliases] of aliasEntries) {
      if (term !== cnKey && term.includes(cnKey)) {
        aliases.forEach((a) => group.add(a.toLowerCase()));
      }
    }
    return Array.from(group);
  });

  const scored: Array<{ item: ThirdPartyIconItem; score: number; index: number }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const nameLower = item.name.toLowerCase();
    const idLower = item.id.toLowerCase();
    const tagsLower = item.tags.map((t) => t.toLowerCase());
    const categoryLower = (item.category || '').toLowerCase();

    let totalScore = 0;
    let matchedGroupCount = 0;

    for (const group of termGroups) {
      let bestGroupScore = 0;
      for (const candidate of group) {
        const s = scoreTermAgainstItem(candidate, nameLower, idLower, tagsLower, categoryLower);
        if (s > bestGroupScore) bestGroupScore = s;
      }
      if (bestGroupScore > 0) {
        matchedGroupCount += 1;
        totalScore += bestGroupScore;
      }
    }

    if (matchedGroupCount === 0) {
      // 兜底检查展开词表
      for (const expanded of expandedTerms) {
        const s = scoreTermAgainstItem(expanded, nameLower, idLower, tagsLower, categoryLower);
        if (s > totalScore) totalScore = s;
      }
    }

    if (totalScore > 0) {
      // 多词全命中额外加权
      const multiTermBonus = matchedGroupCount > 1 ? matchedGroupCount * 300 : 0;
      scored.push({ item, score: totalScore + multiTermBonus, index: i });
    }
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));

  return {
    items: scored.slice(0, safeLimit).map((entry) => entry.item),
    totalMatched: scored.length
  };
}

/**
 * 清洗并限制自定义第三方图标库订阅列表。
 */
export function sanitizeCustomIconLibraries(raw: unknown): CustomIconLibrarySource[] {
  if (!Array.isArray(raw)) return [];

  const result: CustomIconLibrarySource[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();

  for (const item of raw) {
    if (result.length >= MAX_CUSTOM_ICON_LIBRARIES) break;
    if (!item || typeof item !== 'object') continue;

    const record = item as Partial<CustomIconLibrarySource>;
    const normalizedUrl = normalizeIconLibraryUrl(typeof record.url === 'string' ? record.url : '');
    if (!normalizedUrl || seenUrls.has(normalizedUrl)) continue;

    const rawName = typeof record.name === 'string' ? record.name.trim() : '';
    const name = rawName ? rawName.slice(0, 40) : new URL(normalizedUrl).hostname;
    let id = typeof record.id === 'string' && record.id.trim() ? record.id.trim().slice(0, 64) : generateId();
    while (seenIds.has(id)) {
      id = `${id}-${result.length + 1}`;
    }

    const format: CustomIconLibraryFormat = record.format && VALID_LIBRARY_FORMATS.has(record.format)
      ? record.format
      : 'auto';

    seenIds.add(id);
    seenUrls.add(normalizedUrl);
    result.push({
      id,
      name,
      url: normalizedUrl,
      format,
      enabled: record.enabled !== false,
      createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
        ? record.createdAt
        : Date.now()
    });
  }

  return result;
}

/**
 * 清洗被禁用的内置图标库 ID 列表。
 */
export function sanitizeDisabledBuiltinIconLibraries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!BUILTIN_ICON_LIBRARY_IDS.has(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/**
 * 统计「我的图标」中本地 data URI 图标的字符占用量。
 */
export function estimateCustomIconsDataChars(icons: CustomIconItem[]): number {
  let total = 0;
  for (const icon of icons) {
    if (icon?.url && /^data:image\//i.test(icon.url)) {
      total += icon.url.length;
    }
  }
  return total;
}

/**
 * 清洗并限制用户收藏/上传的「我的图标」列表，防止同步配置膨胀与不安全 URL。
 */
export function sanitizeCustomIcons(raw: unknown): CustomIconItem[] {
  if (!Array.isArray(raw)) return [];

  const result: CustomIconItem[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  let totalDataChars = 0;

  for (const item of raw) {
    if (result.length >= MAX_CUSTOM_ICONS) break;
    if (!item || typeof item !== 'object') continue;

    const record = item as Partial<CustomIconItem>;
    const resolvedUrl = resolveCustomIconInputUrl(typeof record.url === 'string' ? record.url : '');
    if (!resolvedUrl || seenUrls.has(resolvedUrl)) continue;

    const isDataUrl = /^data:image\//i.test(resolvedUrl);
    if (isDataUrl) {
      if (resolvedUrl.length > MAX_CUSTOM_ICON_DATA_URL_CHARS) continue;
      if (totalDataChars + resolvedUrl.length > MAX_CUSTOM_ICONS_TOTAL_DATA_CHARS) continue;
      totalDataChars += resolvedUrl.length;
    }

    const rawName = typeof record.name === 'string' ? record.name.trim() : '';
    const name = rawName ? rawName.slice(0, 48) : translate('settings.icons.customIconName');
    let id = typeof record.id === 'string' && record.id.trim() ? record.id.trim().slice(0, 64) : generateId();
    while (seenIds.has(id)) {
      id = `${id}-${result.length + 1}`;
    }

    const tags = Array.isArray(record.tags)
      ? record.tags
          .filter((t): t is string => typeof t === 'string' && Boolean(t.trim()))
          .map((t) => t.trim().slice(0, 24))
          .slice(0, 8)
      : undefined;

    seenIds.add(id);
    seenUrls.add(resolvedUrl);
    result.push({
      id,
      name,
      url: resolvedUrl,
      ...(tags && tags.length > 0 ? { tags } : {}),
      createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
        ? record.createdAt
        : Date.now()
    });
  }

  return result;
}

/**
 * 判断能否新增一条自定义图标到「我的图标」。
 */
export function canAddCustomIcon(
  existing: CustomIconItem[],
  candidateUrl: string
): { ok: boolean; error?: string } {
  const resolved = resolveCustomIconInputUrl(candidateUrl);
  if (!resolved) {
    return { ok: false, error: translate('iconLibrary.invalidIcon') };
  }
  if (existing.some((item) => item.url === resolved)) {
    return { ok: false, error: translate('iconLibrary.duplicateIcon') };
  }
  if (existing.length >= MAX_CUSTOM_ICONS) {
    return { ok: false, error: translate('iconLibrary.maxIcons', undefined, { count: MAX_CUSTOM_ICONS }) };
  }
  if (/^data:image\//i.test(resolved)) {
    if (resolved.length > MAX_CUSTOM_ICON_DATA_URL_CHARS) {
      return { ok: false, error: translate('iconLibrary.iconDataTooLarge') };
    }
    const currentDataChars = estimateCustomIconsDataChars(existing);
    if (currentDataChars + resolved.length > MAX_CUSTOM_ICONS_TOTAL_DATA_CHARS) {
      return { ok: false, error: translate('iconLibrary.iconQuotaExceeded') };
    }
  }
  return { ok: true };
}

const escapeXmlText = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * 生成矢量文字徽章 SVG Data URL（可用于网页链接或分类图标）。
 */
export function generateTextBadgeSvgDataUrl(options: {
  text: string;
  bgColor: string;
  bgColorEnd?: string;
  textColor?: string;
  shape?: 'rounded' | 'circle';
}): string {
  const trimmed = Array.from((options.text || '').trim()).slice(0, 4).join('') || 'N';
  const charCount = Array.from(trimmed).length;
  const fontSize = charCount <= 1 ? 34 : charCount === 2 ? 25 : charCount === 3 ? 19 : 16;

  const safeBg1 = HEX_COLOR_PATTERN.test((options.bgColor || '').trim())
    ? options.bgColor.trim()
    : '#6366f1';
  const safeBg2 = options.bgColorEnd && HEX_COLOR_PATTERN.test(options.bgColorEnd.trim())
    ? options.bgColorEnd.trim()
    : safeBg1;
  const safeText = options.textColor && HEX_COLOR_PATTERN.test(options.textColor.trim())
    ? options.textColor.trim()
    : '#ffffff';
  const rx = options.shape === 'circle' ? 32 : 16;
  const escapedText = escapeXmlText(trimmed);

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<defs>',
    '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
    `<stop offset="0%" stop-color="${safeBg1}"/>`,
    `<stop offset="100%" stop-color="${safeBg2}"/>`,
    '</linearGradient>',
    '</defs>',
    `<rect width="64" height="64" rx="${rx}" fill="url(#g)"/>`,
    `<text x="50%" y="52%" dominant-baseline="central" text-anchor="middle" fill="${safeText}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-weight="700" font-size="${fontSize}">${escapedText}</text>`,
    '</svg>'
  ].join('');

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const isAbortError = (error: unknown): boolean =>
  (error instanceof DOMException && error.name === 'AbortError')
  || (error !== null && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError');

/**
 * 拉取并缓存第三方图标库索引：
 * 优先浏览器直连请求（CDN 免中转），遇到跨域/网络受限时自动回退到站长鉴权的同源 Worker 代理。
 */
export async function fetchIconLibraryItems(
  source: {
    id: string;
    name: string;
    url: string;
    format?: CustomIconLibraryFormat;
  },
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<FetchIconLibraryResult> {
  const normalizedUrl = normalizeIconLibraryUrl(source.url);
  if (!normalizedUrl) {
    return { ok: false, items: [], total: 0, error: translate('iconLibrary.invalidLibraryUrl') };
  }

  const cacheKey = getLibraryCacheKey(source.id, normalizedUrl);
  if (!options?.forceRefresh) {
    const cached = libraryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ok: true,
        items: cached.items,
        total: cached.items.length,
        fromCache: true
      };
    }
  }

  const controller = new AbortController();
  const externalSignal = options?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { ok: false, items: [], total: 0, error: translate('iconLibrary.cancelled') };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => controller.abort(), LIBRARY_FETCH_TIMEOUT_MS);

  try {
    let payload: unknown;
    let effectiveUrl = normalizedUrl;
    let shouldTryProxy = false;

    try {
      const response = await fetch(normalizedUrl, { signal: controller.signal });
      if (!response.ok) {
        shouldTryProxy = response.status === 403 || response.status >= 500;
        if (!shouldTryProxy) {
          return {
            ok: false,
            items: [],
            total: 0,
            error: translate('iconLibrary.httpError', undefined, { status: response.status })
          };
        }
      } else {
        payload = await response.json();
      }
    } catch (err) {
      if (isAbortError(err)) {
        return {
          ok: false,
          items: [],
          total: 0,
          error: externalSignal?.aborted ? translate('iconLibrary.cancelled') : translate('iconLibrary.timeout')
        };
      }
      shouldTryProxy = true;
    }

    if (shouldTryProxy) {
      const syncPassword = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (syncPassword) {
        headers['X-Sync-Password'] = syncPassword;
      }

      const proxyResponse = await fetch(ICON_LIBRARY_API_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify({ url: normalizedUrl }),
        signal: controller.signal
      });

      const proxyJson = (await proxyResponse.json().catch(() => null)) as {
        ok?: boolean;
        data?: unknown;
        finalUrl?: string;
        error?: string;
      } | null;

      if (!proxyResponse.ok || !proxyJson?.ok) {
        return {
          ok: false,
          items: [],
          total: 0,
          error: proxyJson?.error || translate('iconLibrary.proxyFailed', undefined, { status: proxyResponse.status })
        };
      }

      payload = proxyJson.data;
      if (typeof proxyJson.finalUrl === 'string' && proxyJson.finalUrl) {
        effectiveUrl = proxyJson.finalUrl;
      }
    }

    const parsed = parseIconLibraryPayload(payload, {
      sourceId: source.id,
      sourceName: source.name,
      sourceUrl: effectiveUrl,
      format: source.format
    });

    if (parsed.length === 0) {
      return {
        ok: false,
        items: [],
        total: 0,
        error: translate('iconLibrary.noValidItems')
      };
    }

    libraryCache.set(cacheKey, {
      items: parsed,
      expiresAt: Date.now() + LIBRARY_CACHE_TTL_MS
    });

    return {
      ok: true,
      items: parsed,
      total: parsed.length
    };
  } catch (error) {
    if (isAbortError(error)) {
      return {
        ok: false,
        items: [],
        total: 0,
        error: externalSignal?.aborted ? translate('iconLibrary.cancelled') : translate('iconLibrary.timeout')
      };
    }
    return {
      ok: false,
      items: [],
      total: 0,
      error: translate('iconLibrary.connectFailed')
    };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
