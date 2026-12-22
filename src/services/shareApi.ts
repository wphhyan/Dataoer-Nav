import { SYNC_PASSWORD_KEY } from '../utils/constants';
import { safeGetStorage } from '../utils/storage';
import { translate } from '../i18n';

export interface ShareRecord {
  id: string;
  categoryId?: string;
  createdAt: number;
  expiresAt?: number;
}

export interface ApiTokenRecord {
  id: string;
  name: string;
  prefix: string;
  scopes: Array<'read' | 'write'>;
  createdAt: number;
}

export interface SharedLink {
  id: string;
  title: string;
  url: string;
  icon?: string;
  iconTone?: string;
  description?: string;
  note?: string;
  tags?: string[];
  pinned?: boolean;
  categoryId: string;
  createdAt: number;
  order?: number;
}

export interface SharedCategory {
  id: string;
  name: string;
  icon?: string;
  parentId?: string;
}

export interface SharedViewPayload {
  success: boolean;
  share?: { id: string; createdAt: number; expiresAt?: number; categoryId?: string };
  site?: {
    title?: string;
    navTitle?: string;
    favicon?: string;
    cardStyle?: string;
    accentColor?: string;
    grayScale?: string;
    language?: 'zh' | 'en';
    showTags?: boolean;
  };
  categories?: SharedCategory[];
  links?: SharedLink[];
  error?: string;
}

const authHeaders = (includeJson = false): Record<string, string> => {
  const headers: Record<string, string> = {};
  const password = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
  if (password) headers['X-Sync-Password'] = password;
  if (includeJson) headers['Content-Type'] = 'application/json';
  return headers;
};

const parseResult = async (response: Response): Promise<any> => {
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || !payload?.success) {
    const message = response.status === 401
      ? translate('shareApi.authRequired')
      : (payload?.error || translate('shareApi.requestFailed', undefined, { status: response.status }));
    throw new Error(message);
  }
  return payload;
};

export const listShares = async (): Promise<ShareRecord[]> => {
  const response = await fetch('/api/v1/shares', { headers: authHeaders(), cache: 'no-store' });
  const payload = await parseResult(response);
  return Array.isArray(payload.shares) ? payload.shares : [];
};

export const createShare = async (options: { categoryId?: string; expiresInDays?: number }): Promise<ShareRecord> => {
  const response = await fetch('/api/v1/shares', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(options)
  });
  const payload = await parseResult(response);
  return payload.share;
};

export const deleteShare = async (id: string): Promise<void> => {
  const response = await fetch(`/api/v1/shares?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  await parseResult(response);
};

export const fetchSharedView = async (token: string): Promise<SharedViewPayload> => {
  const response = await fetch(`/api/v1/share/${encodeURIComponent(token)}`, { cache: 'no-store' });
  return response.json();
};

export const listApiTokens = async (): Promise<ApiTokenRecord[]> => {
  const response = await fetch('/api/v1/tokens', { headers: authHeaders(), cache: 'no-store' });
  const payload = await parseResult(response);
  return Array.isArray(payload.tokens) ? payload.tokens : [];
};

export const createApiToken = async (
  name: string,
  scopes: Array<'read' | 'write'>
): Promise<{ token: string; record: ApiTokenRecord }> => {
  const response = await fetch('/api/v1/tokens', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ name, scopes })
  });
  const payload = await parseResult(response);
  return { token: payload.token, record: payload.record };
};

export const deleteApiToken = async (id: string): Promise<void> => {
  const response = await fetch(`/api/v1/tokens?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  await parseResult(response);
};
