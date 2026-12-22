import { AIConfig } from "../types";
import { AI_PROXY_API_ENDPOINT, SYNC_PASSWORD_KEY } from "../utils/constants";
import { safeGetStorage } from "../utils/storage";
import { LinkOrganizeSuggestion, parseOrganizeResponse } from "../utils/aiOrganize";
import { translate } from "../i18n";

const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const AI_REQUEST_TIMEOUT_MS = 15000;
const AI_PROXY_REQUEST_TIMEOUT_MS = 22000;

export interface TestConnectionResult {
    ok: boolean;
    message: string;
}

export interface FetchModelsResult {
    models: string[];
    error?: string;
    endpoint?: string;
}

export interface AIPageContext {
    pageTitle?: string;
    pageDescription?: string;
}

interface AIHttpResponse {
    ok: boolean;
    status: number;
    text: string;
}

const isLoopbackHost = (hostname: string): boolean => {
    const clean = hostname.toLowerCase();
    return clean === 'localhost' || clean === '127.0.0.1' || clean === '[::1]' || clean === '::1';
};

const isLocalOrPrivateHost = (value: string): boolean => {
    const hostPart = value.split('/')[0].split(':')[0].toLowerCase();
    if (!hostPart) return false;
    if (isLoopbackHost(hostPart) || hostPart === '0.0.0.0') {
        return true;
    }
    if (hostPart.endsWith('.local')) return true;
    if (/^10\./.test(hostPart) || /^192\.168\./.test(hostPart)) return true;
    return /^172\.(1[6-9]|2\d|3[01])\./.test(hostPart);
};

const isPublicHttpsEndpoint = (rawUrl: string): boolean => {
    try {
        const parsed = new URL(rawUrl);
        return parsed.protocol === 'https:' && !isLocalOrPrivateHost(parsed.hostname);
    } catch {
        return false;
    }
};

const getMixedContentError = (rawUrl: string): string | null => {
    if (typeof window === 'undefined' || window.location?.protocol !== 'https:') {
        return null;
    }
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname)) {
            return translate('aiService.mixedContent');
        }
    } catch {
        return null;
    }
    return null;
};

const normalizeBaseUrl = (rawBaseUrl?: string): string => {
    const trimmed = (rawBaseUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const protocol = isLocalOrPrivateHost(trimmed) ? 'http://' : 'https://';
    return `${protocol}${trimmed}`;
};

const fetchWithTimeout = async (url: string, init: RequestInit, timeoutMs = AI_REQUEST_TIMEOUT_MS): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, {
            ...init,
            signal: controller.signal
        });
    } finally {
        clearTimeout(timer);
    }
};

const buildOpenAIHeaders = (apiKey: string, includeJsonContentType = false): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (includeJsonContentType) {
        headers['Content-Type'] = 'application/json';
    }
    const cleanKey = apiKey.trim();
    if (cleanKey) {
        headers['Authorization'] = `Bearer ${cleanKey}`;
    }
    return headers;
};

const extractErrorSnippet = (rawText: string): string => {
    const trimmed = rawText.trim();
    if (!trimmed) return '';
    try {
        const parsed = JSON.parse(trimmed);
        const msg = parsed?.error?.message || parsed?.message || parsed?.detail;
        if (typeof msg === 'string' && msg.trim()) {
            return msg.trim().slice(0, 120);
        }
    } catch {
        // Ignore invalid JSON error payloads
    }
    return trimmed.replace(/\s+/g, ' ').slice(0, 120);
};

const formatHttpError = (status: number, rawText: string, isModelsRequest: boolean): string => {
    const snippet = extractErrorSnippet(rawText);
    if (status === 401 || status === 403) {
        return translate('aiService.authFailed');
    }
    if (status === 404) {
        return isModelsRequest
            ? translate('aiService.modelsEndpoint404')
            : translate('aiService.modelNotFound404');
    }
    if (status === 429) {
        return translate('aiService.rateLimited');
    }
    return snippet
        ? translate('aiService.httpError', undefined, { status, snippet })
        : translate('aiService.httpErrorNoSnippet', undefined, { status });
};

const formatNetworkError = (error: unknown, isModelsRequest: boolean): string => {
    if (error instanceof DOMException && error.name === 'AbortError') {
        return translate('aiService.timeout');
    }
    if (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError') {
        return translate('aiService.timeout');
    }
    return isModelsRequest
        ? translate('aiService.corsModels')
        : translate('aiService.corsChat');
};

