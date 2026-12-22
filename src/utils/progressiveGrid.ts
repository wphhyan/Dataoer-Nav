/**
 * 渐进卡片网格的分批大小。
 *
 * 旧版固定“6 行一批”，在高密度网格下一批会膨胀到 72 张卡片；
 * 这里改为按目标卡片数换算行数，使不同列数下每批保持在 24 张左右。
 */
export const PROGRESSIVE_TARGET_CARDS = 24;
export const PROGRESSIVE_MAX_ROWS = 6;

export function getProgressiveBlockSize(columns: number): number {
    const safeColumns = Number.isFinite(columns) ? Math.max(1, Math.floor(columns)) : 1;
    const rows = Math.max(1, Math.min(PROGRESSIVE_MAX_ROWS, Math.floor(PROGRESSIVE_TARGET_CARDS / safeColumns) || 1));
    return safeColumns * rows;
}
