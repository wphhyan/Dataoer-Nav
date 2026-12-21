import { useEffect, useRef } from 'react';

const openDialogs: HTMLElement[] = [];

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'textarea:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
].join(',');

/**
 * 弹窗焦点陷阱：打开时把焦点移入弹窗、Tab 在弹窗内循环、Esc 触发回调，关闭后还原焦点。
 */
export function useFocusTrap<T extends HTMLElement>(active: boolean, onEscape?: () => void) {
    const containerRef = useRef<T | null>(null);
    const onEscapeRef = useRef(onEscape);
    onEscapeRef.current = onEscape;

    useEffect(() => {
        if (!active) return;
        const container = containerRef.current;
        if (!container) return;

        openDialogs.push(container);
        const previouslyFocused = document.activeElement as HTMLElement | null;
        const getFocusable = (): HTMLElement[] => {
            const result: HTMLElement[] = [];
            const nodes = container.querySelectorAll(FOCUSABLE_SELECTOR);
            nodes.forEach(node => {
                const element = node as HTMLElement;
                if (element.offsetParent !== null || element === document.activeElement) {
                    result.push(element);
                }
            });
            return result;
        };

        const focusTimer = setTimeout(() => {
            if (openDialogs.at(-1) !== container) return;
            const preferred = container.querySelector<HTMLElement>('[data-autofocus]');
            const focusables = getFocusable();
            (preferred || focusables[0] || container).focus({ preventScroll: true });
        }, 0);

        const handleKeyDown = (event: KeyboardEvent) => {
            if (openDialogs.at(-1) !== container || event.isComposing || event.defaultPrevented) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (event.repeat) return;
                onEscapeRef.current?.();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusables = getFocusable();
            if (focusables.length === 0) {
                event.preventDefault();
                container.focus({ preventScroll: true });
                return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const activeElement = document.activeElement as HTMLElement | null;
            if (event.shiftKey) {
                if (activeElement === first || !container.contains(activeElement)) {
                    event.preventDefault();
                    last.focus();
                }
            } else if (activeElement === last || !container.contains(activeElement)) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', handleKeyDown, true);
        return () => {
            clearTimeout(focusTimer);
            document.removeEventListener('keydown', handleKeyDown, true);
            const wasTop = openDialogs.at(-1) === container;
            const index = openDialogs.lastIndexOf(container);
            if (index >= 0) openDialogs.splice(index, 1);
            if (wasTop && previouslyFocused && document.contains(previouslyFocused)) {
                previouslyFocused.focus({ preventScroll: true });
            }
        };
    }, [active]);

    return containerRef;
}
