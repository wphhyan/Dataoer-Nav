import { AIConfig } from "../types";

const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

const resolveGeminiBaseUrl = (baseUrl?: string): string => {
    const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return DEFAULT_GEMINI_BASE_URL;
    // 防止从 OpenAI 切换回 Gemini 时误把 OpenAI 地址当成 Gemini 反代
    if (/api\.openai\.com/i.test(trimmed) || /\/chat\/completions$/i.test(trimmed)) {
        return DEFAULT_GEMINI_BASE_URL;
    }
    return trimmed.replace(/\/v1beta$/i, '');
};

const callGemini = async (config: AIConfig, prompt: string): Promise<string> => {
    const modelName = (config.model || 'gemini-2.5-flash').trim().replace(/^models\//, '');
    const baseUrl = resolveGeminiBaseUrl(config.baseUrl);
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;

    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.apiKey
        },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }]
        })
    });

    if (!response.ok) {
        const err = await response.text();
        throw new Error(`Gemini API Error (${response.status}): ${err}`);
    }

    const data = await response.json();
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
    const trimmed = (rawBaseUrl || '').trim().replace(/\/+$/, '') || 'https://api.openai.com/v1';
    if (/\/chat\/completions$/i.test(trimmed)) {
        return trimmed;
    }
    try {
        const parsed = new URL(trimmed);
        const path = parsed.pathname.replace(/\/+$/, '');
        if (!path || path === '/') {
            return `${parsed.origin}/v1/chat/completions`;
        }
        return `${trimmed}/chat/completions`;
    } catch {
        return `${trimmed}/chat/completions`;
    }
};

/**
 * 解析 OpenAI 兼容接口的 Models 完整请求地址
 */
export const resolveOpenAIModelsEndpoint = (rawBaseUrl?: string): string => {
    let trimmed = (rawBaseUrl || '').trim().replace(/\/+$/, '') || 'https://api.openai.com/v1';
    trimmed = trimmed.replace(/\/chat\/completions$/i, '');
    if (/\/models$/i.test(trimmed)) {
        return trimmed;
    }
    try {
        const parsed = new URL(trimmed);
        const path = parsed.pathname.replace(/\/+$/, '');
        if (!path || path === '/') {
            return `${parsed.origin}/v1/models`;
        }
        return `${trimmed}/models`;
    } catch {
        return `${trimmed}/models`;
    }
};

/**
 * Helper to call OpenAI Compatible API
 */
const callOpenAICompatible = async (config: AIConfig, systemPrompt: string, userPrompt: string): Promise<string> => {
    try {
        const endpoint = resolveOpenAIChatEndpoint(config.baseUrl);

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${config.apiKey}`
            },
            body: JSON.stringify({
                model: config.model,
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                temperature: 0.7
            })
        });

        if (!response.ok) {
            const err = await response.text();
            console.error("OpenAI API Error:", err);
            return "";
        }

        const data = await response.json();
        return data.choices?.[0]?.message?.content?.trim() || "";
    } catch (e) {
        console.error("OpenAI Call Failed", e);
        return "";
    }
};

/**
 * Uses configured AI to generate a description (returns null on failure instead of placeholder text)
 */
export const generateLinkDescription = async (title: string, url: string, config: AIConfig): Promise<string | null> => {
    if (!config.apiKey) {
        return null;
    }

    const prompt = `
      Title: ${title}
      URL: ${url}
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
 * Suggests a category
 */
export const suggestCategory = async (title: string, url: string, categories: { id: string, name: string }[], config: AIConfig): Promise<string | null> => {
    if (!config.apiKey) return null;
    if (categories.length === 0) return null;

    const fallbackId = categories.find(c => c.id === 'common')?.id || categories[0].id;

    const catList = categories.map(c => `${c.id}: ${c.name}`).join('\n');
    const prompt = `
        Website: "${title}" (${url})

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
            // OpenAI Compatible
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
}

/**
 * Tests the connection to the AI provider
 */
export const testAIConnection = async (config: AIConfig): Promise<boolean> => {
    if (!config.apiKey) return false;

    try {
        if (config.provider === 'gemini') {
            await callGemini(config, "Hello");
            return true;
        } else {
            // OpenAI Test
            const result = await callOpenAICompatible(
                config,
                "You are a connection tester.",
                "Ping"
            );
            return result.length > 0;
        }
    } catch (e) {
        console.error("Connection Test Failed", e);
        return false;
    }
};

/**
 * Fetches available models from the provider
 */
export const fetchAvailableModels = async (config: AIConfig): Promise<string[]> => {
    if (!config.apiKey) return [];

    try {
        if (config.provider === 'gemini') {
            const baseUrl = resolveGeminiBaseUrl(config.baseUrl);
            const response = await fetch(`${baseUrl}/v1beta/models`, {
                headers: { 'x-goog-api-key': config.apiKey }
            });
            if (!response.ok) return [];
            const data = await response.json();
            // Data format: { models: [{ name: 'models/gemini-pro', ... }] }
            if (data.models && Array.isArray(data.models)) {
                return data.models
                    .map((m: any) => m.name.replace('models/', '')) // Strip prefix
                    .filter((n: string) => n.includes('gemini')); // Simple filter
            }
            return [];
        } else {
            const modelsUrl = resolveOpenAIModelsEndpoint(config.baseUrl);

            const response = await fetch(modelsUrl, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${config.apiKey}`
                }
            });

            if (!response.ok) {
                return [];
            }

            const data = await response.json();
            // OpenAI format: { data: [ { id: 'gpt-3.5-turbo', ... } ] }
            if (data.data && Array.isArray(data.data)) {
                return data.data.map((m: any) => m.id).sort();
            }
            return [];
        }
    } catch (e) {
        console.error("Fetch Models Failed", e);
        return [];
    }
};
