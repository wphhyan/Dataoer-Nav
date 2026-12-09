const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:']);

const BLOCKED_SCHEMES = new Set([
    'javascript',
    'data',
    'vbscript',
    'file',
    'about',
    'chrome',
    'edge',
    'blob',
    'mailto',
    'tel',
]);

const BARE_HOST_PORT_PATTERN = /^[a-zA-Z0-9.-]+:\d+(?:[/?#]|$)/;
const HAS_SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

/**
 * 判断输入是否为合法的 http/https 完整 URL。
 */
export function isSafeHttpUrl(input?: string | null): boolean {
    const raw = (input || '').trim();
    if (!raw) return false;
    try {
        const parsed = new URL(raw);
        return SAFE_URL_PROTOCOLS.has(parsed.protocol);
    } catch {
        return false;
    }
}

/**
 * 规范化用户输入或导入的网址，仅放行 http/https 协议（支持裸域名与 host:port），
 * 拦截 javascript:/data:/vbscript:/file:/about:/chrome: 等危险协议或相对路径。
 */
export function normalizeSafeHttpUrl(input?: string | null): string | null {
    const raw = (input || '').trim();
    if (!raw || raw.startsWith('/')) return null;

    const schemeMatch = HAS_SCHEME_PATTERN.exec(raw);
    if (schemeMatch) {
        const scheme = schemeMatch[1].toLowerCase();
        if (scheme === 'http' || scheme === 'https') {
            try {
                const parsed = new URL(raw);
                return SAFE_URL_PROTOCOLS.has(parsed.protocol) && Boolean(parsed.hostname)
                    ? raw
                    : null;
            } catch {
                return null;
            }
        }
        if (BLOCKED_SCHEMES.has(scheme)) {
            return null;
        }
        if (!BARE_HOST_PORT_PATTERN.test(raw)) {
            return null;
        }
    }

    const withHttps = `https://${raw}`;
    try {
        const parsed = new URL(withHttps);
        return SAFE_URL_PROTOCOLS.has(parsed.protocol) && Boolean(parsed.hostname)
            ? withHttps
            : null;
    } catch {
        return null;
    }
}

/**
 * 返回可用于 `<a href>` 渲染的安全 http/https 链接，不合法时返回 undefined。
 */
export function getSafeHref(input?: string | null): string | undefined {
    const raw = (input || '').trim();
    return isSafeHttpUrl(raw) ? raw : undefined;
}

/**
 * 判断书签导入中的图标地址是否安全（仅允许 http/https、/favicon/ 同源代理或 data:image/）。
 */
export function isSafeBookmarkIconUrl(input?: string | null): boolean {
    const raw = (input || '').trim();
    if (!raw) return false;
    return isSafeHttpUrl(raw) || raw.startsWith('/favicon/') || /^data:image\//i.test(raw);
}
