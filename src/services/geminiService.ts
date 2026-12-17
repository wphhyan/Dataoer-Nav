import { AIConfig } from "../types";
import { AI_PROXY_API_ENDPOINT, SYNC_PASSWORD_KEY } from "../utils/constants";
import { safeGetStorage } from "../utils/storage";
import { LinkOrganizeSuggestion, parseOrganizeResponse } from "../utils/aiOrganize";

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
            return '当前站点为 HTTPS，浏览器禁止直接访问 HTTP 局域网或明文地址；请为该服务配置公网 HTTPS 入口，或使用 HTTPS 云端接口';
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
        return '鉴权失败，请检查 API Key 是否正确或是否有权限';
    }
    if (status === 404) {
        return isModelsRequest
            ? '未找到模型列表接口 (404)，请检查 Base URL 路径（如是否需要带 /v1）'
            : '接口地址或模型不存在 (404)，请检查 Base URL 与模型名称';
    }
    if (status === 429) {
        return '请求过于频繁或额度不足 (429)';
    }
    return snippet ? `接口返回错误 (${status})：${snippet}` : `接口返回错误 (${status})`;
};

const formatNetworkError = (error: unknown, isModelsRequest: boolean): string => {
    if (error instanceof DOMException && error.name === 'AbortError') {
        return '请求超时（15 秒），请检查接口地址或网络连接';
    }
    if (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError') {
        return '请求超时（15 秒），请检查接口地址或网络连接';
    }
    return isModelsRequest
        ? '无法连接到接口，请检查 Base URL 是否正确，或确认该第三方接口允许浏览器跨域（CORS）请求'
        : '无法连接到接口，请检查 Base URL、网络连接或第三方接口的跨域（CORS）设置';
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
                        throw new Error('该第三方接口拒绝浏览器跨域请求，请先在「数据」标签页填写同步密码以启用服务端转发');
                    }
                }

                if (envelope.proxyError === true) {
                    throw new Error(envelope.error || '服务端转发 AI 请求失败');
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
        return config.apiKey.trim() ? null : '请先填写 API Key';
    }
    if (!config.apiKey.trim() && !config.baseUrl.trim()) {
        return '请先填写 Base URL 和 API Key';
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

const requestOpenAIChat = async (config: AIConfig, systemPrompt: string, userPrompt: string): Promise<string> => {
    const model = config.model.trim();
    if (!model) {
        throw new Error('请先选择或输入模型名称');
    }

    const endpoint = resolveOpenAIChatEndpoint(config.baseUrl);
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
        return { ok: false, message: '请先选择或输入模型名称' };
    }

    try {
        if (config.provider === 'gemini') {
            await callGemini(config, "Hello");
            return { ok: true, message: '连接成功，当前接口与模型可正常调用' };
        } else {
            await requestOpenAIChat(
                config,
                "You are a connection tester.",
                "Ping"
            );
            return { ok: true, message: '连接成功，当前接口与模型可正常调用' };
        }
    } catch (e) {
        const message = e instanceof Error && e.message ? e.message : '连接测试失败，请检查配置';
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
                    error: '接口返回成功，但未发现可用模型，可直接手动输入模型名称'
                };
            }
            return { models, endpoint };
        } catch {
            return { models: [], endpoint, error: '解析模型列表响应失败，请检查 Base URL' };
        }
    }

    const endpoint = resolveOpenAIModelsEndpoint(config.baseUrl);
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
                error: '接口返回成功，但未发现可用模型，可直接手动输入模型名称'
            };
        }
        return { models, endpoint };
    } catch {
        return { models: [], endpoint, error: '解析模型列表响应失败，请检查接口返回格式' };
    }
};

/**
 * Fetches available models from the provider
 */
export const fetchAvailableModels = async (config: AIConfig): Promise<string[]> => {
    const result = await fetchAvailableModelsDetailed(config);
    return result.models;
};
