import React from 'react';

export function useBatchMoveMenu(categoryCount: number, isBatchEditMode: boolean, onBatchMove: (id: string) => void) {
  const moveMenuButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const moveMenuCloseTimeoutRef = React.useRef<number | null>(null);
  const [moveMenuOpen, setMoveMenuOpen] = React.useState(false);
  const [moveMenuPosition, setMoveMenuPosition] = React.useState<{ top?: number; bottom?: number; left: number }>({ top: 0, left: 0 });
  const updateMoveMenuPosition = React.useCallback(() => {
    if (typeof window === 'undefined') return;
    const trigger = moveMenuButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = 176;
    const padding = 8;
    const left = Math.max(
      padding,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - padding)
    );
    const estimatedHeight = Math.min(256, Math.max(88, categoryCount * 40 + 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight + 16) {
      setMoveMenuPosition({
        bottom: Math.max(padding, window.innerHeight - rect.top + 8),
        left
      });
    } else {
      setMoveMenuPosition({
        top: rect.bottom + 8,
        left
      });
    }
  }, [categoryCount]);

  const openMoveMenu = React.useCallback(() => {
    if (moveMenuCloseTimeoutRef.current) {
      window.clearTimeout(moveMenuCloseTimeoutRef.current);
      moveMenuCloseTimeoutRef.current = null;
    }
    updateMoveMenuPosition();
    setMoveMenuOpen(true);
  }, [updateMoveMenuPosition]);

  const scheduleCloseMoveMenu = React.useCallback(() => {
    if (moveMenuCloseTimeoutRef.current) {
      window.clearTimeout(moveMenuCloseTimeoutRef.current);
    }
    moveMenuCloseTimeoutRef.current = window.setTimeout(() => {
      setMoveMenuOpen(false);
    }, 120);
  }, []);

  const cancelCloseMoveMenu = React.useCallback(() => {
    if (moveMenuCloseTimeoutRef.current) {
      window.clearTimeout(moveMenuCloseTimeoutRef.current);
      moveMenuCloseTimeoutRef.current = null;
    }
  }, []);

  const handleBatchMoveSelect = React.useCallback((targetCategoryId: string) => {
    onBatchMove(targetCategoryId);
    setMoveMenuOpen(false);
  }, [onBatchMove]);

  React.useEffect(() => {
    if (!moveMenuOpen) return;
    const handleReposition = () => updateMoveMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [moveMenuOpen, updateMoveMenuPosition]);

  React.useEffect(() => {
    if (!isBatchEditMode) {
      setMoveMenuOpen(false);
    }
  }, [isBatchEditMode]);

  React.useEffect(() => cancelCloseMoveMenu, [cancelCloseMoveMenu]);
  return { moveMenuButtonRef, moveMenuOpen, moveMenuPosition, openMoveMenu,
    scheduleCloseMoveMenu, cancelCloseMoveMenu, handleBatchMoveSelect };
}
