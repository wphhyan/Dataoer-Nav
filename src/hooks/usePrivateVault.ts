import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Category, LinkItem } from '../types';
import { DialogContextValue } from '../components/ui/DialogProvider';
import {
  PRIVATE_CATEGORY_ID,
  PRIVATE_VAULT_KEY,
  PRIVACY_PASSWORD_KEY,
  PRIVACY_USE_SEPARATE_PASSWORD_KEY,
  PRIVACY_GROUP_ENABLED_KEY,
  PRIVACY_AUTO_UNLOCK_KEY,
  PRIVACY_SESSION_UNLOCKED_KEY,
  SYNC_PASSWORD_KEY
} from '../utils/constants';
import { decryptPrivateVault, decryptPrivateVaultWithMeta, encryptPrivateVault } from '../utils/privateVault';
import { getStoredCredential } from '../utils/credentialStorage';
import { sanitizeLinkRoutes } from '../utils/linkRoutes';
import { normalizeSafeHttpUrl } from '../utils/urlSafety';
import { generateId } from '../utils/id';
import { translate, useI18n } from '../i18n';
import { searchLinks, type ParsedSearchQuery } from '../utils/search';
import {
  safeGetStorage,
  safeSetStorage,
  safeRemoveStorage,
  safeGetSession,
  safeSetSession,
  safeRemoveSession
} from '../utils/storage';

interface UsePrivateVaultOptions {
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  setSidebarOpen: (open: boolean) => void;
  searchQuery: ParsedSearchQuery;
  pinyinReady: boolean;
  showTags?: boolean;
  ensureEditable: (actionName?: string) => boolean;
  notify: DialogContextValue['notify'];
  confirm: DialogContextValue['confirm'];
}

