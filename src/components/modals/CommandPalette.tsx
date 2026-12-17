import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft, Command as CommandIcon, Keyboard } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

export interface PaletteCommand {
    id: string;
    group: string;
    title: string;
    subtitle?: string;
    keywords?: string;
    icon?: React.ComponentType<{ size?: number; className?: string }>;
    run: () => void;
}

interface CommandPaletteProps {
    isOpen: boolean;
    onClose: () => void;
    commands: PaletteCommand[];
    selectedSourceName?: string;
    startWithHelp?: boolean;
    onSearchInternal: (query: string) => void;
    onSearchExternal: (query: string) => void;
}

interface RowItem {
    key: string;
    group: string;
    title: string;
    subtitle?: string;
    icon?: React.ComponentType<{ size?: number; className?: string }>;
    run: () => void;
}

const SHORTCUTS: Array<{ keys: string; id: string }> = [
    { keys: '⌘ / Ctrl + K', id: 'shortcut.commandPalette' },
    { keys: '/', id: 'shortcut.focusSearch' },
    { keys: 'N', id: 'shortcut.newLink' },
    { keys: '1 – 9', id: 'shortcut.jumpCategory' },
    { keys: '?', id: 'shortcut.help' },
    { keys: 'Esc', id: 'shortcut.escape' }
];

const CommandPalette: React.FC<CommandPaletteProps> = ({
    isOpen,
    onClose,
    commands,
    selectedSourceName,
    startWithHelp = false,
    onSearchInternal,
    onSearchExternal
}) => {
    const { t } = useI18n();
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const [showHelp, setShowHelp] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, () => {
        if (showHelp) {
            setShowHelp(false);
        } else {
            onClose();
        }
    });

    useEffect(() => {
        if (isOpen) {
            setQuery('');
            setActiveIndex(0);
            setShowHelp(Boolean(startWithHelp));
        }
    }, [isOpen, startWithHelp]);

    const trimmed = query.trim();
    const rows = useMemo<RowItem[]>(() => {
        if (showHelp) return [];
        const items: RowItem[] = [];
        const lower = trimmed.toLowerCase();

        if (trimmed) {
            items.push({
                key: 'search-internal',
                group: t('palette.searchGroup'),
                title: t('palette.searchInternal', { query: trimmed }),
                subtitle: t('palette.searchInternalHint'),
                icon: Search,
                run: () => {
                    onSearchInternal(trimmed);
                    onClose();
                }
            });
            items.push({
                key: 'search-external',
                group: t('palette.searchGroup'),
                title: t('palette.searchExternal', { query: trimmed }),
                subtitle: selectedSourceName
                    ? t('palette.searchExternalHint', { source: selectedSourceName })
                    : t('palette.searchExternalDefault'),
                icon: Search,
                run: () => {
                    onSearchExternal(trimmed);
                    onClose();
                }
            });
        }

        const matched = commands.filter(command => {
            if (!lower) return true;
            const haystack = `${command.title} ${command.subtitle || ''} ${command.keywords || ''} ${command.group}`.toLowerCase();
            return haystack.includes(lower);
        });
        for (const command of matched) {
            items.push({
                key: command.id,
                group: command.group,
                title: command.title,
                subtitle: command.subtitle,
                icon: command.icon,
                run: () => {
                    command.run();
                    onClose();
                }
            });
        }

        items.push({
            key: 'show-help',
            group: t('palette.helpGroup'),
            title: t('palette.help'),
            icon: Keyboard,
            run: () => setShowHelp(true)
        });
        return items;
    }, [commands, trimmed, showHelp, selectedSourceName, onSearchInternal, onSearchExternal, onClose, t]);

    useEffect(() => {
        setActiveIndex(0);
    }, [query, showHelp]);

    useEffect(() => {
        const element = listRef.current?.querySelector<HTMLElement>(`[data-row-index="${activeIndex}"]`);
        element?.scrollIntoView({ block: 'nearest' });
    }, [activeIndex]);

    if (!isOpen) return null;

    const handleKeyDown = (event: React.KeyboardEvent) => {
        if (showHelp) return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex(prev => (rows.length === 0 ? 0 : (prev + 1) % rows.length));
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex(prev => (rows.length === 0 ? 0 : (prev - 1 + rows.length) % rows.length));
        } else if (event.key === 'Enter') {
            event.preventDefault();
            if (document.activeElement === inputRef.current && trimmed) {
                const active = rows[activeIndex];
                if (active) active.run();
                return;
            }
            rows[activeIndex]?.run();
        }
    };

    let lastGroup = '';

    return (
        <div
            className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-[12vh] bg-black/50 backdrop-blur-sm"
            onClick={onClose}
            onKeyDown={handleKeyDown}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={t('palette.title')}
                tabIndex={-1}
                className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden outline-none"
                onClick={(e) => e.stopPropagation()}
            >
                {showHelp ? (
                    <div className="p-5">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <Keyboard size={18} className="text-accent" />
                                {t('palette.shortcuts')}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setShowHelp(false)}
                                className="text-xs text-slate-500 hover:text-accent"
                            >
                                {t('palette.back')}
                            </button>
                        </div>
                        <ul className="space-y-2">
                            {SHORTCUTS.map(item => (
                                <li key={item.keys} className="flex items-center justify-between gap-4 text-sm">
                                    <span className="text-slate-600 dark:text-slate-300">{t(item.id)}</span>
                                    <kbd className="shrink-0 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-xs text-slate-600 dark:text-slate-300">
                                        {item.keys}
                                    </kbd>
                                </li>
                            ))}
                        </ul>
                        <p className="mt-4 text-xs text-slate-400 dark:text-slate-500">
                            {t('palette.shortcutHelpHint')}
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700">
                            <Search size={18} className="text-slate-400 shrink-0" />
                            <input
                                ref={inputRef}
                                data-autofocus
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={t('palette.placeholder')}
                                className="flex-1 bg-transparent outline-none text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                                aria-label={t('palette.title')}
                            />
                            <kbd className="hidden sm:inline-flex px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-400">
                                Esc
                            </kbd>
                        </div>
                        <div ref={listRef} className="max-h-[52vh] overflow-y-auto py-2 scrollbar-stable">
                            {rows.length === 0 ? (
                                <div className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-500">
                                    {t('palette.empty')}
                                </div>
                            ) : rows.map((row, index) => {
                                const showGroup = row.group !== lastGroup;
                                lastGroup = row.group;
                                const IconComponent = row.icon;
                                return (
                                    <React.Fragment key={row.key}>
                                        {showGroup && (
                                            <div className="px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                                {row.group}
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            data-row-index={index}
                                            onMouseEnter={() => setActiveIndex(index)}
                                            onClick={row.run}
                                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                                                index === activeIndex
                                                    ? 'bg-accent/10 text-accent'
                                                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            {IconComponent ? (
                                                <IconComponent size={16} className="shrink-0 opacity-80" />
                                            ) : (
                                                <CommandIcon size={16} className="shrink-0 opacity-60" />
                                            )}
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-sm font-medium truncate">{row.title}</span>
                                                {row.subtitle && (
                                                    <span className="block text-xs text-slate-400 dark:text-slate-500 truncate">
                                                        {row.subtitle}
                                                    </span>
                                                )}
                                            </span>
                                            {index === activeIndex && (
                                                <CornerDownLeft size={14} className="shrink-0 opacity-70" />
                                            )}
                                        </button>
                                    </React.Fragment>
                                );
                            })}
                        </div>
                        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
                            <span>{t('palette.footer')}</span>
                            <span>{t('palette.shortcutHint')}</span>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default CommandPalette;
