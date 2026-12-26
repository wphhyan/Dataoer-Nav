import React from 'react';
import { visitCount } from '../utils/smartNavigation';
import { VISIT_COUNTS_KEY, LAST_VISITS_KEY, RECENT_LINKS_KEY } from '../utils/constants';
import { safeGetJsonStorage, safeRemoveStorage, safeSetJsonStorage } from '../utils/storage';

// Keep visits independent of whether the dashboard panel is displayed.
export function useRecentVisits(trackableIds: Set<string> | null, disabled: boolean) {
  const [recent, setRecent] = React.useState<string[]>(() => {
    const stored = safeGetJsonStorage<unknown>(RECENT_LINKS_KEY, []);
    const ids = Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === 'string')
      : [];
    return [...new Set(ids)].slice(0, 20);
  });
  const recentRef = React.useRef(recent);
  const saveRecent = React.useCallback((next: string[]) => {
    recentRef.current = next;
    safeSetJsonStorage(RECENT_LINKS_KEY, next);
    setRecent(next);
  }, []);
  const updateRecent = React.useCallback((id: string) => {
    saveRecent([id, ...recentRef.current.filter(key => key !== id)].slice(0, 20));
  }, [saveRecent]);

  // A rendered bookmark can be clicked before passive effects have run.
  React.useLayoutEffect(() => {
    const record = (event: MouseEvent) => {
      if (disabled || event.button > 1 || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[data-visit-id]');
      if (!anchor || anchor.dataset.privateVisit === 'true') return;
      const id = anchor.dataset.visitId;
      if (!id) return;
      if (!trackableIds?.has(id)) return;
      const visits = safeGetJsonStorage<Record<string, number>>(LAST_VISITS_KEY, {});
      safeSetJsonStorage(LAST_VISITS_KEY, { ...visits, [id]: Date.now() });
      const counts = safeGetJsonStorage<Record<string, number>>(VISIT_COUNTS_KEY, {});
      safeSetJsonStorage(VISIT_COUNTS_KEY, { ...counts, [id]: visitCount(counts, id) + 1 });
      updateRecent(id);
    };
    document.addEventListener('click', record);
    document.addEventListener('auxclick', record);
    return () => {
      document.removeEventListener('click', record);
      document.removeEventListener('auxclick', record);
    };
  }, [disabled, trackableIds, updateRecent]);

  React.useEffect(() => {
    if (disabled || !trackableIds) return;
    const visits = safeGetJsonStorage<Record<string, number>>(LAST_VISITS_KEY, {});
    const retained = Object.entries(visits ?? {}).filter(([id]) => trackableIds.has(id));
    if (retained.length !== Object.keys(visits ?? {}).length) safeSetJsonStorage(LAST_VISITS_KEY, Object.fromEntries(retained));
    const counts = safeGetJsonStorage<Record<string, number>>(VISIT_COUNTS_KEY, {});
    const valid = Object.entries(counts ?? {}).filter(([id]) => trackableIds.has(id) && visitCount(counts, id));
    if (valid.length !== Object.keys(counts ?? {}).length) safeSetJsonStorage(VISIT_COUNTS_KEY, Object.fromEntries(valid));
    const current = recentRef.current;
    const cleaned = current.filter(id => trackableIds.has(id));
    if (cleaned.length !== current.length) saveRecent(cleaned);
  }, [disabled, trackableIds, saveRecent]);

  const clearVisits = () => {
    safeRemoveStorage(VISIT_COUNTS_KEY);
    safeRemoveStorage(LAST_VISITS_KEY);
    saveRecent([]);
  };
  return { recent, clearVisits };
}
