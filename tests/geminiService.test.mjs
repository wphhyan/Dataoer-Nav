import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    isAIConfigReady,
    resolveOpenAIChatEndpoint,
    resolveOpenAIModelsEndpoint,
    fetchAvailableModelsDetailed,
    testAIConnectionDetailed,
    generateLinkDescription,
    suggestCategory,
} = await loadTsModule('src/services/geminiService.ts');

const createMockStorage = (initial = {}) => {
    const store = new Map(Object.entries(initial));
    return {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    };
};

const withMockGlobals = async ({ fetchImpl, windowObj }, fn) => {
    const originalFetch = globalThis.fetch;
    const hasOwnWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
    const originalWindow = globalThis.window;

    if (fetchImpl !== undefined) {
        globalThis.fetch = fetchImpl;
    }
    if (windowObj !== undefined) {
        globalThis.window = windowObj;
    }

    try {
        return await fn();
    } finally {
        globalThis.fetch = originalFetch;
        if (windowObj !== undefined) {
            if (hasOwnWindow) {
                globalThis.window = originalWindow;
            } else {
                delete globalThis.window;
            }
        }
    }
};

test('resolveOpenAIChatEndpoint and resolveOpenAIModelsEndpoint handle defaults, local hosts, and paths', () => {
    assert.equal(resolveOpenAIChatEndpoint(''), 'https://api.openai.com/v1/chat/completions');
    assert.equal(resolveOpenAIModelsEndpoint(''), 'https://api.openai.com/v1/models');

    assert.equal(resolveOpenAIChatEndpoint('api.deepseek.com'), 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(resolveOpenAIModelsEndpoint('api.deepseek.com'), 'https://api.deepseek.com/v1/models');

    // Local and RFC1918 addresses default to http:// when scheme is omitted
    assert.equal(resolveOpenAIModelsEndpoint('localhost:11434'), 'http://localhost:11434/v1/models');
    assert.equal(resolveOpenAIModelsEndpoint('192.168.3.8:3425/v1'), 'http://192.168.3.8:3425/v1/models');
    assert.equal(resolveOpenAIModelsEndpoint('10.0.0.2:8000'), 'http://10.0.0.2:8000/v1/models');
    assert.equal(resolveOpenAIModelsEndpoint('172.16.1.5:8080'), 'http://172.16.1.5:8080/v1/models');
    assert.equal(resolveOpenAIModelsEndpoint('ollama.local:11434'), 'http://ollama.local:11434/v1/models');

    // Custom base paths preserve version prefix without duplicating /v1
    assert.equal(resolveOpenAIModelsEndpoint('https://proxy.example.com/api/v2/'), 'https://proxy.example.com/api/v2/models');
    assert.equal(resolveOpenAIChatEndpoint('https://proxy.example.com/api/v2/chat/completions'), 'https://proxy.example.com/api/v2/chat/completions');
    assert.equal(resolveOpenAIModelsEndpoint('https://proxy.example.com/api/v2/chat/completions'), 'https://proxy.example.com/api/v2/models');
    assert.equal(resolveOpenAIModelsEndpoint('https://proxy.example.com/custom/models'), 'https://proxy.example.com/custom/models');
});

test('isAIConfigReady allows keyless OpenAI endpoints when baseUrl is set', () => {
    assert.equal(isAIConfigReady({ provider: 'gemini', apiKey: '', baseUrl: '', model: '' }), false);
    assert.equal(isAIConfigReady({ provider: 'gemini', apiKey: 'AIzaTest', baseUrl: '', model: '' }), true);

    assert.equal(isAIConfigReady({ provider: 'openai', apiKey: '', baseUrl: '', model: '' }), false);
    assert.equal(isAIConfigReady({ provider: 'openai', apiKey: '', baseUrl: 'http://localhost:11434/v1', model: '' }), true);
    assert.equal(isAIConfigReady({ provider: 'openai', apiKey: 'sk-test', baseUrl: '', model: '' }), true);
});

test('fetchAvailableModelsDetailed parses OpenAI data/models/array shapes and omits Authorization when key is empty', async () => {
    const calls = [];
    await withMockGlobals({
        fetchImpl: async (url, init) => {
            calls.push({ url, headers: init?.headers || {} });
            return new Response(
                JSON.stringify({
                    data: [
                        { id: 'gpt-4o' },
                        { id: 'models/deepseek-chat' },
                        { id: 'gpt-4o' },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: '',
            baseUrl: 'localhost:11434/v1',
            model: '',
        });
        assert.deepEqual(res.models, ['deepseek-chat', 'gpt-4o']);
        assert.equal(res.endpoint, 'http://localhost:11434/v1/models');
        assert.equal(calls.length, 1);
        assert.equal('Authorization' in calls[0].headers, false);
    });

    await withMockGlobals({
        fetchImpl: async () => new Response(
            JSON.stringify({
                models: [{ name: 'qwen2.5' }, { model: 'llama3.2' }],
            }),
            { status: 200 }
        ),
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-abc',
            baseUrl: 'https://example.com/v1',
            model: '',
        });
        assert.deepEqual(res.models, ['llama3.2', 'qwen2.5']);
    });

    await withMockGlobals({
        fetchImpl: async () => new Response(
            JSON.stringify(['b-model', { id: 'a-model' }]),
            { status: 200 }
        ),
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-abc',
            baseUrl: 'https://example.com/v1',
            model: '',
        });
        assert.deepEqual(res.models, ['a-model', 'b-model']);
    });
});

