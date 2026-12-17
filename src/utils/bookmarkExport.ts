import { Category, LinkItem } from '../types';
import { getChildCategories, getTopLevelCategories } from './categoryTree';
import { sanitizeLinkRoutes } from './linkRoutes';
import { isSafeHttpUrl } from './urlSafety';

export interface BookmarkExportOptions {
    links: LinkItem[];
    categories: Category[];
    title?: string;
    includeHidden?: boolean;
    includeNotes?: boolean;
    now?: Date;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderLink(link: LinkItem, nowSeconds: number): string {
    const title = escapeHtml(link.title || link.url);
    const addDate = Math.floor((link.createdAt || Date.now()) / 1000) || nowSeconds;
    const tags = Array.isArray(link.tags) && link.tags.length > 0
        ? ` TAGS="${escapeHtml(link.tags.join(','))}"`
        : '';
    const note = link.description ? `\n        <DD>${escapeHtml(link.description)}` : '';
    return `        <DT><A HREF="${escapeHtml(link.url)}" ADD_DATE="${addDate}"${tags}>${title}</A>${note}`;
}

/**
 * 生成浏览器可导入的 Netscape Bookmark HTML（Chrome / Edge / Firefox 通用）。
 * 按两级分类输出文件夹，未匹配分类的链接放在顶层。
 */
export function buildBookmarksHtml({
    links,
    categories,
    title = 'Dataoer Nav 书签',
    includeHidden = false,
    includeNotes = false,
    now = new Date()
}: BookmarkExportOptions): string {
    const nowSeconds = Math.floor(now.getTime() / 1000);
    const hiddenCategoryIds = new Set<string>();
    categories.forEach(cat => {
        if (!cat.hidden) return;
        hiddenCategoryIds.add(cat.id);
        getChildCategories(categories, cat.id).forEach(child => hiddenCategoryIds.add(child.id));
    });

    const visibleLinks = links.filter(link => (
        link
        && isSafeHttpUrl(link.url)
        && (includeHidden || (!link.hidden && !hiddenCategoryIds.has(link.categoryId)))
    ));
    const visibleCategories = categories.filter(cat => includeHidden || !hiddenCategoryIds.has(cat.id));

    const linksByCategory = new Map<string, LinkItem[]>();
    for (const link of visibleLinks) {
        const list = linksByCategory.get(link.categoryId) || [];
        list.push(link);
        linksByCategory.set(link.categoryId, list);
    }

    const renderedCategoryIds = new Set<string>();
    const lines: string[] = [
        '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
        '<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->',
        '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
        `<TITLE>${escapeHtml(title)}</TITLE>`,
        `<H1>${escapeHtml(title)}</H1>`,
        '<DL><p>'
    ];

    const renderCategory = (cat: Category, indent: string): void => {
        if (renderedCategoryIds.has(cat.id)) return;
        renderedCategoryIds.add(cat.id);
        const catLinks = linksByCategory.get(cat.id) || [];
        const children = getChildCategories(visibleCategories, cat.id);
        if (catLinks.length === 0 && children.length === 0) return;

        lines.push(`${indent}<DT><H3 ADD_DATE="${nowSeconds}">${escapeHtml(cat.name)}</H3>`);
        lines.push(`${indent}<DL><p>`);
        for (const link of catLinks) {
            lines.push(renderLink(link, nowSeconds));
        }
        for (const child of children) {
            renderCategory(child, `${indent}    `);
        }
        lines.push(`${indent}</DL><p>`);
    };

    for (const top of getTopLevelCategories(visibleCategories)) {
        renderCategory(top, '    ');
    }

    // 分类已不存在 / 孤立分类的链接兜底放到顶层
    const knownCategoryIds = new Set(visibleCategories.map(cat => cat.id));
    for (const link of visibleLinks) {
        if (!knownCategoryIds.has(link.categoryId)) {
            lines.push(renderLink(link, nowSeconds));
        }
    }

    lines.push('</DL><p>');

    if (includeNotes) {
        const linksWithNotes = visibleLinks.filter(link => link.note);
        if (linksWithNotes.length > 0) {
            lines.push('<DL><p>');
            for (const link of linksWithNotes) {
                const routes = sanitizeLinkRoutes(link.routes);
                const noteLines = (link.note || '').split('\n');
                lines.push(`    <DT><H3>${escapeHtml(link.title)}（备注）</H3>`);
                lines.push('    <DL><p>');
                for (const line of noteLines) {
                    lines.push(`        <DD>${escapeHtml(line)}`);
                }
                if (routes && routes.length > 0) {
                    for (const route of routes) {
                        lines.push(`        <DD>${escapeHtml(route.name)}: ${escapeHtml(route.url)}`);
                    }
                }
                lines.push('    </DL><p>');
            }
            lines.push('</DL><p>');
        }
    }

    return `${lines.join('\n')}\n`;
}

export function formatBookmarkFilename(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `dataoer-nav-bookmarks-${year}-${month}-${day}.html`;
}
