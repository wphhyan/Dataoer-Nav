import { PRIVATE_CATEGORY_ID } from './constants';
import type { Category } from '../types';

export const LAST_CAPTURE_CATEGORY = 'ynav_last_capture_category';

export function captureCategory(categories: Category[], hidden: ReadonlySet<string>, remembered: string | null) {
  const allowed = categories.filter(cat => cat.id !== PRIVATE_CATEGORY_ID && !cat.hidden && !hidden.has(cat.id));
  return allowed.find(cat => cat.id === remembered)?.id ?? allowed.find(cat => cat.id === 'common')?.id ?? allowed[0]?.id;
}
