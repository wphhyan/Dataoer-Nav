export interface SiteIconCandidate {
    url: string;
    label: string;
}

export interface ExtractedSiteMeta {
    title: string;
    description: string;
    icons: SiteIconCandidate[];
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    middot: '·',
    copy: '©',
    reg: '®',
    laquo: '«',
    raquo: '»',
    hellip: '…'
};

export function decodeHtmlEntities(input: string): string {
    if (!input) return '';
    return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const codePoint = Number.parseInt(entity.slice(2), 16);
            if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
                try {
                    return String.fromCodePoint(codePoint);
                } catch {
                    return full;
                }
            }
            return full;
        }
        if (entity.startsWith('#')) {
            const codePoint = Number.parseInt(entity.slice(1), 10);
            if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
                try {
                    return String.fromCodePoint(codePoint);
                } catch {
                    return full;
                }
            }
            return full;
        }
        const named = NAMED_HTML_ENTITIES[entity.toLowerCase()];
        return named !== undefined ? named : full;
    });
}

export function extractCharsetFromContentType(contentType: string): string {
    const match = /charset\s*=\s*["']?([a-zA-Z0-9._-]+)/i.exec(contentType || '');
    return match?.[1]?.trim().toLowerCase() || 'utf-8';
}

export function extractCharsetFromHtmlPrefix(asciiPrefix: string): string | null {
    const directMeta = /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)/i.exec(asciiPrefix);
    if (directMeta?.[1]) {
        return directMeta[1].trim().toLowerCase();
    }
    return null;
}

function normalizeWhitespace(input: string): string {
    return input.replace(/\s+/g, ' ').trim();
}

function parseHtmlAttributes(attrText: string): Record<string, string> {
    const attrs: Record<string, string> = {};
    const attrPattern = /([a-zA-Z_:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match: RegExpExecArray | null;
    while ((match = attrPattern.exec(attrText)) !== null) {
        const key = match[1].toLowerCase();
        const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
        attrs[key] = decodeHtmlEntities(rawVal).trim();
    }
    return attrs;
}

function parseMaxIconDimension(sizes: string): number {
    if (!sizes) return 0;
    let best = 0;
    const sizePattern = /(\d+)\s*[xX×]\s*(\d+)/g;
    let match: RegExpExecArray | null;
    while ((match = sizePattern.exec(sizes)) !== null) {
        const w = Number.parseInt(match[1], 10);
        const h = Number.parseInt(match[2], 10);
        if (Number.isFinite(w) && Number.isFinite(h)) {
            best = Math.max(best, w, h);
        }
    }
    return best;
}

function formatIconSizesLabel(sizes: string): string {
    const match = /(\d+)\s*[xX×]\s*(\d+)/.exec(sizes || '');
    if (!match) return '';
    return `${match[1]}×${match[2]}`;
}

export function extractSiteMetadataFromHtml(
    html: string,
    finalUrl: string,
    options: {
        isAllowedIconUrl: (rawUrl: string) => boolean;
        faviconProxyUrl?: string;
    }
): ExtractedSiteMeta {
    const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
    const rawRegion = headMatch ? headMatch[1] : html;

    const cleaned = rawRegion
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<(script|style|noscript)\b[\s\S]*$/i, ' ');

    const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(cleaned);
    const titleTagText = titleMatch ? normalizeWhitespace(decodeHtmlEntities(titleMatch[1])) : '';

    let ogTitle = '';
    let twitterTitle = '';
    let metaDescription = '';
    let ogDescription = '';
    let twitterDescription = '';

    const metaPattern = /<meta\b([^>]*?)>/gi;
    let metaMatch: RegExpExecArray | null;
    while ((metaMatch = metaPattern.exec(cleaned)) !== null) {
        const attrs = parseHtmlAttributes(metaMatch[1]);
        const name = (attrs.name || '').toLowerCase();
        const property = (attrs.property || '').toLowerCase();
        const content = normalizeWhitespace(attrs.content || '');
        if (!content) continue;

        if ((property === 'og:title' || name === 'og:title') && !ogTitle) {
            ogTitle = content;
        } else if ((name === 'twitter:title' || property === 'twitter:title') && !twitterTitle) {
            twitterTitle = content;
        } else if (name === 'description' && !metaDescription) {
            metaDescription = content;
        } else if ((property === 'og:description' || name === 'og:description') && !ogDescription) {
            ogDescription = content;
        } else if ((name === 'twitter:description' || property === 'twitter:description') && !twitterDescription) {
            twitterDescription = content;
        }
    }

    const title = (titleTagText || ogTitle || twitterTitle).slice(0, 120);
    const description = (metaDescription || ogDescription || twitterDescription).slice(0, 240);

    const parsedCandidates: Array<SiteIconCandidate & { score: number }> = [];
    const linkPattern = /<link\b([^>]*?)>/gi;
    let linkMatch: RegExpExecArray | null;

    while ((linkMatch = linkPattern.exec(cleaned)) !== null) {
        const attrs = parseHtmlAttributes(linkMatch[1]);
        const relTokens = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
        const isAppleTouch = relTokens.includes('apple-touch-icon') || relTokens.includes('apple-touch-icon-precomposed');
        const isIcon = relTokens.includes('icon') || isAppleTouch;
        if (!isIcon || !attrs.href) continue;

        let resolvedUrl: URL;
        try {
            resolvedUrl = new URL(attrs.href, finalUrl);
        } catch {
            continue;
        }
        const resolvedStr = resolvedUrl.toString();
        if (!options.isAllowedIconUrl(resolvedStr)) continue;

        const isSvg = (attrs.type || '').toLowerCase() === 'image/svg+xml'
            || resolvedUrl.pathname.toLowerCase().endsWith('.svg');
        const maxDim = parseMaxIconDimension(attrs.sizes || '');
        const sizeLabel = formatIconSizesLabel(attrs.sizes || '');

        let label = '页面图标';
        let score = 100;
        if (isSvg) {
            label = 'SVG 图标';
            score = 1000;
        } else if (isAppleTouch) {
            label = sizeLabel ? `Apple ${sizeLabel}` : 'Apple 图标';
            score = 500 + maxDim;
        } else if (sizeLabel) {
            label = sizeLabel;
            score = 200 + maxDim;
        }

        parsedCandidates.push({ url: resolvedStr, label, score });
    }

    parsedCandidates.sort((a, b) => b.score - a.score);

    const icons: SiteIconCandidate[] = [];
    const seenUrls = new Set<string>();
    const pushIcon = (candidate: SiteIconCandidate) => {
        if (!candidate.url || seenUrls.has(candidate.url)) return;
        if (icons.length >= 6) return;
        seenUrls.add(candidate.url);
        icons.push(candidate);
    };

    if (options.faviconProxyUrl) {
        pushIcon({ url: options.faviconProxyUrl, label: '同源缓存' });
    }

    for (const candidate of parsedCandidates) {
        pushIcon({ url: candidate.url, label: candidate.label });
    }

    try {
        const origin = new URL(finalUrl).origin;
        const defaultIcoUrl = `${origin}/favicon.ico`;
        if (options.isAllowedIconUrl(defaultIcoUrl)) {
            pushIcon({ url: defaultIcoUrl, label: '站点默认' });
        }
    } catch {
        // Ignore malformed finalUrl
    }

    return { title, description, icons };
}
