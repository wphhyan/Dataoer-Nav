import { useEffect, useState } from 'react';
import { translate } from '../i18n';

export const isSupportedBookmarkDropFile = (fileName: string): boolean => {
  const lowerName = fileName.trim().toLowerCase();
  return lowerName.endsWith('.html')
    || lowerName.endsWith('.htm')
    || lowerName.endsWith('.json');
};

interface UsePageFileDropOptions {
  disabled: boolean;
  ensureEditable: (actionName?: string) => boolean;
  onUnsupportedFile: (message: string) => void;
  onFileDropped: (file: File) => void;
}

/**
 * 页面级拖拽导入：把书签 HTML / JSON 拖到窗口任意位置即可导入。
 */
export function usePageFileDrop({
  disabled,
  ensureEditable,
  onUnsupportedFile,
  onFileDropped
}: UsePageFileDropOptions): boolean {
  const [isPageDragActive, setIsPageDragActive] = useState(false);

  useEffect(() => {
    if (disabled) {
      setIsPageDragActive(false);
      return;
    }

    let dragDepth = 0;
    const hasFiles = (event: DragEvent) => (
      Array.from(event.dataTransfer?.types || []).includes('Files')
    );
    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      dragDepth += 1;
      setIsPageDragActive(true);
    };
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
    };
    const handleDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setIsPageDragActive(false);
    };
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      dragDepth = 0;
      setIsPageDragActive(false);
      const droppedFile = event.dataTransfer?.files?.[0];
      if (!droppedFile) return;
      if (!isSupportedBookmarkDropFile(droppedFile.name)) {
        onUnsupportedFile(translate('app.unsupportedDropFile'));
        return;
      }
      if (!ensureEditable(translate('actions.import'))) return;
      onFileDropped(droppedFile);
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [disabled, ensureEditable, onUnsupportedFile, onFileDropped]);

  return isPageDragActive;
}
