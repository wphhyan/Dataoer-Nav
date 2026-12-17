import { LinkItem } from '../types';
import { normalizeTags } from './tags';

export interface LinkOrganizeSuggestion {
  description?: string;
  tags?: string[];
  categoryId?: string;
}

const stripCodeFence = (raw: string): string => {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : trimmed).trim();
};

export const parseOrganizeResponse = (
  raw: string,
  allowedCategoryIds: string[] = []
): LinkOrganizeSuggestion | null => {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const cleaned = stripCodeFence(raw);
  let parsed: any = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const result: LinkOrganizeSuggestion = {};
  if (typeof parsed.description === 'string') {
    const description = parsed.description.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (description) result.description = description;
  }
  if (parsed.tags !== undefined) {
    const tags = normalizeTags(parsed.tags).slice(0, 6);
    if (tags.length > 0) result.tags = tags;
  }
  if (typeof parsed.categoryId === 'string' && parsed.categoryId.trim()) {
    const categoryId = parsed.categoryId.trim();
    if (allowedCategoryIds.length === 0 || allowedCategoryIds.includes(categoryId)) {
      result.categoryId = categoryId;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
};

export const applyOrganizeSuggestions = (
  links: LinkItem[],
  accepted: Record<string, LinkOrganizeSuggestion>
): LinkItem[] => {
  return links.map(link => {
    const suggestion = accepted[link.id];
    if (!suggestion) return link;
    const next: LinkItem = { ...link };
    if (suggestion.description) next.description = suggestion.description;
    if (suggestion.tags && suggestion.tags.length > 0) {
      next.tags = normalizeTags([...(link.tags || []), ...suggestion.tags]).slice(0, 20);
    }
    if (suggestion.categoryId) next.categoryId = suggestion.categoryId;
    return next;
  });
};