const performDirectAIRequest = async (
    url: string,
    method: 'GET' | 'POST',
    headers: Record<string, string>,
    body: string | undefined,
    isModelsRequest: boolean
): Promise<AIHttpResponse> => {
    let response: Response;
    try {
        response = await fetchWithTimeout(url, {
            method,
            headers,
            body: method === 'POST' ? body : undefined
        });
    } catch (error) {
        throw new Error(formatNetworkError(error, isModelsRequest));
    }
    const text = await response.text();
    return {
        ok: response.ok,
        status: response.status,
        text
    };
};

const performAIRequest = async (
    url: string,
    init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
    isModelsRequest: boolean
): Promise<AIHttpResponse> => {
    const mixedContentError = getMixedContentError(url);
    if (mixedContentError) {
        throw new Error(mixedContentError);
    }

    if (typeof window !== 'undefined' && isPublicHttpsEndpoint(url)) {
        const syncPassword = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
        const proxyHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
            ...(syncPassword ? { 'X-Sync-Password': syncPassword } : {})
        };

        let proxyResponse: Response | null = null;
        try {
            proxyResponse = await fetchWithTimeout(
                AI_PROXY_API_ENDPOINT,
                {
                    method: 'POST',
                    headers: proxyHeaders,
                    body: JSON.stringify({
                        url,
                        method: init.method,
                        headers: init.headers,
                        ...(init.method === 'POST' && init.body !== undefined ? { body: init.body } : {})
                    })
                },
                AI_PROXY_REQUEST_TIMEOUT_MS
            );
        } catch {
            // 代理端点连接异常时自动尝试浏览器直连
            proxyResponse = null;
        }

        if (proxyResponse && proxyResponse.status !== 404) {
            let envelope: {
                proxyError?: boolean;
                code?: string;
                error?: string;
                status?: number;
                body?: string;
            } | null = null;

            try {
                const parsed = await proxyResponse.json();
                if (parsed && typeof parsed === 'object') {
                    envelope = parsed;
                }
            } catch {
                envelope = null;
            }

            if (envelope) {
                if (envelope.proxyError === false && typeof envelope.status === 'number') {
                    return {
                        ok: envelope.status >= 200 && envelope.status < 300,
                        status: envelope.status,
                        text: typeof envelope.body === 'string' ? envelope.body : ''
                    };
                }

                if (envelope.proxyError === true && envelope.code === 'PROXY_AUTH_REQUIRED') {
                    // 未解锁站长密码时，允许 CORS 的公开接口仍可正常直连
                    try {
                        return await performDirectAIRequest(url, init.method, init.headers, init.body, isModelsRequest);
                    } catch {
                        throw new Error(translate('aiService.proxyAuthRequired'));
                    }
                }

                if (envelope.proxyError === true) {
                    throw new Error(envelope.error || translate('aiService.proxyFailed'));
                }
            }
        }
    }

    return performDirectAIRequest(url, init.method, init.headers, init.body, isModelsRequest);
};

const extractOpenAIMessageText = (content: unknown): string => {
    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
        return content
            .map(part => {
                if (typeof part === 'string') return part;
                if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
                    return (part as { text: string }).text;
                }
                return '';
            })
            .join('')
            .trim();
    }
    return '';
};

const getConfigReadinessError = (config: AIConfig): string | null => {
    if (config.provider === 'gemini') {
        return config.apiKey.trim() ? null : translate('aiService.apiKeyRequired');
    }
    if (!config.apiKey.trim() && !config.baseUrl.trim()) {
        return translate('aiService.baseUrlAndKeyRequired');
    }
    return null;
};

export const isAIConfigReady = (config: AIConfig): boolean => {
    return getConfigReadinessError(config) === null;
};

const resolveGeminiBaseUrl = (baseUrl?: string): string => {
    const normalized = normalizeBaseUrl(baseUrl);
    if (!normalized) return DEFAULT_GEMINI_BASE_URL;
    // 防止从 OpenAI 切换回 Gemini 时误把 OpenAI 地址当成 Gemini 反代
    if (/api\.openai\.com/i.test(normalized) || /\/chat\/completions$/i.test(normalized)) {
        return DEFAULT_GEMINI_BASE_URL;
    }
    return normalized.replace(/\/v1beta$/i, '');
};

const callGemini = async (config: AIConfig, prompt: string): Promise<string> => {
    const modelName = (config.model || 'gemini-2.5-flash').trim().replace(/^models\//, '');
    const baseUrl = resolveGeminiBaseUrl(config.baseUrl);
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;

    const response = await performAIRequest(
        endpoint,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': config.apiKey.trim()
            },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }]
            })
        },
        false
    );

    if (!response.ok) {
        throw new Error(formatHttpError(response.status, response.text, false));
    }

    const data = JSON.parse(response.text);
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
        .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
        .join('')
        .trim();
};

