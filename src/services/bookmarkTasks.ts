import type { BookmarkTask } from '../workers/bookmarks.worker';
import type { ParsedBackup } from '../utils/parseBackup';

export function makeWorker() {
  return new Worker(new URL('../workers/bookmarks.worker.ts', import.meta.url), { type: 'module' });
}

// Dedicated one-shot tasks release file contents and URL lists as soon as they finish.
export async function runOnce<T>(task: BookmarkTask, signal?: AbortSignal): Promise<T> {
  const worker = makeWorker();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      cancel = () => reject(new Error('Cancelled'));
      signal?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(cancel, 30000);
      worker.onerror = worker.onmessageerror = () => reject(new Error('Worker unavailable'));
      worker.onmessage = ({data}) => data.failed ? reject(new Error('Invalid input')) : resolve(data.result);
      worker.postMessage({id: 1, task});
    });
  } finally {
    if (cancel) signal?.removeEventListener('abort', cancel);
    clearTimeout(timer);
    worker.terminate();
  }
}

export async function parseJsonBackup(file: File): Promise<ParsedBackup> {
  if (file.size >= 256 * 1024 && typeof Worker !== 'undefined') {
    try { return await runOnce<ParsedBackup>({kind: 'import', file}); }
    catch { /* Retry with the same validator if module workers are unavailable. */ }
  }
  const { parseBackup } = await import('../utils/parseBackup');
  return parseBackup(await file.text());
}
