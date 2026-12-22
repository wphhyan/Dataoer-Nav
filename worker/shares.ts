import {
    authenticateApiToken,
    authenticateWritePassword,
    buildPublicMeta,
    buildSafeData,
    loadApiTokens,
    loadCurrentData,
    normalizeApiScopes,
    randomUrlSafeToken,
    sha256Hex,
    toPublicApiToken
} from './auth';
import { jsonResponse, parseJsonBody, rateLimitResponse } from './http';
import {
    API_TOKEN_MAX_COUNT,
    API_TOKEN_PREFIX,
    ApiTokenRecord,
    Env,
    KV_API_TOKENS_KEY,
    KV_SHARE_PREFIX,
    SHARE_MAX_COUNT,
    SHARE_MAX_TTL_DAYS,
    SHARE_TOKEN_PATTERN,
    SYNC_API_VERSION,
    ShareRecord,
    YNavSyncData
} from './types';

function pickPublicSiteSettings(settings: any) {
    if (!settings || typeof settings !== 'object') return {};
    return {
        title: settings.title,
        navTitle: settings.navTitle,
        favicon: settings.favicon,
        cardStyle: settings.cardStyle,
        accentColor: settings.accentColor,
        grayScale: settings.grayScale,
        language: settings.language === 'en' ? 'en' : 'zh',
        ...(settings.showTags === true ? { showTags: true } : {})
    };
}

function getCategoryScopeIds(categories: any[], rootId?: string, includeAll = false): Set<string> {
    const ids = new Set<string>();
    if (includeAll || !rootId) {
        categories.forEach((cat: any) => {
            if (cat?.id) ids.add(String(cat.id));
        });
        return ids;
    }
    const childrenByParent = new Map<string, any[]>();
    categories.forEach((cat: any) => {
        if (!cat?.parentId) return;
        const list = childrenByParent.get(cat.parentId) || [];
        list.push(cat);
        childrenByParent.set(cat.parentId, list);
    });
    const queue = [rootId];
    const visited = new Set<string>();
    while (queue.length > 0) {
        const current = queue.shift() as string;
        if (visited.has(current)) continue;
        visited.add(current);
        ids.add(current);
        (childrenByParent.get(current) || []).forEach(child => {
            if (child?.id) queue.push(String(child.id));
        });
    }
    return ids;
}

function buildSharePayload(data: YNavSyncData, share: ShareRecord) {
    const allCategories = (data.categories || []) as any[];
    const categoryById = new Map<string, any>();
    allCategories.forEach((cat: any) => {
        if (cat?.id) categoryById.set(cat.id, cat);
    });
    const isCategoryHidden = (cat: any): boolean => {
        const visited = new Set<string>();
        let current: any = cat;
        while (current) {
            if (current.hidden) return true;
            if (!current.parentId || visited.has(current.parentId)) return false;
            visited.add(current.parentId);
            current = categoryById.get(current.parentId);
        }
        return false;
    };
    const visibleCategories = allCategories.filter((cat: any) => !isCategoryHidden(cat));
    const scopeIds = share.categoryId
        ? getCategoryScopeIds(visibleCategories, share.categoryId, false)
        : getCategoryScopeIds(visibleCategories, undefined, true);
    if (share.categoryId && !categoryById.has(share.categoryId)) {
        scopeIds.clear();
    }
    const scopedCategories = visibleCategories
        .filter((cat: any) => scopeIds.has(String(cat.id)))
        .map((cat: any) => ({
            id: cat.id,
            name: cat.name,
            icon: cat.icon,
            ...(cat.parentId ? { parentId: cat.parentId } : {})
        }));
    const scopedCategoryIds = new Set(scopedCategories.map((cat: any) => String(cat.id)));
    const links = (data.links || [])
        .filter((link: any) => !link?.hidden && scopedCategoryIds.has(String(link?.categoryId)))
        .map((link: any) => ({
            id: link.id,
            title: link.title,
            url: link.url,
            ...(link.icon ? { icon: link.icon } : {}),
            ...(link.iconTone ? { iconTone: link.iconTone } : {}),
            ...(link.description ? { description: link.description } : {}),
            ...(Array.isArray(link.tags) && link.tags.length > 0 ? { tags: link.tags } : {}),
            ...(link.pinned ? { pinned: true } : {}),
            categoryId: link.categoryId,
            createdAt: link.createdAt,
            ...(typeof link.order === 'number' ? { order: link.order } : {})
        }));
    return {
        success: true,
        apiVersion: SYNC_API_VERSION,
        generatedAt: Date.now(),
        share: {
            id: share.id,
            createdAt: share.createdAt,
            ...(share.expiresAt ? { expiresAt: share.expiresAt } : {}),
            ...(share.categoryId ? { categoryId: share.categoryId } : {})
        },
        site: pickPublicSiteSettings(data.siteSettings),
        categories: scopedCategories,
        links,
        meta: buildPublicMeta(data.meta)
    };
}