/**
 * 解析 OpenAI 兼容接口的 Chat Completions 完整请求地址
 */
export const resolveOpenAIChatEndpoint = (rawBaseUrl?: string): string => {
    const normalized = normalizeBaseUrl(rawBaseUrl) || DEFAULT_OPENAI_BASE_URL;
    if (/\/chat\/completions$/i.test(normalized)) {
        return normalized;
    }
    try {
        const parsed = new URL(normalized);
        const path = parsed.pathname.replace(/\/+$/, '');
        if (!path || path === '/') {
            return `${parsed.origin}/v1/chat/completions`;
        }
        return `${normalized}/chat/completions`;
    } catch {
        return `${normalized}/chat/completions`;
    }
};

/**
 * 解析 OpenAI 兼容接口的 Models 完整请求地址
 */
export const resolveOpenAIModelsEndpoint = (rawBaseUrl?: string): string => {
    let normalized = normalizeBaseUrl(rawBaseUrl) || DEFAULT_OPENAI_BASE_URL;
    normalized = normalized.replace(/\/chat\/completions$/i, '');
    if (/\/models$/i.test(normalized)) {
        return normalized;
    }
    try {
        const parsed = new URL(normalized);
        const path = parsed.pathname.replace(/\/+$/, '');
        if (!path || path === '/') {
            return `${parsed.origin}/v1/models`;
        }
        return `${normalized}/models`;
    } catch {
        return `${normalized}/models`;
    }
};

const GEMINI_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{8,}$/;

const isOpenAIDefaultHost = (endpoint: string): boolean => {
    try {
        return new URL(endpoint).hostname.toLowerCase() === 'api.openai.com';
    } catch {
        return false;
    }
};

/** 最后一道发送护栏：禁止旧 Gemini Key 被当作 Bearer Token 发往 OpenAI 默认域名。 */
const assertNoLegacyGeminiKey = (endpoint: string, apiKey: string): void => {
    if (GEMINI_KEY_PATTERN.test(apiKey.trim()) && isOpenAIDefaultHost(endpoint)) {
        throw new Error(translate('aiService.legacyGeminiKeyBlocked'));
    }
};

const requestOpenAIChat = async (config: AIConfig, systemPrompt: string, userPrompt: string): Promise<string> => {
    const model = config.model.trim();
    if (!model) {
        throw new Error(translate('aiService.modelRequired'));
    }

    const endpoint = resolveOpenAIChatEndpoint(config.baseUrl);
    assertNoLegacyGeminiKey(endpoint, config.apiKey);
    const response = await performAIRequest(
        endpoint,
        {
            method: 'POST',
            headers: buildOpenAIHeaders(config.apiKey, true),
            body: JSON.stringify({
                model,
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                temperature: 0.7
            })
        },
        false
    );

    if (!response.ok) {
        throw new Error(formatHttpError(response.status, response.text, false));
    }

    const data = JSON.parse(response.text);
    return extractOpenAIMessageText(data?.choices?.[0]?.message?.content);
};

/**
 * Helper to call OpenAI Compatible API
 */
const callOpenAICompatible = async (config: AIConfig, systemPrompt: string, userPrompt: string): Promise<string> => {
    try {
        return await requestOpenAIChat(config, systemPrompt, userPrompt);
    } catch (e) {
        console.error("OpenAI Call Failed", e);
        return "";
    }
};

const buildPageContextLines = (pageContext?: AIPageContext): string => {
    const lines: string[] = [];
    const pageTitle = pageContext?.pageTitle?.trim();
    const pageDescription = pageContext?.pageDescription?.trim();
    if (pageTitle) {
        lines.push(`Page Title: ${pageTitle}`);
    }
    if (pageDescription) {
        lines.push(`Page Meta Description: ${pageDescription}`);
    }
    return lines.length > 0 ? `\n      ${lines.join('\n      ')}` : '';
};

/**
 * Uses configured AI to generate a description (returns null on failure instead of placeholder text)
 */
