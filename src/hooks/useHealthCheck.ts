import { useState, useCallback, useRef } from 'react';
import { LinkItem } from '../types';
import { HEALTH_CHECK_API_ENDPOINT } from '../utils/constants';
import { buildAuthHeaders } from '../utils/authHeaders';
import {
    HEALTH_CHECK_BATCH_SIZE,
    HEALTH_IGNORED_KEY,
    HEALTH_RESULTS_KEY,
    HealthResultMap,
    parseHealthCheckResults,
    pruneHealthResults,
    selectLinksForHealthCheck
} from '../utils/healthCheck';
import { safeGetJsonStorage, safeSetJsonStorage } from '../utils/storage';
import { translate } from '../i18n';

export function useHealthCheck() {
    const [results, setResults] = useState<HealthResultMap>(() => (
        pruneHealthResults(safeGetJsonStorage<unknown>(HEALTH_RESULTS_KEY, {}))
    ));
    const [ignoredIds, setIgnoredIds] = useState<string[]>(() => {
        const stored = safeGetJsonStorage<unknown>(HEALTH_IGNORED_KEY, []);
        return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
    });
    const [isChecking, setIsChecking] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [lastError, setLastError] = useState<string | null>(null);
    const runningRef = useRef(false);

    const runCheck = useCallback(async (links: LinkItem[]): Promise<number> => {
        if (runningRef.current) return 0;
        const targets = selectLinksForHealthCheck(links, ignoredIds);
        if (targets.length === 0) {
            setLastError(translate('health.noTargets'));
            return 0;
        }

        runningRef.current = true;
        setIsChecking(true);
        setLastError(null);
        setProgress({ done: 0, total: targets.length });

        const checkedAt = Date.now();
        const collected: HealthResultMap = {};
        const headers = buildAuthHeaders({ includeJson: true });

        try {
            for (let offset = 0; offset < targets.length; offset += HEALTH_CHECK_BATCH_SIZE) {
                const batch = targets.slice(offset, offset + HEALTH_CHECK_BATCH_SIZE);
                const response = await fetch(HEALTH_CHECK_API_ENDPOINT, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        items: batch.map(link => ({ id: link.id, url: link.url }))
                    })
                });

                let payload: { ok?: boolean; results?: unknown; error?: string } | null = null;
                try {
                    payload = await response.json();
                } catch {
                    payload = null;
                }

                if (!response.ok || payload?.ok !== true) {
                    const message = response.status === 401
                        ? translate('health.unauthorized')
                        : (payload?.error || translate('health.requestFailed', undefined, { status: response.status }));
                    setLastError(message);
                    break;
                }

                Object.assign(collected, parseHealthCheckResults(payload.results, checkedAt));
                setProgress({
                    done: Math.min(offset + batch.length, targets.length),
                    total: targets.length
                });
            }
        } catch {
            setLastError(translate('health.networkError'));
        } finally {
            runningRef.current = false;
            setIsChecking(false);
        }

        const collectedCount = Object.keys(collected).length;
        if (collectedCount > 0) {
            setResults(prev => {
                const next = { ...prev, ...collected };
                safeSetJsonStorage(HEALTH_RESULTS_KEY, next);
                return next;
            });
        }
        setProgress(null);
        return collectedCount;
    }, [ignoredIds]);

    const toggleIgnore = useCallback((linkId: string) => {
        const wasIgnored = ignoredIds.includes(linkId);
        setIgnoredIds(prev => {
            const next = prev.includes(linkId)
                ? prev.filter(id => id !== linkId)
                : [...prev, linkId];
            safeSetJsonStorage(HEALTH_IGNORED_KEY, next);
            return next;
        });
        if (!wasIgnored) {
            setResults(prev => {
                if (!(linkId in prev)) return prev;
                const next = { ...prev };
                delete next[linkId];
                safeSetJsonStorage(HEALTH_RESULTS_KEY, next);
                return next;
            });
        }
    }, [ignoredIds]);

    const clearResults = useCallback(() => {
        setResults({});
        setLastError(null);
        safeSetJsonStorage(HEALTH_RESULTS_KEY, {});
    }, []);

    return {
        results,
        ignoredIds,
        isIgnored: (linkId: string) => ignoredIds.includes(linkId),
        isChecking,
        progress,
        lastError,
        runCheck,
        toggleIgnore,
        clearResults
    };
}
