import { useEffect } from 'react';
import { Category } from '../types';

interface UseGlobalShortcutsOptions {
  commandPaletteOpen: boolean;
  categories: Category[];
  searchQuery: string;
  selectedTags: string[];
  onOpenCommandPaletteHelp: () => void;
  onAddLink: () => void;
  onJumpCategory: (category: Category) => void;
  onClearSearch: () => void;
  onClearTags: () => void;
}

export function useGlobalShortcuts({
  commandPaletteOpen,
  categories,
  searchQuery,
  selectedTags,
  onOpenCommandPaletteHelp,
  onAddLink,
  onJumpCategory,
  onClearSearch,
  onClearTags
}: UseGlobalShortcutsOptions) {
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (commandPaletteOpen) return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      if (event.key === '?' || event.key === '？') {
        event.preventDefault();
        onOpenCommandPaletteHelp();
        return;
      }
      if (event.key === 'n' || event.key === 'N') {
        event.preventDefault();
        onAddLink();
        return;
      }
      if (/^[1-9]$/.test(event.key)) {
        const targetCategory = categories[Number(event.key) - 1];
        if (!targetCategory) return;
        event.preventDefault();
        onJumpCategory(targetCategory);
        return;
      }
      if (event.key === 'Escape') {
        if (searchQuery) {
          event.preventDefault();
          onClearSearch();
        } else if (selectedTags.length > 0) {
          event.preventDefault();
          onClearTags();
        }
      }
    };
    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    commandPaletteOpen,
    categories,
    searchQuery,
    selectedTags.length,
    onOpenCommandPaletteHelp,
    onAddLink,
    onJumpCategory,
    onClearSearch,
    onClearTags
  ]);
}
