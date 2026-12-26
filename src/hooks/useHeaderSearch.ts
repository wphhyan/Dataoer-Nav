import React, { useState } from 'react';
import type { ExternalSearchSource } from '../types';

export function useHeaderSearch(onOpenCommandPalette: () => void) {
  // Search source popup hover state (kept local so hover never re-renders App)
  const [showSearchSourcePopup, setShowSearchSourcePopup] = useState(false);
  const [hoveredSearchSource, setHoveredSearchSource] = useState<ExternalSearchSource | null>(null);
  const [isIconHovered, setIsIconHovered] = useState(false);
  const [isPopupHovered, setIsPopupHovered] = useState(false);
  const hideTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const isComposingRef = React.useRef(false);

  React.useEffect(() => {
    if (isIconHovered || isPopupHovered) {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }
      setShowSearchSourcePopup(true);
      return;
    }

    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
    }
    hideTimeoutRef.current = setTimeout(() => {
      setShowSearchSourcePopup(false);
      setHoveredSearchSource(null);
    }, 100);

    return () => {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, [isIconHovered, isPopupHovered]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        e.preventDefault();
        onOpenCommandPalette();
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
          return;
        }
        if (document.querySelector('.fixed.inset-0.z-50')) {
          return;
        }
        const inputEl = searchInputRef.current;
        if (inputEl && inputEl.offsetParent !== null) {
          e.preventDefault();
          inputEl.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onOpenCommandPalette]);
  return { showSearchSourcePopup, setShowSearchSourcePopup, hoveredSearchSource, setHoveredSearchSource,
    setIsIconHovered, setIsPopupHovered, searchInputRef, isComposingRef };
}
