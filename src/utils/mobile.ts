export function mobileColumns(value: unknown): 0 | 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3 ? value : 0;
}

export function swipeTarget(ids: string[], current: string, dx: number, dy: number, elapsed: number) {
  const index = ids.indexOf(current);
  if (index < 0 || elapsed > 500 || Math.abs(dx) < 76 || Math.abs(dy) > 36 || Math.abs(dx) < Math.abs(dy) * 3) return;
  return ids[index + (dx < 0 ? 1 : -1)];
}