function sanitizeShareRecord(raw: any): ShareRecord | null {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !SHARE_TOKEN_PATTERN.test(raw.id)) return null;
    return {
        id: raw.id,
        ...(typeof raw.categoryId === 'string' ? { categoryId: raw.categoryId } : {}),
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
        ...(typeof raw.expiresAt === 'number' ? { expiresAt: raw.expiresAt } : {})
    };
}

export async function handlePublicShare(request: Request, env: Env, url: URL): Promise<Response> {
    if (request.method !== 'GET') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
    }
    let pathToken = '';
    if (url.pathname.startsWith('/api/v1/share/')) {
        try {
            pathToken = decodeURIComponent(url.pathname.slice('/api/v1/share/'.length).replace(/\/+$/, ''));
        } catch {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接无效' }, 400);
        }
    }
    const token = pathToken || (url.searchParams.get('token') || '');
    if (!SHARE_TOKEN_PATTERN.test(token)) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接无效' }, 400);
    }
    const raw = await env.YNAV_WORKER_KV.get(`${KV_SHARE_PREFIX}${token}`, 'json');
    const share = sanitizeShareRecord(raw);
    if (!share) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接不存在或已失效' }, 404);
    }
    if (share.expiresAt && share.expiresAt <= Date.now()) {
        await env.YNAV_WORKER_KV.delete(`${KV_SHARE_PREFIX}${token}`);
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接已过期' }, 410);
    }
    const data = await loadCurrentData(env);
    if (!data) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '云端暂无数据' }, 404);
    }
    return jsonResponse(buildSharePayload(data, share), 200);
}

export async function handleApiTokens(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { Allow: 'GET, POST, DELETE, OPTIONS', 'Cache-Control': 'no-store' }
        });
    }
    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok) {
        if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
    }
    if (request.method === 'GET') {
        const records = await loadApiTokens(env);
        return jsonResponse({
            success: true,
            apiVersion: SYNC_API_VERSION,
            tokens: records.map(toPublicApiToken).sort((a, b) => b.createdAt - a.createdAt)
        });
    }
    if (request.method === 'POST') {
        const body = await parseJsonBody<{ name?: string; scopes?: unknown }>(request);
        if (!body) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
        }
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
        if (!name) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请填写 Token 名称' }, 400);
        }
        const records = await loadApiTokens(env);
        if (records.length >= API_TOKEN_MAX_COUNT) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: `最多创建 ${API_TOKEN_MAX_COUNT} 个 Token` }, 400);
        }
        const scopes = normalizeApiScopes(body.scopes);
        const token = `${API_TOKEN_PREFIX}${randomUrlSafeToken(24)}`;
        const record: ApiTokenRecord = {
            id: `tok_${randomUrlSafeToken(8)}`,
            name,
            hash: await sha256Hex(token),
            prefix: token.slice(0, 12),
            scopes,
            createdAt: Date.now()
        };
        records.push(record);
        await env.YNAV_WORKER_KV.put(KV_API_TOKENS_KEY, JSON.stringify(records));
        return jsonResponse({
            success: true,
            apiVersion: SYNC_API_VERSION,
            token,
            record: toPublicApiToken(record)
        }, 201);
    }
    if (request.method === 'DELETE') {
        const url = new URL(request.url);
        let id = url.searchParams.get('id') || '';
        if (!id) {
            const body = await parseJsonBody<{ id?: string }>(request);
            id = body?.id || '';
        }
        if (!id) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '缺少 id' }, 400);
        }
        const records = await loadApiTokens(env);
        const next = records.filter(record => record.id !== id);
        if (next.length === records.length) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Token 不存在' }, 404);
        }
        await env.YNAV_WORKER_KV.put(KV_API_TOKENS_KEY, JSON.stringify(next));
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION });
    }
    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
}

