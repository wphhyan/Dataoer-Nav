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
import { decryptPrivateVault, encryptPrivateVault } from '../utils/privateVault';
import { sanitizeLinkRoutes } from '../utils/linkRoutes';
import { normalizeSafeHttpUrl } from '../utils/urlSafety';
import { generateId } from '../utils/id';
import { translate } from '../i18n';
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
  searchQuery: string;
  ensureEditable: (actionName?: string) => boolean;
  notify: DialogContextValue['notify'];
  confirm: DialogContextValue['confirm'];
}

export function usePrivateVault({
  selectedCategory,
  setSelectedCategory,
  setSidebarOpen,
  searchQuery,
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
    name: '隐私分组',
    icon: 'Lock'
  }), []);

  const privateCategories = useMemo(() => [privateCategory], [privateCategory]);
  const isPrivateView = selectedCategory === PRIVATE_CATEGORY_ID;

  const displayedPrivateLinks = useMemo(() => {
    let result = privateLinks;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(l =>
        l.title.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        (l.description && l.description.toLowerCase().includes(q)) ||
        (l.note && l.note.toLowerCase().includes(q)) ||
        (l.routes && l.routes.some(r => r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q)))
      );
    }

    return result.slice().sort((a, b) => {
      const aOrder = a.order !== undefined ? a.order : a.createdAt;
      const bOrder = b.order !== undefined ? b.order : b.createdAt;
      return aOrder - bOrder;
    });
  }, [privateLinks, searchQuery]);

  const resolvePrivacyPassword = useCallback((input?: string) => {
    const trimmed = input?.trim();
    if (trimmed) return trimmed;
    if (useSeparatePrivacyPassword) {
      return (safeGetStorage(PRIVACY_PASSWORD_KEY) || '').trim();
    }
    return (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
  }, [useSeparatePrivacyPassword]);

  const handleUnlockPrivateVault = useCallback(async (input?: string) => {
    const password = resolvePrivacyPassword(input);
    if (!password) {
      notify('请先输入隐私分组密码', 'warning');
      return false;
    }

    if (!useSeparatePrivacyPassword) {
      const syncPassword = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();
      if (!syncPassword) {
        notify('请先设置同步密码，再解锁隐私分组', 'warning');
        return false;
      }
      if (password !== syncPassword) {
        notify('同步密码不匹配，请重新输入', 'error');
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
      const payload = await decryptPrivateVault(password, privateVaultCipher);
      setPrivateLinks(payload.links || []);
      setIsPrivateUnlocked(true);
      setPrivateVaultPassword(password);
      if (privacyAutoUnlockEnabled) {
        safeSetSession(PRIVACY_SESSION_UNLOCKED_KEY, '1');
      }
      return true;
    } catch {
      notify('密码错误或隐私数据已损坏', 'error');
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
          notify('隐私分组已锁定，请重新解锁', 'warning');
        });
    }
  }, [notify]);

  const persistPrivateVault = useCallback(async (nextLinks: LinkItem[], passwordOverride?: string) => {
    const password = (passwordOverride || privateVaultPassword || resolvePrivacyPassword()).trim();
    if (!password) {
      notify('请先设置隐私分组密码', 'warning');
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
      notify('隐私分组加密失败，请重试', 'error');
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
    const syncPassword = (safeGetStorage(SYNC_PASSWORD_KEY) || '').trim();

    if (!trimmedOld || !trimmedNew) {
      notify('请填写旧密码和新密码', 'warning');
      return false;
    }

    if (useSeparatePassword && !syncPassword) {
      notify('请先设置同步密码，再启用独立密码模式', 'warning');
      return false;
    }

    if (!useSeparatePassword && trimmedNew !== syncPassword) {
      notify('切换回同步密码时，新密码必须与同步密码一致', 'warning');
      return false;
    }

    const expectedOld = useSeparatePrivacyPassword
      ? (safeGetStorage(PRIVACY_PASSWORD_KEY) || '').trim()
      : syncPassword;

    if (expectedOld && trimmedOld !== expectedOld) {
      notify('旧密码不正确', 'error');
      return false;
    }

    let nextLinks: LinkItem[] = privateLinks;
    if (privateVaultCipher) {
      try {
        const payloadData = await decryptPrivateVault(trimmedOld, privateVaultCipher);
        nextLinks = payloadData.links || [];
      } catch {
        notify('旧密码不正确或隐私数据已损坏', 'error');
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
    notify('隐私分组已完成迁移', 'success');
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
      notify('请先解锁隐私分组', 'warning');
      return;
    }
    setEditingPrivateLink(null);
    setPrefillPrivateLink(prefill);
    setIsPrivateModalOpen(true);
  }, [isPrivateUnlocked, notify]);

  const openPrivateEditModal = useCallback((link: LinkItem) => {
    if (!isPrivateUnlocked) {
      notify('请先解锁隐私分组', 'warning');
      return;
    }
    setEditingPrivateLink(link);
    setIsPrivateModalOpen(true);
  }, [isPrivateUnlocked, notify]);

  const handlePrivateAddLink = useCallback(async (data: Omit<LinkItem, 'id' | 'createdAt'>) => {
    if (!ensureEditable(translate('actions.add'))) return;
    if (!isPrivateUnlocked) {
      notify('请先解锁隐私分组', 'warning');
      return;
    }
    const safeUrl = normalizeSafeHttpUrl(data.url);
    if (!safeUrl) {
      notify('仅支持 http:// 或 https:// 协议的链接', 'warning');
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
      notify('请先解锁隐私分组', 'warning');
      return;
    }
    const targetId = data.id || editingPrivateLink?.id;
    if (!targetId) return;
    const safeUrl = normalizeSafeHttpUrl(data.url);
    if (!safeUrl) {
      notify('仅支持 http:// 或 https:// 协议的链接', 'warning');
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
      notify('请先解锁隐私分组', 'warning');
      return;
    }
    const shouldDelete = await confirm({
      title: '删除隐私链接',
      message: '确定删除此隐私链接吗？',
      confirmText: '删除',
      cancelText: '取消',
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
      notify('隐私分组已关闭，可在设置中开启', 'warning');
      return;
    }
    setSelectedCategory(PRIVATE_CATEGORY_ID);
    setSidebarOpen(false);
  }, [notify, privacyGroupEnabled, setSelectedCategory, setSidebarOpen]);

  const privateCount = privacyGroupEnabled && isPrivateUnlocked ? privateLinks.length : 0;
  const privateUnlockHint = useSeparatePrivacyPassword
    ? '请输入独立密码解锁隐私分组'
    : '请输入同步密码解锁隐私分组';
  const privateUnlockSubHint = useSeparatePrivacyPassword
    ? '独立密码仅保存在本地，切换设备需手动输入'
    : '同步密码来自数据设置';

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
