import { SYNC_PASSWORD_KEY, VIEW_PASSWORD_KEY } from './constants';
import { getStoredCredential } from './credentialStorage';

export interface AuthHeaderOptions {
  includeJson?: boolean;
  includeViewPassword?: boolean;
}

/**
 * Builds request headers for Worker API calls using stored sync/view passwords.
 */
export function buildAuthHeaders({
  includeJson = false,
  includeViewPassword = false
}: AuthHeaderOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const syncPassword = getStoredCredential(SYNC_PASSWORD_KEY).trim();
  if (syncPassword) {
    headers['X-Sync-Password'] = syncPassword;
  }
  if (includeViewPassword) {
    const viewPassword = getStoredCredential(VIEW_PASSWORD_KEY).trim();
    if (viewPassword) {
      headers['X-View-Password'] = viewPassword;
    }
  }
  return headers;
}