export async function handleApiShares(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { Allow: 'GET, POST, DELETE, OPTIONS', 'Cache-Control': 'no-store' }
        });
    }
    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok) {
        if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
    }
    if (request.method === 'GET') {
        const listed = await env.YNAV_WORKER_KV.list({ prefix: KV_SHARE_PREFIX });
        const shares: ShareRecord[] = [];
        for (const key of listed.keys) {
            const raw = await env.YNAV_WORKER_KV.get(key.name, 'json');
            const share = sanitizeShareRecord(raw);
            if (!share) continue;
            if (share.expiresAt && share.expiresAt <= Date.now()) {
                await env.YNAV_WORKER_KV.delete(key.name);
                continue;
            }
            shares.push(share);
        }
        shares.sort((a, b) => b.createdAt - a.createdAt);
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, shares });
    }
    if (request.method === 'POST') {
        const body = await parseJsonBody<{ categoryId?: string | null; expiresInDays?: number }>(request);
        if (!body) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
        }
        const data = await loadCurrentData(env);
        if (!data) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '云端暂无数据，无法创建分享' }, 400);
        }
        const categoryId = typeof body.categoryId === 'string' && body.categoryId.trim()
            ? body.categoryId.trim()
            : undefined;
        if (categoryId && !(data.categories || []).some((cat: any) => cat?.id === categoryId)) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分类不存在' }, 400);
        }
        if (categoryId) {
            const categories = (data.categories || []) as any[];
            const categoryById = new Map(categories.map((cat: any) => [cat?.id, cat]));
            let current = categoryById.get(categoryId);
            const visited = new Set<string>();
            while (current) {
                if (current.hidden) {
                    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '隐藏分类不能创建公开分享' }, 400);
                }
                if (!current.parentId || visited.has(current.parentId)) break;
                visited.add(current.parentId);
                current = categoryById.get(current.parentId);
            }
        }
        const existingShares = await env.YNAV_WORKER_KV.list({ prefix: KV_SHARE_PREFIX });
        if (existingShares.keys.length >= SHARE_MAX_COUNT) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: `最多创建 ${SHARE_MAX_COUNT} 个分享链接` }, 400);
        }
        const requestedDays = typeof body.expiresInDays === 'number' && Number.isFinite(body.expiresInDays)
            ? Math.round(body.expiresInDays)
            : 30;
        const ttlDays = requestedDays <= 0 ? 0 : Math.min(SHARE_MAX_TTL_DAYS, Math.max(1, requestedDays));
        const now = Date.now();
        const token = randomUrlSafeToken(18);
        const record: ShareRecord = {
            id: token,
            ...(categoryId ? { categoryId } : {}),
            createdAt: now,
            ...(ttlDays > 0 ? { expiresAt: now + ttlDays * 24 * 60 * 60 * 1000 } : {})
        };
        await env.YNAV_WORKER_KV.put(`${KV_SHARE_PREFIX}${token}`, JSON.stringify(record), {
            ...(ttlDays > 0 ? { expirationTtl: ttlDays * 24 * 60 * 60 } : {})
        });
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, share: record }, 201);
    }
    if (request.method === 'DELETE') {
        const url = new URL(request.url);
        let id = url.searchParams.get('id') || '';
        if (!id) {
            const body = await parseJsonBody<{ id?: string }>(request);
            id = body?.id || '';
        }
        if (!SHARE_TOKEN_PATTERN.test(id)) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '缺少或无效的分享 ID' }, 400);
        }
        await env.YNAV_WORKER_KV.delete(`${KV_SHARE_PREFIX}${id}`);
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION });
    }
    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
}

export async function handleApiFeed(request: Request, env: Env): Promise<Response> {
    const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, X-API-Token'
    };
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
    }
    if (request.method !== 'GET') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
    }
    const url = new URL(request.url);
    const data = await loadCurrentData(env);
    const tokenRecord = await authenticateApiToken(request, env);
    const tokenCanRead = Boolean(tokenRecord && normalizeApiScopes(tokenRecord.scopes).some(scope => scope === 'read' || scope === 'write'));
    const isWebmaster = (data?.siteSettings as any)?.siteMode === 'webmaster';
    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok && writeAuth.rateLimited) {
        return rateLimitResponse(writeAuth.retryAfterSeconds);
    }
    const passwordCanWrite = writeAuth.ok;
    if (!data) {
        if (!tokenCanRead && !passwordCanWrite && !isWebmaster) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
        }
        return new Response(JSON.stringify({
            success: true,
            apiVersion: SYNC_API_VERSION,
            generatedAt: Date.now(),
            site: {},
            categories: [],
            links: [],
            meta: buildPublicMeta(undefined)
        }), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                ...corsHeaders
            }
        });
    }
    if (!tokenCanRead && !passwordCanWrite && !isWebmaster) {
        return new Response(JSON.stringify({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }), {
            status: 401,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                ...corsHeaders
            }
        });
    }
    const safeData = buildSafeData(data, false);
    const categoryFilter = url.searchParams.get('category');
    const tagFilter = (url.searchParams.get('tag') || '').trim().toLowerCase();
    const query = (url.searchParams.get('q') || '').trim().toLowerCase();
    const limitRaw = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(500, Math.floor(limitRaw)) : 200;
    let categories = safeData.categories || [];
    let links = safeData.links || [];
    if (categoryFilter) {
        const scope = getCategoryScopeIds(categories, categoryFilter, false);
        categories = categories.filter((cat: any) => scope.has(String(cat.id)));
        links = links.filter((link: any) => scope.has(String(link.categoryId)));
    }
    if (tagFilter) {
        links = links.filter((link: any) => Array.isArray(link.tags)
            && link.tags.some((tag: unknown) => typeof tag === 'string' && tag.toLowerCase() === tagFilter));
    }
    if (query) {
        links = links.filter((link: any) => {
            const haystack = [
                link.title,
                link.url,
                link.description,
                link.note,
                ...(Array.isArray(link.tags) ? link.tags : [])
            ].filter(Boolean).join(' ').toLowerCase();
            return haystack.includes(query);
        });
    }
    links = links.slice(0, limit);
    const payload = {
        success: true,
        apiVersion: SYNC_API_VERSION,
        generatedAt: Date.now(),
        site: pickPublicSiteSettings(data.siteSettings),
        categories,
        links,
        meta: buildPublicMeta(data.meta)
    };
    return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            ...corsHeaders
        }
    });
}
