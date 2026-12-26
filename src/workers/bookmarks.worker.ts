import type { LinkItem } from '../types';
import { parseBackup } from '../utils/parseBackup';
import { getDuplicateLinkGroups } from '../utils/linkMerge';
import { searchLinks, ensurePinyinLoaded, type ParsedSearchQuery } from '../utils/search';

export type BookmarkTask =
  | { kind: 'import'; file: File }
  | { kind: 'duplicates'; links: Pick<LinkItem, 'id' | 'url'>[] }
  | { kind: 'search'; links?: LinkItem[]; query: ParsedSearchQuery; pinyin: boolean; includeTags: boolean };

let scope: LinkItem[] = [];
self.onmessage = async ({ data }: MessageEvent<{ id: number; task: BookmarkTask }>) => {
  const { id, task } = data;
  try {
    if (task.kind === 'import') {
      self.postMessage({ id, result: parseBackup(await task.file.text()) });
    } else if (task.kind === 'duplicates') {
      self.postMessage({ id, result: getDuplicateLinkGroups(task.links).map(group => group.map(l => l.id)) });
    } else {
      if (task.links) scope = task.links;
      if (task.pinyin) await ensurePinyinLoaded();
      self.postMessage({ id, result: searchLinks(scope, task.query, task).map(l => l.id) });
    }
  } catch {
    self.postMessage({ id, failed: true });
  }
};
