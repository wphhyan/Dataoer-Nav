export interface StreamAnchorStore {
  getSnapshot: () => string;
  setAnchor: (next: string) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * 轻量外置锚点状态仓库（配合 useSyncExternalStore），
 * 仅让侧边栏订阅滚动定位变化，避免每次跨区滚动重渲染整棵 App 树。
 */
export function createStreamAnchorStore(initialAnchor = 'all'): StreamAnchorStore {
  let current = initialAnchor;
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => current,
    setAnchor: (next: string) => {
      if (next === current) return;
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
