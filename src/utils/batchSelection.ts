export interface ComputeNextSelectionParams {
  orderedIds: string[];
  currentSelection: ReadonlySet<string>;
  clickedId: string;
  anchorId: string | null;
  shiftKey: boolean;
}

/**
 * 计算批量编辑模式下的下一次选中集合与锚点（支持 Shift+点击连续区间全选/反选）。
 */
export function computeNextSelection({
  orderedIds,
  currentSelection,
  clickedId,
  anchorId,
  shiftKey,
}: ComputeNextSelectionParams): { nextSelection: Set<string>; nextAnchorId: string | null } {
  const nextSelection = new Set(currentSelection);

  if (shiftKey && anchorId) {
    const anchorIdx = orderedIds.indexOf(anchorId);
    const clickedIdx = orderedIds.indexOf(clickedId);
    if (anchorIdx !== -1 && clickedIdx !== -1) {
      const start = Math.min(anchorIdx, clickedIdx);
      const end = Math.max(anchorIdx, clickedIdx);
      const shouldSelect = currentSelection.has(anchorId);

      for (let i = start; i <= end; i += 1) {
        const id = orderedIds[i];
        if (shouldSelect) {
          nextSelection.add(id);
        } else {
          nextSelection.delete(id);
        }
      }

      return { nextSelection, nextAnchorId: anchorId };
    }
  }

  if (nextSelection.has(clickedId)) {
    nextSelection.delete(clickedId);
  } else {
    nextSelection.add(clickedId);
  }

  return { nextSelection, nextAnchorId: clickedId };
}