test('fetchAvailableModelsDetailed filters Gemini models by generateContent and resets leftover OpenAI baseUrl', async () => {
    let requestedUrl = '';
    await withMockGlobals({
        fetchImpl: async (url) => {
            requestedUrl = String(url);
            return new Response(
                JSON.stringify({
                    models: [
                        { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/gemma-3-27b', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
                    ],
                }),
                { status: 200 }
            );
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'gemini',
            apiKey: 'AIzaDemo',
            baseUrl: 'https://api.openai.com/v1',
            model: '',
        });
        assert.equal(requestedUrl, 'https://generativelanguage.googleapis.com/v1beta/models');
        assert.deepEqual(res.models, ['gemini-2.5-flash', 'gemma-3-27b']);
    });
});

test('browser mode handles mixed content, same-origin AI proxy, 404 fallback, auth guidance, and HTTP/timeout errors', async () => {
    // 1) Mixed content error blocks fetch on HTTPS page for plain HTTP LAN endpoint
    let fetchCount = 0;
    await withMockGlobals({
        windowObj: {
            location: { protocol: 'https:' },
            localStorage: createMockStorage(),
        },
        fetchImpl: async () => {
            fetchCount++;
            return new Response('{}', { status: 200 });
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-lan',
            baseUrl: 'http://192.168.3.8:3425/v1',
            model: '',
        });
        assert.equal(fetchCount, 0);
        assert.match(res.error || '', /HTTPS.*HTTP 局域网/);
    });

    // 2) Public HTTPS endpoint routes through /api/v1/ai-proxy with X-Sync-Password
    const proxyCalls = [];
    await withMockGlobals({
        windowObj: {
            location: { protocol: 'https:' },
            localStorage: createMockStorage({ ynav_sync_password: 'sync-secret' }),
        },
        fetchImpl: async (url, init) => {
            proxyCalls.push({
                url: String(url),
                method: init?.method,
                headers: init?.headers,
                body: init?.body ? JSON.parse(init.body) : null,
            });
            return new Response(
                JSON.stringify({
                    proxyError: false,
                    status: 200,
                    body: JSON.stringify({ data: [{ id: 'gpt-4.1-mini' }] }),
                }),
                { status: 200 }
            );
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-cloud',
            baseUrl: 'https://slb.apikey.fan/v1',
            model: '',
        });
        assert.deepEqual(res.models, ['gpt-4.1-mini']);
        assert.equal(proxyCalls.length, 1);
        assert.equal(proxyCalls[0].url, '/api/v1/ai-proxy');
        assert.equal(proxyCalls[0].headers['X-Sync-Password'], 'sync-secret');
        assert.equal(proxyCalls[0].body.url, 'https://slb.apikey.fan/v1/models');
    });

    // 3) Proxy 404 (e.g. local Vite dev without Worker) falls back to direct request
    const fallbackCalls = [];
    await withMockGlobals({
        windowObj: {
            location: { protocol: 'https:' },
            localStorage: createMockStorage(),
        },
        fetchImpl: async (url) => {
            fallbackCalls.push(String(url));
            if (String(url) === '/api/v1/ai-proxy') {
                return new Response('Not Found', { status: 404 });
            }
            return new Response(JSON.stringify({ data: [{ id: 'direct-model' }] }), { status: 200 });
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-cloud',
            baseUrl: 'https://api.example.com/v1',
            model: '',
        });
        assert.deepEqual(fallbackCalls, ['/api/v1/ai-proxy', 'https://api.example.com/v1/models']);
        assert.deepEqual(res.models, ['direct-model']);
    });

    // 4) PROXY_AUTH_REQUIRED + direct CORS failure explains how to enable proxy via sync password
    await withMockGlobals({
        windowObj: {
            location: { protocol: 'https:' },
            localStorage: createMockStorage(),
        },
        fetchImpl: async (url) => {
            if (String(url) === '/api/v1/ai-proxy') {
                return new Response(
                    JSON.stringify({ proxyError: true, code: 'PROXY_AUTH_REQUIRED' }),
                    { status: 401 }
                );
            }
            throw new TypeError('Failed to fetch');
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-cloud',
            baseUrl: 'https://slb.apikey.fan/v1',
            model: '',
        });
        assert.match(res.error || '', /同步密码/);
    });

    // 5) HTTP 401 / 404 / 429 and AbortError Chinese diagnostics
    const expectedErrors = [
        {
            impl: async () => new Response('unauthorized', { status: 401 }),
            pattern: /鉴权失败/,
        },
        {
            impl: async () => new Response('missing', { status: 404 }),
            pattern: /未找到模型列表接口 \(404\)/,
        },
        {
            impl: async () => new Response('rate limit', { status: 429 }),
            pattern: /请求过于频繁或额度不足 \(429\)/,
        },
        {
            impl: async () => {
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                throw err;
            },
            pattern: /请求超时（15 秒）/,
        },
    ];

    for (const item of expectedErrors) {
        await withMockGlobals({ fetchImpl: item.impl }, async () => {
            const res = await fetchAvailableModelsDetailed({
                provider: 'openai',
                apiKey: 'sk-test',
                baseUrl: 'https://api.example.com/v1',
                model: '',
            });
            assert.match(res.error || '', item.pattern);
        });
    }
});