export const generateLinkDescription = async (
    title: string,
    url: string,
    config: AIConfig,
    pageContext?: AIPageContext
): Promise<string | null> => {
    if (!isAIConfigReady(config)) {
        return null;
    }
    if (config.provider === 'openai' && !config.model.trim()) {
        return null;
    }

    const contextBlock = buildPageContextLines(pageContext);
    const prompt = `
      Title: ${title}
      URL: ${url}${contextBlock}
      Please write a very short description (max 15 words) in Chinese (Simplified) that explains what this website is for. Return ONLY the description text. No quotes.
  `;

    try {
        if (config.provider === 'gemini') {
            const text = await callGemini(config, `I have a website bookmark. ${prompt}`);
            return text.trim() || null;
        } else {
            const result = await callOpenAICompatible(
                config,
                "You are a helpful assistant that summarizes website bookmarks.",
                prompt
            );
            return result.trim() || null;
        }
    } catch (error) {
        console.error("AI generation error:", error);
        return null;
    }
};

/**
 * 为单条链接生成描述 / 标签 / 分类建议（用于批量整理预览）
 */
export const organizeLinkWithAI = async (
    link: { title: string; url: string; description?: string; tags?: string[] },
    categories: Array<{ id: string; name: string }>,
    config: AIConfig
): Promise<LinkOrganizeSuggestion | null> => {
    if (!isAIConfigReady(config)) return null;
    if (config.provider === 'openai' && !config.model.trim()) return null;

    const categoryList = categories.map(category => `${category.id}: ${category.name}`).join('\n');
    const prompt = `You organize website bookmarks.
Bookmark: ${link.title}
URL: ${link.url}
Current description: ${link.description || '(empty)'}
Current tags: ${(link.tags || []).join(', ') || '(empty)'}

Available categories (id: name):
${categoryList || '(none)'}

Return ONLY a JSON object with this exact shape:
{"description":"a concise description in the same language as the title, max 20 words","tags":["1-4 short tags in the same language"],"categoryId":"one id from the list above, or empty string"}.
Do not include markdown code fences or extra text.`;

    try {
        let text = '';
        if (config.provider === 'gemini') {
            text = await callGemini(config, prompt);
        } else {
            text = await requestOpenAIChat(
                config,
                'You are a precise bookmark organization assistant. Reply with JSON only.',
                prompt
            );
        }
        return parseOrganizeResponse(text, categories.map(category => category.id));
    } catch (error) {
        console.error('AI organize error:', error);
        return null;
    }
};

/**
 * Suggests a category
 */
export const suggestCategory = async (
    title: string,
    url: string,
    categories: { id: string, name: string }[],
    config: AIConfig,
    pageContext?: AIPageContext
): Promise<string | null> => {
    if (!isAIConfigReady(config)) return null;
    if (config.provider === 'openai' && !config.model.trim()) return null;
    if (categories.length === 0) return null;

    const fallbackId = categories.find(c => c.id === 'common')?.id || categories[0].id;

    const catList = categories.map(c => `${c.id}: ${c.name}`).join('\n');
    const contextBlock = buildPageContextLines(pageContext);
    const prompt = `
        Website: "${title}" (${url})${contextBlock}

        Available Categories:
        ${catList}

        Return ONLY the 'id' of the best matching category. If unsure, return '${fallbackId}'.
    `;

    const normalizeCategoryId = (value: string | null | undefined): string | null => {
        if (!value) return null;
        const trimmed = value.trim();
        if (!trimmed) return null;
        return categories.some(c => c.id === trimmed) ? trimmed : fallbackId;
    };

    try {
        if (config.provider === 'gemini') {
            const text = await callGemini(config, `Task: Categorize this website.\n${prompt}`);
            return normalizeCategoryId(text);
        } else {
            const result = await callOpenAICompatible(
                config,
                "You are an intelligent classification assistant. You only output the category ID.",
                prompt
            );
            return normalizeCategoryId(result);
        }
    } catch (e) {
        console.error(e);
        return null;
    }
};

/**
 * Tests the connection to the AI provider with detailed status
 */
export const testAIConnectionDetailed = async (config: AIConfig): Promise<TestConnectionResult> => {
    const readinessError = getConfigReadinessError(config);
    if (readinessError) {
        return { ok: false, message: readinessError };
    }
    if (config.provider === 'openai' && !config.model.trim()) {
        return { ok: false, message: translate('aiService.modelRequired') };
    }

    try {
        if (config.provider === 'gemini') {
            await callGemini(config, "Hello");
            return { ok: true, message: translate('aiService.connectedDetail') };
        } else {
            await requestOpenAIChat(
                config,
                "You are a connection tester.",
                "Ping"
            );
            return { ok: true, message: translate('aiService.connectedDetail') };
        }
    } catch (e) {
        const message = e instanceof Error && e.message ? e.message : translate('aiService.testFailed');
        return { ok: false, message };
    }
};

/**
 * Tests the connection to the AI provider
 */
