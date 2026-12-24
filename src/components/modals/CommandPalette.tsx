import React, { useEffect, useMemo, useState } from 'react';
import { Command } from 'cmdk';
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
    const [showHelp, setShowHelp] = useState(false);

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
            setShowHelp(Boolean(startWithHelp));
        }
    }, [isOpen, startWithHelp]);

    const trimmed = query.trim();

    const groupedCommands = useMemo(() => {
        const groups = new Map<string, PaletteCommand[]>();
        for (const cmd of commands) {
            const list = groups.get(cmd.group);
            if (list) {
                list.push(cmd);
            } else {
                groups.set(cmd.group, [cmd]);
            }
        }
        return Array.from(groups.entries());
    }, [commands]);

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-[12vh] bg-black/50 backdrop-blur-sm"
            onClick={onClose}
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
                    <Command
                        loop
                        label={t('palette.title')}
                        filter={(value, search, keywords) => {
                            const needle = search.trim().toLowerCase();
                            if (!needle) return 1;
                            const haystack = `${value} ${(keywords || []).join(' ')}`.toLowerCase();
                            return haystack.includes(needle) ? 1 : 0;
                        }}
                    >
                        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700">
                            <Search size={18} className="text-slate-400 shrink-0" />
                            <Command.Input
                                data-autofocus
                                value={query}
                                onValueChange={setQuery}
                                placeholder={t('palette.placeholder')}
                                className="flex-1 bg-transparent outline-none text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                                aria-label={t('palette.title')}
                            />
                            <kbd className="hidden sm:inline-flex px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-400">
                                Esc
                            </kbd>
                        </div>
                        <Command.List className="max-h-[52vh] overflow-y-auto py-2 scrollbar-stable">
                            <Command.Empty className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-500">
                                {t('palette.empty')}
                            </Command.Empty>

                            {trimmed && (
                                <Command.Group
                                    forceMount
                                    heading={t('palette.searchGroup')}
                                    className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400 dark:[&_[cmdk-group-heading]]:text-slate-500"
                                >
                                    <Command.Item
                                        forceMount
                                        value={`search-internal-${trimmed}`}
                                        onSelect={() => {
                                            onSearchInternal(trimmed);
                                            onClose();
                                        }}
                                        className="group w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors text-slate-700 dark:text-slate-200 data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent"
                                    >
                                        <Search size={16} className="shrink-0 opacity-80" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium truncate">
                                                {t('palette.searchInternal', { query: trimmed })}
                                            </span>
                                            <span className="block text-xs text-slate-400 dark:text-slate-500 truncate">
                                                {t('palette.searchInternalHint')}
                                            </span>
                                        </span>
                                        <CornerDownLeft size={14} className="shrink-0 opacity-0 group-data-[selected=true]:opacity-70" />
                                    </Command.Item>

                                    <Command.Item
                                        forceMount
                                        value={`search-external-${trimmed}`}
                                        onSelect={() => {
                                            onSearchExternal(trimmed);
                                            onClose();
                                        }}
                                        className="group w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors text-slate-700 dark:text-slate-200 data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent"
                                    >
                                        <Search size={16} className="shrink-0 opacity-80" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium truncate">
                                                {t('palette.searchExternal', { query: trimmed })}
                                            </span>
                                            <span className="block text-xs text-slate-400 dark:text-slate-500 truncate">
                                                {selectedSourceName
                                                    ? t('palette.searchExternalHint', { source: selectedSourceName })
                                                    : t('palette.searchExternalDefault')}
                                            </span>
                                        </span>
                                        <CornerDownLeft size={14} className="shrink-0 opacity-0 group-data-[selected=true]:opacity-70" />
                                    </Command.Item>
                                </Command.Group>
                            )}

                            {groupedCommands.map(([groupName, groupItems]) => (
                                <Command.Group
                                    key={groupName}
                                    heading={groupName}
                                    className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400 dark:[&_[cmdk-group-heading]]:text-slate-500"
                                >
                                    {groupItems.map((command) => {
                                        const IconComponent = command.icon;
                                        return (
                                            <Command.Item
                                                key={command.id}
                                                value={`${command.title} ${command.subtitle || ''} ${command.group} ${command.id}`}
                                                keywords={command.keywords ? command.keywords.split(/\s+/) : undefined}
                                                onSelect={() => {
                                                    command.run();
                                                    onClose();
                                                }}
                                                className="group w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors text-slate-700 dark:text-slate-200 data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent"
                                            >
                                                {IconComponent ? (
                                                    <IconComponent size={16} className="shrink-0 opacity-80" />
                                                ) : (
                                                    <CommandIcon size={16} className="shrink-0 opacity-60" />
                                                )}
                                                <span className="min-w-0 flex-1">
                                                    <span className="block text-sm font-medium truncate">{command.title}</span>
                                                    {command.subtitle && (
                                                        <span className="block text-xs text-slate-400 dark:text-slate-500 truncate">
                                                            {command.subtitle}
                                                        </span>
                                                    )}
                                                </span>
                                                <CornerDownLeft size={14} className="shrink-0 opacity-0 group-data-[selected=true]:opacity-70" />
                                            </Command.Item>
                                        );
                                    })}
                                </Command.Group>
                            ))}

                            <Command.Group
                                forceMount
                                heading={t('palette.helpGroup')}
                                className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-slate-400 dark:[&_[cmdk-group-heading]]:text-slate-500"
                            >
                                <Command.Item
                                    forceMount
                                    value="show-help"
                                    onSelect={() => setShowHelp(true)}
                                    className="group w-full flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors text-slate-700 dark:text-slate-200 data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent"
                                >
                                    <Keyboard size={16} className="shrink-0 opacity-80" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-medium truncate">{t('palette.help')}</span>
                                    </span>
                                    <CornerDownLeft size={14} className="shrink-0 opacity-0 group-data-[selected=true]:opacity-70" />
                                </Command.Item>
                            </Command.Group>
                        </Command.List>
                        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
                            <span>{t('palette.footer')}</span>
                            <span>{t('palette.shortcutHint')}</span>
                        </div>
                    </Command>
                )}
            </div>
        </div>
    );
};

export default CommandPalette;
