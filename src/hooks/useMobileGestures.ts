import { useEffect } from 'react';
import { swipeTarget } from '../utils/mobile';

export function useMobileGestures(enabled: boolean, workspaces: { id: string }[], current: string, select: (id: string) => void) {
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; time: number } | undefined;
    let timer: number | undefined;
    let held: Element | null = null;
    let suppressUntil = 0;
    const cancel = () => {
      window.clearTimeout(timer);
      start = undefined;
    };
    const begin = (event: TouchEvent) => {
      cancel();
      held = null;
      const target = event.target;
      if (event.touches.length !== 1 || !(target instanceof Element) || !target.closest('#ynav-main-scroll') ||
          target.closest('button,input,textarea,select,[contenteditable], [role="dialog"]')) return;
      const { clientX: x, clientY: y } = event.touches[0];
      const card = target.closest('.nav-card');
      if (!card && target.closest('a,.overflow-x-auto')) return;
      start = { x, y, time: performance.now() };
      if (card) timer = window.setTimeout(() => {
        if (!card.isConnected) return;
        held = card;
        start = undefined;
        card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      }, 500);
    };
    const move = (event: TouchEvent) => {
      if (!start) return;
      if (event.touches.length !== 1) return cancel();
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (Math.hypot(dx, dy) > 10) window.clearTimeout(timer);
      if (Math.abs(dy) > 36) cancel();
    };
    const end = (event: TouchEvent) => {
      window.clearTimeout(timer);
      if (held) {
        suppressUntil = performance.now() + 700;
        if (event.cancelable) event.preventDefault();
      }
      if (!start || !event.changedTouches.length) return;
      const { clientX: x, clientY: y } = event.changedTouches[0];
      const next = swipeTarget(['all', ...workspaces.map(w => w.id)], current, x - start.x, y - start.y, performance.now() - start.time);
      const fromEdge = start.x < 24 || start.x > window.innerWidth - 24;
      cancel();
      if (next && !fromEdge && window.innerWidth < 768) {
        if (event.cancelable) event.preventDefault();
        select(next);
      }
    };
    const preventTap = (e: MouseEvent) => {
      if (held && e.target instanceof Node && held.contains(e.target) && performance.now() < suppressUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const nativeMenu = (e: MouseEvent) => {
      if (!e.isTrusted || !start || !(e.target instanceof Element)) return;
      held = e.target.closest('.nav-card');
      cancel();
    };
    document.addEventListener('touchstart', begin, { passive: true });
    document.addEventListener('touchmove', move, { passive: true });
    document.addEventListener('touchcancel', cancel);
    document.addEventListener('touchend', end, { passive: false });
    document.addEventListener('click', preventTap, true);
    document.addEventListener('contextmenu', nativeMenu, true);
    return () => {
      cancel();
      document.removeEventListener('touchstart', begin);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchcancel', cancel);
      document.removeEventListener('touchend', end);
      document.removeEventListener('click', preventTap, true);
      document.removeEventListener('contextmenu', nativeMenu, true);
    };
  }, [enabled, workspaces, current, select]);
}