test('legacy Gemini keys are blocked locally before any request reaches the OpenAI default endpoint', async () => {
    let fetchCalls = 0;
    await withMockGlobals({
        fetchImpl: async () => {
            fetchCalls += 1;
            return new Response('{}', { status: 200 });
        },
    }, async () => {
        const config = {
            provider: 'openai',
            apiKey: 'AIzaSyLegacyGeminiKey000001',
            baseUrl: '',
            model: 'gemini-2.5-flash',
        };

        const models = await fetchAvailableModelsDetailed(config);
        assert.equal(models.models.length, 0);
        assert.match(models.error || '', /旧版 Gemini API Key/);

        const connection = await testAIConnectionDetailed(config);
        assert.equal(connection.ok, false);
        assert.match(connection.message, /旧版 Gemini API Key/);

        const explicitOpenAI = await testAIConnectionDetailed({
            ...config,
            baseUrl: 'https://api.openai.com/v1',
        });
        assert.equal(explicitOpenAI.ok, false);
        assert.equal(fetchCalls, 0);
    });

    // 自定义第三方地址使用非 Gemini 密钥仍正常发送
    let calledUrl = '';
    await withMockGlobals({
        fetchImpl: async (url) => {
            calledUrl = String(url);
            return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), { status: 200 });
        },
    }, async () => {
        const res = await fetchAvailableModelsDetailed({
            provider: 'openai',
            apiKey: 'sk-deepseek-valid-key',
            baseUrl: 'https://api.deepseek.com/v1',
            model: 'deepseek-chat',
        });
        assert.deepEqual(res.models, ['deepseek-chat']);
        assert.equal(calledUrl, 'https://api.deepseek.com/v1/models');
    });
});

test('generateLinkDescription and suggestCategory inject optional pageContext while staying backward-compatible', async () => {
    const prompts = [];
    await withMockGlobals({
        fetchImpl: async (_url, init) => {
            const parsed = JSON.parse(init.body);
            prompts.push(parsed.messages[1].content);
            return new Response(
                JSON.stringify({
                    choices: [{ message: { content: prompts.length % 2 === 1 ? '代码托管平台' : 'dev' } }],
                }),
                { status: 200 }
            );
        },
    }, async () => {
        const config = {
            provider: 'openai',
            apiKey: 'sk-test',
            baseUrl: 'https://api.example.com/v1',
            model: 'gpt-4o-mini',
        };
        const categories = [
            { id: 'common', name: '常用推荐' },
            { id: 'dev', name: '开发工具' },
        ];

        const desc = await generateLinkDescription('GitHub', 'https://github.com', config, {
            pageTitle: 'GitHub: Build software together',
            pageDescription: 'GitHub is where people build software.',
        });
        assert.equal(desc, '代码托管平台');

        const cat = await suggestCategory('GitHub', 'https://github.com', categories, config, {
            pageTitle: 'GitHub: Build software together',
            pageDescription: 'GitHub is where people build software.',
        });
        assert.equal(cat, 'dev');

        // Backward compatibility without pageContext
        const plainDesc = await generateLinkDescription('GitHub', 'https://github.com', config);
        assert.equal(plainDesc, '代码托管平台');
    });

    assert.match(prompts[0], /Page Title: GitHub: Build software together/);
    assert.match(prompts[0], /Page Meta Description: GitHub is where people build software\./);
    assert.match(prompts[1], /Page Title: GitHub: Build software together/);
    assert.doesNotMatch(prompts[2], /Page Title:/);
});
