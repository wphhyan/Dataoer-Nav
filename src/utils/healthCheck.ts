import { LinkItem } from '../types';
import { translate, type Language } from '../i18n';

export type HealthState = 'ok' | 'dead' | 'timeout' | 'auth_required' | 'redirected' | 'blocked';

export interface HealthResult {
    state: HealthState;
    httpStatus?: number;
    latencyMs?: number;
    finalUrl?: string;
    checkedAt: number;
}

export interface HealthResultMap {
    [linkKey: string]: HealthResult;
}

export const HEALTH_RESULTS_KEY = 'ynav_health_results';
export const HEALTH_IGNORED_KEY = 'ynav_health_ignored';
export const HEALTH_RESULTS_TTL_DAYS = 30;
export const HEALTH_CHECK_BATCH_SIZE = 20;

export const HEALTH_STATE_META: Record<HealthState, { label: string; tone: 'ok' | 'warning' | 'danger' | 'muted' }> = {
    ok: { label: '正常', tone: 'ok' },
    dead: { label: '失效', tone: 'danger' },
    timeout: { label: '超时', tone: 'warning' },
    auth_required: { label: '需登录', tone: 'muted' },
    redirected: { label: '已重定向', tone: 'warning' },
    blocked: { label: '无法检查', tone: 'muted' }
};

export const getHealthStateLabel = (state: HealthState, language?: Language): string => (
    translate(`health.state.${state}`, language)
);

export const isProblemHealthState = (state: HealthState): boolean => (
    state === 'dead' || state === 'timeout' || state === 'auth_required' || state === 'redirected'
);

/** 健康结果按链接 id 存储，清理过期记录 */
export function pruneHealthResults(map: unknown, now: number = Date.now()): HealthResultMap {
    if (!map || typeof map !== 'object') return {};
    const cutoff = now - HEALTH_RESULTS_TTL_DAYS * 24 * 60 * 60 * 1000;
    const result: HealthResultMap = {};
    for (const [key, value] of Object.entries(map as Record<string, HealthResult>)) {
        if (!value || typeof value !== 'object') continue;
        if (typeof value.checkedAt !== 'number' || value.checkedAt < cutoff) continue;
        if (!(value.state in HEALTH_STATE_META)) continue;
        result[key] = value;
    }
    return result;
}

/** 校验 Worker /api/v1/health-check 的单项结果，丢弃异常数据 */
export function parseHealthCheckResults(
    raw: unknown,
    checkedAt: number = Date.now()
): Record<string, HealthResult> {
    const results: Record<string, HealthResult> = {};
    if (!Array.isArray(raw)) return results;
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as Record<string, unknown>;
        const id = typeof entry.id === 'string' ? entry.id : '';
        const state = typeof entry.state === 'string' && entry.state in HEALTH_STATE_META
            ? entry.state as HealthState
            : null;
        if (!id || !state) continue;
        results[id] = {
            state,
            ...(typeof entry.httpStatus === 'number' ? { httpStatus: entry.httpStatus } : {}),
            ...(typeof entry.latencyMs === 'number' ? { latencyMs: entry.latencyMs } : {}),
            ...(typeof entry.finalUrl === 'string' ? { finalUrl: entry.finalUrl } : {}),
            checkedAt
        };
    }
    return results;
}

export function selectLinksForHealthCheck(
    links: LinkItem[],
    ignoredIds: Iterable<string>
): LinkItem[] {
    const ignored = new Set(ignoredIds);
    return links.filter(link => Boolean(link?.url) && !ignored.has(link.id));
}