export const testAIConnection = async (config: AIConfig): Promise<boolean> => {
    const result = await testAIConnectionDetailed(config);
    return result.ok;
};

const extractOpenAIModelIds = (payload: unknown): string[] => {
    const ids: string[] = [];
    const pushItem = (item: unknown) => {
        if (typeof item === 'string') {
            const trimmed = item.trim();
            if (trimmed) ids.push(trimmed);
            return;
        }
        if (item && typeof item === 'object') {
            const record = item as { id?: unknown; name?: unknown; model?: unknown };
            const candidate = record.id ?? record.name ?? record.model;
            if (typeof candidate === 'string' && candidate.trim()) {
                ids.push(candidate.trim().replace(/^models\//, ''));
            }
        }
    };

    if (Array.isArray(payload)) {
        payload.forEach(pushItem);
    } else if (payload && typeof payload === 'object') {
        const obj = payload as { data?: unknown; models?: unknown };
        if (Array.isArray(obj.data)) {
            obj.data.forEach(pushItem);
        } else if (Array.isArray(obj.models)) {
            obj.models.forEach(pushItem);
        }
    }

    return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
};

/**
 * Fetches available models from the provider with error diagnostics
 */
export const fetchAvailableModelsDetailed = async (config: AIConfig): Promise<FetchModelsResult> => {
    const readinessError = getConfigReadinessError(config);
    if (readinessError) {
        return { models: [], error: readinessError };
    }

    if (config.provider === 'gemini') {
        const baseUrl = resolveGeminiBaseUrl(config.baseUrl);
        const endpoint = `${baseUrl}/v1beta/models`;
        let response: AIHttpResponse;
        try {
            response = await performAIRequest(
                endpoint,
                {
                    method: 'GET',
                    headers: { 'x-goog-api-key': config.apiKey.trim() }
                },
                true
            );
        } catch (error) {
            return {
                models: [],
                endpoint,
                error: error instanceof Error && error.message ? error.message : formatNetworkError(error, true)
            };
        }

        if (!response.ok) {
            return { models: [], endpoint, error: formatHttpError(response.status, response.text, true) };
        }

        try {
            const data = JSON.parse(response.text);
            const rawModels = Array.isArray(data?.models) ? data.models : [];
            const hasGenerationMetadata = rawModels.some(
                (m: any) => Array.isArray(m?.supportedGenerationMethods)
            );
            const filtered = hasGenerationMetadata
                ? rawModels.filter((m: any) =>
                    !Array.isArray(m?.supportedGenerationMethods) ||
                    m.supportedGenerationMethods.includes('generateContent')
                )
                : rawModels;

            const models = Array.from(new Set<string>(
                filtered
                    .map((m: any) => (typeof m?.name === 'string' ? m.name.replace(/^models\//, '').trim() : ''))
                    .filter(Boolean)
            )).sort((a, b) => a.localeCompare(b));

            if (models.length === 0) {
                return {
                    models: [],
                    endpoint,
                    error: translate('aiService.noModelsReturned')
                };
            }
            return { models, endpoint };
        } catch {
            return { models: [], endpoint, error: translate('aiService.parseModelsFailed') };
        }
    }

    const endpoint = resolveOpenAIModelsEndpoint(config.baseUrl);
    try {
        assertNoLegacyGeminiKey(endpoint, config.apiKey);
    } catch (error) {
        return {
            models: [],
            endpoint,
            error: error instanceof Error && error.message ? error.message : formatNetworkError(error, true)
        };
    }
    let response: AIHttpResponse;
    try {
        response = await performAIRequest(
            endpoint,
            {
                method: 'GET',
                headers: buildOpenAIHeaders(config.apiKey, false)
            },
            true
        );
    } catch (error) {
        return {
            models: [],
            endpoint,
            error: error instanceof Error && error.message ? error.message : formatNetworkError(error, true)
        };
    }

    if (!response.ok) {
        return { models: [], endpoint, error: formatHttpError(response.status, response.text, true) };
    }

    try {
        const data = JSON.parse(response.text);
        const models = extractOpenAIModelIds(data);
        if (models.length === 0) {
            return {
                models: [],
                endpoint,
                error: translate('aiService.noModelsReturned')
            };
        }
        return { models, endpoint };
    } catch {
        return { models: [], endpoint, error: translate('aiService.parseModelsFormatFailed') };
    }
};

/**
 * Fetches available models from the provider
 */
export const fetchAvailableModels = async (config: AIConfig): Promise<string[]> => {
    const result = await fetchAvailableModelsDetailed(config);
    return result.models;
};