export function usePrivateVault({
  selectedCategory,
  setSelectedCategory,
  setSidebarOpen,
  searchQuery,
  pinyinReady,
  showTags = true,
  ensureEditable,
  notify,
  confirm
}: UsePrivateVaultOptions) {
  const [privateVaultCipher, setPrivateVaultCipher] = useState<string | null>(null);
  const [privateLinks, setPrivateLinks] = useState<LinkItem[]>([]);
  const [isPrivateUnlocked, setIsPrivateUnlocked] = useState(false);
  const [privateVaultPassword, setPrivateVaultPassword] = useState<string | null>(null);
  const [useSeparatePrivacyPassword, setUseSeparatePrivacyPassword] = useState(false);
  const [privacyGroupEnabled, setPrivacyGroupEnabled] = useState(false);
  const [privacyAutoUnlockEnabled, setPrivacyAutoUnlockEnabled] = useState(false);
  const [isPrivateModalOpen, setIsPrivateModalOpen] = useState(false);
  const [editingPrivateLink, setEditingPrivateLink] = useState<LinkItem | null>(null);
  const [prefillPrivateLink, setPrefillPrivateLink] = useState<Partial<LinkItem> | null>(null);

  const { t } = useI18n();
  const autoUnlockAttemptedRef = useRef(false);
  const isPrivateUnlockedRef = useRef(isPrivateUnlocked);
  const privateVaultPasswordRef = useRef(privateVaultPassword);
  isPrivateUnlockedRef.current = isPrivateUnlocked;
  privateVaultPasswordRef.current = privateVaultPassword;

  useEffect(() => {
    setPrivateVaultCipher(safeGetStorage(PRIVATE_VAULT_KEY));
    setUseSeparatePrivacyPassword(safeGetStorage(PRIVACY_USE_SEPARATE_PASSWORD_KEY) === '1');
    setPrivacyGroupEnabled(safeGetStorage(PRIVACY_GROUP_ENABLED_KEY) === '1');
    setPrivacyAutoUnlockEnabled(safeGetStorage(PRIVACY_AUTO_UNLOCK_KEY) === '1');
  }, []);

  const privateCategory = useMemo<Category>(() => ({
    id: PRIVATE_CATEGORY_ID,
    name: t('sidebar.privacyGroup'),
    icon: 'Lock'
  }), [t]);

  const privateCategories = useMemo(() => [privateCategory], [privateCategory]);
  const isPrivateView = selectedCategory === PRIVATE_CATEGORY_ID;

  const displayedPrivateLinks = useMemo(() => {
    if (searchQuery.groups.length) return searchLinks(privateLinks, searchQuery, { pinyin: pinyinReady, includeTags: showTags });
    return privateLinks.slice().sort((a, b) => {
      const aOrder = a.order !== undefined ? a.order : a.createdAt;
      const bOrder = b.order !== undefined ? b.order : b.createdAt;
      return aOrder - bOrder;
    });
  }, [privateLinks, searchQuery, pinyinReady, showTags]);

  const resolvePrivacyPassword = useCallback((input?: string) => {
    const trimmed = input?.trim();
    if (trimmed) return trimmed;
    if (useSeparatePrivacyPassword) {
      return (safeGetStorage(PRIVACY_PASSWORD_KEY) || '').trim();
    }
    return getStoredCredential(SYNC_PASSWORD_KEY).trim();
  }, [useSeparatePrivacyPassword]);

  const handleUnlockPrivateVault = useCallback(async (input?: string) => {
    const password = resolvePrivacyPassword(input);
    if (!password) {
      notify(translate('privateVault.enterPassword'), 'warning');
      return false;
    }

    if (!useSeparatePrivacyPassword) {
      const syncPassword = getStoredCredential(SYNC_PASSWORD_KEY).trim();
      if (!syncPassword) {
        notify(translate('privateVault.needSyncPassword'), 'warning');
        return false;
      }
      if (password !== syncPassword) {
        notify(translate('privateVault.syncPasswordMismatch'), 'error');
        return false;
      }
    }

    if (!privateVaultCipher) {
      setPrivateLinks([]);
      setIsPrivateUnlocked(true);
      setPrivateVaultPassword(password);
      if (privacyAutoUnlockEnabled) {
        safeSetSession(PRIVACY_SESSION_UNLOCKED_KEY, '1');
      }
      return true;
    }

    try {
      const { payload, needsUpgrade } = await decryptPrivateVaultWithMeta(password, privateVaultCipher);
      const nextLinks = payload.links || [];
      setPrivateLinks(nextLinks);
      setIsPrivateUnlocked(true);
      setPrivateVaultPassword(password);
      if (privacyAutoUnlockEnabled) {
        safeSetSession(PRIVACY_SESSION_UNLOCKED_KEY, '1');
      }
      if (needsUpgrade) {
        try {
          const upgradedCipher = await encryptPrivateVault(password, { links: nextLinks });
          safeSetStorage(PRIVATE_VAULT_KEY, upgradedCipher);
          setPrivateVaultCipher(upgradedCipher);
        } catch {
          // 透明升级失败不阻断本次解锁，下次解锁仍可重试
        }
      }
      return true;
    } catch {
      notify(translate('privateVault.decryptFailed'), 'error');
      return false;
    }
  }, [privateVaultCipher, notify, resolvePrivacyPassword, useSeparatePrivacyPassword, privacyAutoUnlockEnabled]);

  const applyRemotePrivateVault = useCallback((cipher: string) => {
    setPrivateVaultCipher(cipher);
    safeSetStorage(PRIVATE_VAULT_KEY, cipher);
    if (isPrivateUnlockedRef.current && privateVaultPasswordRef.current) {
      decryptPrivateVault(privateVaultPasswordRef.current, cipher)
        .then(payload => setPrivateLinks(payload.links || []))
        .catch(() => {
          setIsPrivateUnlocked(false);
          setPrivateLinks([]);
          setPrivateVaultPassword(null);
          notify(translate('privateVault.lockedAgain'), 'warning');
        });
    }
  }, [notify]);

  const persistPrivateVault = useCallback(async (nextLinks: LinkItem[], passwordOverride?: string) => {
    const password = (passwordOverride || privateVaultPassword || resolvePrivacyPassword()).trim();
    if (!password) {
      notify(translate('privateVault.setPasswordFirst'), 'warning');
      return false;
    }

    try {
      const cipher = await encryptPrivateVault(password, { links: nextLinks });
      safeSetStorage(PRIVATE_VAULT_KEY, cipher);
      setPrivateVaultCipher(cipher);
      setPrivateLinks(nextLinks);
      setIsPrivateUnlocked(true);
      setPrivateVaultPassword(password);
      return true;
    } catch {
      notify(translate('privateVault.encryptFailed'), 'error');
      return false;
    }
  }, [notify, privateVaultPassword, resolvePrivacyPassword]);

  const handleMigratePrivacyMode = useCallback(async (payload: {
    useSeparatePassword: boolean;
    oldPassword: string;
    newPassword: string;
  }) => {
    const { useSeparatePassword, oldPassword, newPassword } = payload;
    const trimmedOld = oldPassword.trim();
    const trimmedNew = newPassword.trim();
    const syncPassword = getStoredCredential(SYNC_PASSWORD_KEY).trim();

    if (!trimmedOld || !trimmedNew) {
      notify(translate('privateVault.fillOldAndNew'), 'warning');
      return false;
    }

    if (useSeparatePassword && !syncPassword) {
      notify(translate('privateVault.needSyncForSeparate'), 'warning');
      return false;
    }

    if (!useSeparatePassword && trimmedNew !== syncPassword) {
      notify(translate('privateVault.mustMatchSync'), 'warning');
      return false;
    }

    const expectedOld = useSeparatePrivacyPassword
      ? (safeGetStorage(PRIVACY_PASSWORD_KEY) || '').trim()
      : syncPassword;

    if (expectedOld && trimmedOld !== expectedOld) {
      notify(translate('privateVault.wrongOldPassword'), 'error');
      return false;
    }

    let nextLinks: LinkItem[] = privateLinks;
    if (privateVaultCipher) {
      try {
        const payloadData = await decryptPrivateVault(trimmedOld, privateVaultCipher);
        nextLinks = payloadData.links || [];
      } catch {
        notify(translate('privateVault.wrongOldOrCorrupt'), 'error');
        return false;
      }
    }

    if (privateVaultCipher || nextLinks.length > 0) {
      const cipher = await encryptPrivateVault(trimmedNew, { links: nextLinks });
      safeSetStorage(PRIVATE_VAULT_KEY, cipher);
      setPrivateVaultCipher(cipher);
    } else {
      safeRemoveStorage(PRIVATE_VAULT_KEY);
      setPrivateVaultCipher(null);
    }

    if (useSeparatePassword) {
      safeSetStorage(PRIVACY_PASSWORD_KEY, trimmedNew);
      safeSetStorage(PRIVACY_USE_SEPARATE_PASSWORD_KEY, '1');
    } else {
      safeRemoveStorage(PRIVACY_PASSWORD_KEY);
      safeSetStorage(PRIVACY_USE_SEPARATE_PASSWORD_KEY, '0');
    }

    setUseSeparatePrivacyPassword(useSeparatePassword);
    setPrivateLinks(nextLinks);
    setIsPrivateUnlocked(true);
    setPrivateVaultPassword(trimmedNew);
    notify(translate('privateVault.migrated'), 'success');
    return true;
  }, [notify, privateLinks, privateVaultCipher, useSeparatePrivacyPassword]);

  useEffect(() => {
    if (!privacyGroupEnabled || !privacyAutoUnlockEnabled || isPrivateUnlocked) return;
    if (safeGetSession(PRIVACY_SESSION_UNLOCKED_KEY) !== '1') return;
    if (autoUnlockAttemptedRef.current) return;
    autoUnlockAttemptedRef.current = true;
    handleUnlockPrivateVault().then((success) => {
      if (!success) {
        safeRemoveSession(PRIVACY_SESSION_UNLOCKED_KEY);
      }
    });
  }, [privacyGroupEnabled, privacyAutoUnlockEnabled, isPrivateUnlocked, handleUnlockPrivateVault]);

  useEffect(() => {
    autoUnlockAttemptedRef.current = false;
  }, [privacyGroupEnabled, privacyAutoUnlockEnabled]);

  const closePrivateModal = useCallback(() => {
    setIsPrivateModalOpen(false);
    setEditingPrivateLink(null);
    setPrefillPrivateLink(null);
  }, []);

  const openPrivateAddModal = useCallback((prefill: Partial<LinkItem> | null = null) => {
    if (!isPrivateUnlocked) {
      notify(translate('privateVault.unlockFirst'), 'warning');
      return;
    }
    setEditingPrivateLink(null);
    setPrefillPrivateLink(prefill);
    setIsPrivateModalOpen(true);
  }, [isPrivateUnlocked, notify]);

  const openPrivateEditModal = useCallback((link: LinkItem) => {
    if (!isPrivateUnlocked) {
      notify(translate('privateVault.unlockFirst'), 'warning');
      return;
    }
    setEditingPrivateLink(link);
    setIsPrivateModalOpen(true);
  }, [isPrivateUnlocked, notify]);

  const handlePrivateAddLink = useCallback(async (data: Omit<LinkItem, 'id' | 'createdAt'>) => {
    if (!ensureEditable(translate('actions.add'))) return;
    if (!isPrivateUnlocked) {
      notify(translate('privateVault.unlockFirst'), 'warning');
      return;
    }
    const safeUrl = normalizeSafeHttpUrl(data.url);
    if (!safeUrl) {
      notify(translate('dataStore.invalidUrl'), 'warning');
      return;
    }
    const maxOrder = privateLinks.reduce((max, link) => {
      const order = link.order !== undefined ? link.order : link.createdAt;
      return Math.max(max, order);
    }, -1);
    const sanitizedRoutes = sanitizeLinkRoutes(data.routes);
    const newLink: LinkItem = {
      ...data,
      url: safeUrl,
      ...(sanitizedRoutes ? { routes: sanitizedRoutes } : { routes: undefined }),
      id: generateId(),
      createdAt: Date.now(),
      categoryId: PRIVATE_CATEGORY_ID,
      pinned: false,
      pinnedOrder: undefined,
      order: maxOrder + 1
    };
    await persistPrivateVault([...privateLinks, newLink]);
  }, [ensureEditable, isPrivateUnlocked, notify, persistPrivateVault, privateLinks]);

  const handlePrivateEditLink = useCallback(async (data: Omit<LinkItem, 'id' | 'createdAt'> & { id?: string }) => {
    if (!ensureEditable(translate('actions.edit'))) return;
    if (!isPrivateUnlocked) {
      notify(translate('privateVault.unlockFirst'), 'warning');
      return;
    }
    const targetId = data.id || editingPrivateLink?.id;
    if (!targetId) return;
    const safeUrl = normalizeSafeHttpUrl(data.url);
    if (!safeUrl) {
      notify(translate('dataStore.invalidUrl'), 'warning');
      return;
    }
    const sanitizedRoutes = sanitizeLinkRoutes(data.routes);
    const updatedLinks = privateLinks.map(link => link.id === targetId ? {
      ...link,
      ...data,
      id: targetId,
      url: safeUrl,
      ...(sanitizedRoutes ? { routes: sanitizedRoutes } : { routes: undefined }),
      categoryId: PRIVATE_CATEGORY_ID,
      pinned: false,
      pinnedOrder: undefined
    } : link);
    await persistPrivateVault(updatedLinks);
  }, [editingPrivateLink, ensureEditable, isPrivateUnlocked, notify, persistPrivateVault, privateLinks]);

  const handlePrivateDeleteLink = useCallback(async (id: string) => {
    if (!ensureEditable(translate('actions.delete'))) return;
    if (!isPrivateUnlocked) {
      notify(translate('privateVault.unlockFirst'), 'warning');
      return;
    }
    const shouldDelete = await confirm({
      title: translate('privateVault.deleteTitle'),
      message: translate('privateVault.deleteConfirm'),
      confirmText: translate('common.delete'),
      cancelText: translate('common.cancel'),
      variant: 'danger'
    });

    if (!shouldDelete) return;
    const updated = privateLinks.filter(link => link.id !== id);
    await persistPrivateVault(updated);
  }, [confirm, ensureEditable, isPrivateUnlocked, notify, persistPrivateVault, privateLinks]);

  const handleTogglePrivacyGroup = useCallback((enabled: boolean) => {
    setPrivacyGroupEnabled(enabled);
    safeSetStorage(PRIVACY_GROUP_ENABLED_KEY, enabled ? '1' : '0');

    if (!enabled) {
      safeRemoveSession(PRIVACY_SESSION_UNLOCKED_KEY);
      if (selectedCategory === PRIVATE_CATEGORY_ID) {
        setSelectedCategory('all');
      }
      setIsPrivateUnlocked(false);
      setPrivateVaultPassword(null);
      setPrivateLinks([]);
      setIsPrivateModalOpen(false);
      setEditingPrivateLink(null);
      setPrefillPrivateLink(null);
    }
  }, [selectedCategory, setSelectedCategory]);

  const handleTogglePrivacyAutoUnlock = useCallback((enabled: boolean) => {
    setPrivacyAutoUnlockEnabled(enabled);
    safeSetStorage(PRIVACY_AUTO_UNLOCK_KEY, enabled ? '1' : '0');
    if (!enabled) {
      safeRemoveSession(PRIVACY_SESSION_UNLOCKED_KEY);
    } else if (isPrivateUnlocked) {
      safeSetSession(PRIVACY_SESSION_UNLOCKED_KEY, '1');
    }
  }, [isPrivateUnlocked]);

  const handleSelectPrivate = useCallback(() => {
    if (!privacyGroupEnabled) {
      notify(translate('privateVault.disabled'), 'warning');
      return;
    }
    setSelectedCategory(PRIVATE_CATEGORY_ID);
    setSidebarOpen(false);
  }, [notify, privacyGroupEnabled, setSelectedCategory, setSidebarOpen]);

  const privateCount = privacyGroupEnabled && isPrivateUnlocked ? privateLinks.length : 0;
  const privateUnlockHint = useSeparatePrivacyPassword
    ? t('privateVault.unlockSeparateHint')
    : t('privateVault.unlockSyncHint');
  const privateUnlockSubHint = useSeparatePrivacyPassword
    ? t('privateVault.unlockSeparateSub')
    : t('privateVault.unlockSyncSub');

  return {
    privateVaultCipher,
    isPrivateUnlocked,
    useSeparatePrivacyPassword,
    privacyGroupEnabled,
    privacyAutoUnlockEnabled,
    isPrivateModalOpen,
    editingPrivateLink,
    prefillPrivateLink,
    privateCategories,
    privateLinks,
    isPrivateView,
    displayedPrivateLinks,
    privateCount,
    privateUnlockHint,
    privateUnlockSubHint,
    applyRemotePrivateVault,
    handleUnlockPrivateVault,
    handleMigratePrivacyMode,
    closePrivateModal,
    openPrivateAddModal,
    openPrivateEditModal,
    handlePrivateAddLink,
    handlePrivateEditLink,
    handlePrivateDeleteLink,
    handleTogglePrivacyGroup,
    handleTogglePrivacyAutoUnlock,
    handleSelectPrivate
  };
}
