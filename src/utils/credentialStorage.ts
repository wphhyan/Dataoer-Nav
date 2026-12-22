import { SESSION_ONLY_CREDENTIALS_KEY, SYNC_PASSWORD_KEY, VIEW_PASSWORD_KEY } from './constants';
import {
  safeGetSession,
  safeGetStorage,
  safeRemoveSession,
  safeRemoveStorage,
  safeSetSession,
  safeSetStorage
} from './storage';

const CREDENTIAL_KEYS = [SYNC_PASSWORD_KEY, VIEW_PASSWORD_KEY] as const;

export function isSessionOnlyCredentialsEnabled(): boolean {
  return safeGetStorage(SESSION_ONLY_CREDENTIALS_KEY) === '1';
}

export function getStoredCredential(key: string): string {
  if (isSessionOnlyCredentialsEnabled()) {
    return safeGetSession(key) || '';
  }
  return safeGetStorage(key) || '';
}

export function setStoredCredential(key: string, value: string): void {
  if (isSessionOnlyCredentialsEnabled()) {
    if (value) {
      safeSetSession(key, value);
    } else {
      safeRemoveSession(key);
    }
    safeRemoveStorage(key);
    return;
  }
  if (value) {
    safeSetStorage(key, value);
  } else {
    safeRemoveStorage(key);
  }
  safeRemoveSession(key);
}

export function removeStoredCredential(key: string): void {
  safeRemoveSession(key);
  safeRemoveStorage(key);
}

export function setSessionOnlyCredentialsEnabled(enabled: boolean): void {
  safeSetStorage(SESSION_ONLY_CREDENTIALS_KEY, enabled ? '1' : '0');
  for (const key of CREDENTIAL_KEYS) {
    if (enabled) {
      const current = safeGetStorage(key) ?? safeGetSession(key) ?? '';
      if (current) {
        safeSetSession(key, current);
      } else {
        safeRemoveSession(key);
      }
      safeRemoveStorage(key);
    } else {
      const current = safeGetSession(key) ?? safeGetStorage(key) ?? '';
      if (current) {
        safeSetStorage(key, current);
      } else {
        safeRemoveStorage(key);
      }
      safeRemoveSession(key);
    }
  }
}
