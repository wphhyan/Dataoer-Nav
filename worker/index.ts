/**
 * Dataoer Nav Cloudflare Worker 路由入口
 *
 * 各业务域处理逻辑拆分在同目录模块中：
 * - types.ts   : 共享类型与 KV/限流常量
 * - http.ts    : JSON 响应、请求体上限解析、SSRF 目标 URL 校验与有界流读取
 * - auth.ts    : 同步密码、访问密码、API Token 鉴权与公开视图脱敏
 * - sync.ts    : 云端同步与备份/恢复（/api/v1/sync）
 * - proxies.ts : AI 代理、网页元数据抓取、第三方图标库代理
 * - health.ts  : 链接批量健康巡检（/api/v1/health-check）
 * - shares.ts  : 开放 Feed、API Token 管理与只读分享
 * - static.ts  : Favicon 同源代理与 Static Assets SPA 静态资源回退
 */

import { handleHealthCheck } from './health';
import { handleAiProxy, handleIconLibraryFetch, handleSiteMeta } from './proxies';
import { handleApiFeed, handleApiShares, handleApiTokens, handlePublicShare } from './shares';
import { handleFavicon, serveStatic } from './static';
import { handleApiSync } from './sync';
import { Env, FAVICON_PATH_PREFIX } from './types';

export default {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
        const url = new URL(request.url);

        // API 路由（精确匹配，避免 /api/sync-foo 等未知路径误命中）
        const normalizedPath = url.pathname.replace(/\/+$/, '');
        if (normalizedPath === '/api/sync' || normalizedPath === '/api/v1/sync') {
            return handleApiSync(request, env);
        }

        if (normalizedPath === '/api/ai-proxy' || normalizedPath === '/api/v1/ai-proxy') {
            return handleAiProxy(request, env);
        }

        if (normalizedPath === '/api/meta' || normalizedPath === '/api/v1/meta') {
            return handleSiteMeta(request, env);
        }

        if (normalizedPath === '/api/icon-library' || normalizedPath === '/api/v1/icon-library') {
            return handleIconLibraryFetch(request, env);
        }

        if (normalizedPath === '/api/health-check' || normalizedPath === '/api/v1/health-check') {
            return handleHealthCheck(request, env);
        }

        if (normalizedPath === '/api/feed' || normalizedPath === '/api/v1/feed') {
            return handleApiFeed(request, env);
        }

        if (normalizedPath === '/api/tokens' || normalizedPath === '/api/v1/tokens') {
            return handleApiTokens(request, env);
        }

        if (normalizedPath === '/api/shares' || normalizedPath === '/api/v1/shares') {
            return handleApiShares(request, env);
        }

        if (normalizedPath === '/api/share' || normalizedPath === '/api/v1/share' || normalizedPath.startsWith('/api/v1/share/')) {
            return handlePublicShare(request, env, url);
        }

        // favicon 同源代理（边缘缓存 30 天）
        if (url.pathname.startsWith(FAVICON_PATH_PREFIX)) {
            return handleFavicon(request, ctx);
        }

        // 静态资源（命中直接返回；未命中按需回退 index.html 或 404）
        return serveStatic(request, env);
    }
};
