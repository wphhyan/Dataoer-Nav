import type { LinkItem } from '../types';
import { PRIVATE_CATEGORY_ID } from './constants';

// Store only the original collection. Consuming IDs leaves exactly the removed links.
export function countChanges(before: LinkItem[], after: LinkItem[]) {
  let added = 0;
  let edited = 0;
  if (before === after) return {added, removed: 0, edited};
  const remaining = new Map<string, LinkItem>();
  for (const link of before) {
    if (link.categoryId !== PRIVATE_CATEGORY_ID) remaining.set(link.id, link);
  }
  for (const link of after) {
    if (link.categoryId === PRIVATE_CATEGORY_ID) continue;
    const original = remaining.get(link.id);
    if (!original) added++;
    else {
      remaining.delete(link.id);
      if (original !== link && JSON.stringify(original) !== JSON.stringify(link)) edited++;
    }
  }
  return {added, removed: remaining.size, edited};
}
