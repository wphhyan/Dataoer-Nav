import { useCallback, useSyncExternalStore } from 'react';
import { SITE_SETTINGS_KEY } from '../utils/constants';
import { zhMessages } from './zh';

export type Language = 'zh' | 'en';

type MessageDictionary = Record<string, string>;

interface I18nSnapshot {
  language: Language;
  version: number;
}

const dictionaries: Partial<Record<Language, MessageDictionary>> = {
  zh: zhMessages
};

let currentLanguage: Language = 'zh';
let dictionaryVersion = 0;
let currentSnapshot: I18nSnapshot = { language: currentLanguage, version: dictionaryVersion };
let englishLoadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emitChange = () => {
  currentSnapshot = { language: currentLanguage, version: dictionaryVersion };
  listeners.forEach(listener => listener());
};

export const ensureLanguageLoaded = (language: Language): Promise<void> => {
  if (language === 'zh' || dictionaries.en) {
    return Promise.resolve();
  }
  if (!englishLoadPromise) {
    englishLoadPromise = import('./en')
      .then((mod) => {
        dictionaries.en = mod.enMessages;
        dictionaryVersion += 1;
        emitChange();
      })
      .catch((error) => {
        englishLoadPromise = null;
        console.warn('Failed to load English language dictionary:', error);
      });
  }
  return englishLoadPromise;
};

export const detectInitialLanguage = (): Language => {
  try {
    if (typeof localStorage === 'undefined') return 'zh';
    const raw = localStorage.getItem(SITE_SETTINGS_KEY);
    if (!raw) return 'zh';
    const parsed = JSON.parse(raw) as { language?: unknown } | null;
    return parsed?.language === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
};

export const setLanguage = (language: Language) => {
  const changed = currentLanguage !== language;
  currentLanguage = language;
  if (language === 'en' && !dictionaries.en) {
    void ensureLanguageLoaded('en');
  }
  if (changed) {
    emitChange();
  }
};

export const getLanguage = (): Language => currentLanguage;

const getSnapshot = (): I18nSnapshot => currentSnapshot;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const translate = (
  key: string,
  language: Language = currentLanguage,
  params?: Record<string, string | number>
): string => {
  const activeDict = dictionaries[language];
  let text = activeDict?.[key] ?? dictionaries.zh?.[key] ?? key;
  if (params) {
    Object.entries(params).forEach(([name, value]) => {
      text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), () => String(value));
    });
  }
  return text;
};

export const useI18n = () => {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(key, snapshot.language, params),
    [snapshot]
  );
  return { language: snapshot.language, t };
};
