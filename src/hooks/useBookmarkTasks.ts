import { useEffect, useMemo, useRef, useState } from 'react';
import type { LinkItem } from '../types';
import { makeWorker, runOnce } from '../services/bookmarkTasks';
import { searchLinks, type ParsedSearchQuery } from '../utils/search';
import { getDuplicateLinkGroups } from '../utils/linkMerge';

const threshold = 1000;
const empty: LinkItem[] = [];
const noGroups: LinkItem[][] = [];

export function useDuplicateGroups(links: LinkItem[]) {
  const [reply, setReply] = useState<{ source: LinkItem[]; groups: LinkItem[][] }>();
  const large = links.length >= threshold && typeof Worker !== 'undefined';
  useEffect(() => {
    if (!large) { setReply(undefined); return; }
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const ids = await runOnce<string[][]>({kind: 'duplicates', links: links.map(({id,url}) => ({id,url}))}, controller.signal);
        if (!active) return;
        const byId = new Map(links.map(l => [l.id, l]));
        setReply({source: links, groups: ids.map(group => group.map(id => byId.get(id)!))});
      } catch {
        if (active) setReply({source: links, groups: getDuplicateLinkGroups(links)});
      }
    }, 80);
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [large, links]);
  return useMemo(() => !large ? getDuplicateLinkGroups(links)
    : reply?.source === links ? reply.groups : noGroups, [links, large, reply]);
}

export function useBookmarkSearch(links: LinkItem[], query: ParsedSearchQuery, pinyin: boolean, includeTags: boolean, active: boolean) {
  const threaded = active && links.length >= threshold && typeof Worker !== 'undefined';
  const request = useMemo(() => ({links, query, pinyin, includeTags}), [links, query, pinyin, includeTags]);
  const [reply, setReply] = useState<{ request: typeof request; rows: LinkItem[] }>();
  const session = useRef<{ worker: Worker; index: Map<string, LinkItem>; sent: boolean }>();
  const sequence = useRef(0);
  useEffect(() => {
    if (!threaded) {
      setReply(undefined);
      return;
    }
    try {
      const worker = makeWorker();
      session.current = { worker, index: new Map(links.map(l => [l.id, l])), sent: false };
      return () => { worker.terminate(); session.current = undefined; };
    } catch { /* A synchronous search still works without workers. */ }
  }, [links, threaded]);
  useEffect(() => {
    if (!threaded) return;
    const current = session.current;
    const id = ++sequence.current;
    let active = true;
    const fallback = () => {
      if (active) setReply({request, rows: searchLinks(links, query, {pinyin, includeTags})});
    };
    if (!current) { fallback(); return; }
    const { worker, index } = current;
    const timer = window.setTimeout(fallback, 8000);
    const recover = () => { window.clearTimeout(timer); fallback(); };
    worker.onerror = worker.onmessageerror = recover;
    worker.onmessage = ({data}) => {
      if (!active || data.id !== id) return;
      window.clearTimeout(timer);
      if (data.failed) return fallback();
      setReply({request, rows: data.result.map((key: string) => index.get(key))});
    };
    try {
      // Cache the scoped index across keystrokes. Never copy custom icon data.
      const source = current.sent ? undefined : links.map(({id, title, description, note, url, routes, tags, categoryId, createdAt}) =>
        ({id, title, description, note, url, routes, tags, categoryId, createdAt}));
      worker.postMessage({ id, task: {kind: 'search', links: source, query, pinyin, includeTags} });
      current.sent = true;
    } catch { recover(); }
    return () => { active = false; window.clearTimeout(timer); };
  }, [request, threaded, links, query, pinyin, includeTags]);
  const local = useMemo(() => active && !threaded ? searchLinks(links, query, {pinyin, includeTags}) : empty,
    [links, query, pinyin, includeTags, active, threaded]);
  if (!threaded) return {rows: local, pending: false};
  return reply?.request === request ? { rows: reply.rows, pending: false } : { rows: empty, pending: true };
}
