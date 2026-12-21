import { useState, useCallback, useEffect } from 'react';
import { DialogContextValue } from '../components/ui/DialogProvider';
import {
  SYNC_API_ENDPOINT,
  SYNC_PASSWORD_KEY,
  VIEW_PASSWORD_KEY,
  WEBMASTER_UNLOCKED_KEY
} from '../utils/constants';
import { safeGetSession, safeGetStorage, safeRemoveSession, safeSetSession } from '../utils/storage';
import { translate } from '../i18n';
import { fetchSyncJson } from '../utils/syncTransport';

export interface RemoteAuthState {
  passwordRequired: boolean;
  canWrite: boolean;
  viewPasswordRequired?: boolean;
  canView?: boolean;
}

interface UseWebmasterAuthOptions {
  isLoaded: boolean;
  notify: DialogContextValue['notify'];
}

export function useWebmasterAuth({ isLoaded, notify }: UseWebmasterAuthOptions) {
  const [remoteAuth, setRemoteAuth] = useState<RemoteAuthState | null>(null);
  const [remoteSiteMode, setRemoteSiteMode] = useState<'personal' | 'webmaster' | null>(null);
  const [webmasterUnlocked, setWebmasterUnlocked] = useState<boolean>(() => (
    safeGetSession(WEBMASTER_UNLOCKED_KEY) === '1'
  ));

  const buildRemoteAuthHeaders = useCallback(() => {
    const syncPassword = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
    const viewPassword = (safeGetStorage(VIEW_PASSWORD_KEY) || '').trim();
    return {
      'Content-Type': 'application/json',
      ...(syncPassword ? { 'X-Sync-Password': syncPassword } : {}),
      ...(viewPassword ? { 'X-View-Password': viewPassword } : {})
    };
  }, []);

  const refreshRemoteAuth = useCallback(async () => {
    try {
      const { response, result } = await fetchSyncJson(`${SYNC_API_ENDPOINT}?action=whoami`, { headers: buildRemoteAuthHeaders() });
      if (!response.ok || !result?.success) {
        setRemoteAuth(null);
        return;
      }
      setRemoteAuth({
        passwordRequired: !!result.passwordRequired,
        canWrite: !!result.canWrite,
        viewPasswordRequired: !!result.viewPasswordRequired,
        canView: !!result.canView
      });
    } catch {
      setRemoteAuth(null);
    }
  }, [buildRemoteAuthHeaders]);

  const setWebmasterUnlockedPersist = useCallback((unlocked: boolean) => {
    setWebmasterUnlocked(unlocked);
    if (unlocked) {
      safeSetSession(WEBMASTER_UNLOCKED_KEY, '1');
    } else {
      safeRemoveSession(WEBMASTER_UNLOCKED_KEY);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    void refreshRemoteAuth();
    window.addEventListener('online', refreshRemoteAuth);
    return () => window.removeEventListener('online', refreshRemoteAuth);
  }, [isLoaded, refreshRemoteAuth]);

  // Strong read-only is enforced only when the remote (cloud) config is webmaster mode.
  // This prevents a local toggle from locking the owner before the change is pushed.
  const isReadOnly = remoteSiteMode === 'webmaster' && !webmasterUnlocked;
  const isWebmasterSite = remoteSiteMode === 'webmaster';
  const hasRevealCredential = !!(
    (safeGetStorage(VIEW_PASSWORD_KEY) || '').trim()
    || (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim()
    || webmasterUnlocked
  );
  const canRevealHidden = isWebmasterSite
    ? !!(remoteAuth?.canView || remoteAuth?.canWrite || webmasterUnlocked)
    : hasRevealCredential;

  const ensureEditable = useCallback((actionName?: string) => {
    if (!isReadOnly) return true;
    notify(translate('webmaster.readOnlyAction', undefined, {
      action: actionName || translate('webmaster.thisAction')
    }), 'warning');
    return false;
  }, [isReadOnly, notify]);

  return {
    remoteAuth,
    remoteSiteMode,
    setRemoteSiteMode,
    webmasterUnlocked,
    setWebmasterUnlockedPersist,
    refreshRemoteAuth,
    isReadOnly,
    isWebmasterSite,
    canRevealHidden,
    ensureEditable
  };
}
