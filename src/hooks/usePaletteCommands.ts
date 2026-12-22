import { useMemo } from 'react';
import {
  Activity,
  Compass,
  Download,
  Folder,
  Grid3X3,
  HelpCircle,
  LayoutGrid,
  List,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Upload
} from 'lucide-react';
import { CardStyle, Category, LinkItem, Workspace } from '../types';
import type { PaletteCommand } from '../components/modals/CommandPalette';

interface UsePaletteCommandsOptions {
  t: (key: string, params?: Record<string, string | number>) => string;
  visibleCategories: Category[];
  visibleLinks: LinkItem[];
  displayedLinks: LinkItem[];
  isStreamMode: boolean;
  isReadOnly: boolean;
  isPrivateView: boolean;
  themeMode: 'light' | 'dark' | 'system';
  cardStyle: CardStyle;
  hasHealthResults: boolean;
  showTags: boolean;
  selectedTagsCount: number;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onSelectCategory: (category: Category) => void;
  onAddLink: () => void;
  onSetTheme: (mode: 'light' | 'dark' | 'system') => void;
  onChangeViewMode: (style: CardStyle) => void;
  onOpenSettings: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onRunHealthForLinks: (targetLinks: LinkItem[]) => Promise<void>;
  onClearHealth: () => void;
  onClearTags: () => void;
  onOpenAIBatch: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onOpenHelp: () => void;
  onOpenWelcome: () => void;
}

export function buildPaletteCommands({
  t,
  visibleCategories,
  visibleLinks,
  displayedLinks,
  isStreamMode,
  isReadOnly,
  isPrivateView,
  themeMode,
  cardStyle,
  hasHealthResults,
  showTags,
  selectedTagsCount,
  workspaces,
  activeWorkspaceId,
  onSelectCategory,
  onAddLink,
  onSetTheme,
  onChangeViewMode,
  onOpenSettings,
  onOpenImport,
  onOpenExport,
  onRunHealthForLinks,
  onClearHealth,
  onClearTags,
  onOpenAIBatch,
  onSelectWorkspace,
  onOpenHelp,
  onOpenWelcome
}: UsePaletteCommandsOptions): PaletteCommand[] {
    const commands: PaletteCommand[] = [];

    visibleCategories.slice(0, 36).forEach(category => {
      commands.push({
        id: `category-${category.id}`,
        group: t('app.palette.groupCategory'),
        title: t('app.palette.jumpTo', { name: category.name }),
        subtitle: isStreamMode ? t('app.palette.scrollToSection') : t('app.palette.filterCategory'),
        icon: Folder,
        keywords: category.name,
        run: () => onSelectCategory(category)
      });
    });

    if (!isReadOnly) {
      commands.push({
        id: 'add-link',
        group: t('app.palette.groupAction'),
        title: t('header.addLink'),
        subtitle: t('app.palette.addLinkSubtitle'),
        keywords: '新建 添加 链接 书签 add link bookmark n',
        icon: Plus,
        run: onAddLink
      });
    }

    commands.push(
      {
        id: 'theme-light',
        group: t('app.palette.groupAppearance'),
        title: t('app.palette.themeLight'),
        subtitle: themeMode === 'light' ? t('app.palette.active') : undefined,
        keywords: '主题 浅色 theme light',
        icon: Sun,
        run: () => onSetTheme('light')
      },
      {
        id: 'theme-dark',
        group: t('app.palette.groupAppearance'),
        title: t('app.palette.themeDark'),
        subtitle: themeMode === 'dark' ? t('app.palette.active') : undefined,
        keywords: '主题 深色 theme dark',
        icon: Moon,
        run: () => onSetTheme('dark')
      },
      {
        id: 'theme-system',
        group: t('app.palette.groupAppearance'),
        title: t('app.palette.themeSystem'),
        subtitle: themeMode === 'system' ? t('app.palette.active') : undefined,
        keywords: '主题 自动 theme auto system',
        icon: Monitor,
        run: () => onSetTheme('system')
      }
    );

    if (!isReadOnly) {
      commands.push(
        {
          id: 'view-detailed',
          group: t('app.palette.groupView'),
          title: t('app.palette.viewDetailed'),
          subtitle: cardStyle === 'detailed' ? t('app.palette.active') : undefined,
          keywords: '布局 卡片 详细 view detailed card',
          icon: LayoutGrid,
          run: () => onChangeViewMode('detailed')
        },
        {
          id: 'view-simple',
          group: t('app.palette.groupView'),
          title: t('app.palette.viewSimple'),
          subtitle: cardStyle === 'simple' ? t('app.palette.active') : undefined,
          keywords: '布局 卡片 简洁 view simple card',
          icon: List,
          run: () => onChangeViewMode('simple')
        },
        {
          id: 'view-compact',
          group: t('app.palette.groupView'),
          title: t('app.palette.viewCompact'),
          subtitle: cardStyle === 'compact' ? t('app.palette.active') : undefined,
          keywords: '布局 宫格 紧凑 view compact grid',
          icon: Grid3X3,
          run: () => onChangeViewMode('compact')
        }
      );
    }

    commands.push({
      id: 'open-settings',
      group: t('app.palette.groupSettings'),
      title: t('app.palette.openSettings'),
      subtitle: t('app.palette.openSettingsSubtitle'),
      keywords: '设置 配置 settings preferences',
      icon: Settings,
      run: onOpenSettings
    });

    if (!isReadOnly) {
      commands.push({
        id: 'import-data',
        group: t('app.palette.groupData'),
        title: t('app.palette.importTitle'),
        subtitle: t('app.palette.importSubtitle'),
        keywords: '导入 书签 import bookmarks html json',
        icon: Upload,
        run: onOpenImport
      });
    }

    commands.push({
      id: 'export-data',
      group: t('app.palette.groupData'),
      title: t('app.palette.exportTitle'),
      subtitle: t('app.palette.exportSubtitle'),
      keywords: '导出 备份 书签 export backup bookmarks',
      icon: Download,
      run: onOpenExport
    });

    if (!isReadOnly && !isPrivateView) {
      commands.push(
        {
          id: 'health-current',
          group: t('app.palette.groupHealth'),
          title: t('dashboard.checkCurrent'),
          subtitle: t('app.palette.checkCurrentSubtitle', { count: displayedLinks.length }),
          keywords: '健康 检查 失效 链接 health check broken',
          icon: Activity,
          run: () => { void onRunHealthForLinks(displayedLinks); }
        },
        {
          id: 'health-all',
          group: t('app.palette.groupHealth'),
          title: t('app.palette.checkAllTitle'),
          subtitle: t('app.palette.checkAllSubtitle', { count: visibleLinks.length }),
          keywords: '健康 检查 失效 链接 health check all',
          icon: Activity,
          run: () => { void onRunHealthForLinks(visibleLinks); }
        }
      );
    }

    if (!isReadOnly && hasHealthResults) {
      commands.push({
        id: 'health-clear',
        group: t('app.palette.groupHealth'),
        title: t('app.palette.clearHealth'),
        keywords: '健康 检查 清除 health clear',
        icon: Trash2,
        run: onClearHealth
      });
    }

    if (showTags && selectedTagsCount > 0) {
      commands.push({
        id: 'clear-tags-filter',
        group: t('app.palette.groupFilter'),
        title: t('app.palette.clearTagFilter'),
        keywords: '标签 筛选 清空 tag filter clear',
        icon: Trash2,
        run: onClearTags
      });
    }

    if (!isReadOnly && !isPrivateView) {
      commands.push({
        id: 'ai-batch-organize',
        group: 'AI',
        title: t('app.palette.aiBatchTitle'),
        subtitle: showTags ? t('app.palette.aiBatchSubtitle') : t('app.palette.aiBatchSubtitleNoTags'),
        keywords: showTags
          ? 'ai 整理 标签 描述 分类 organize tags description category ollama lm studio'
          : 'ai 整理 描述 分类 organize description category ollama lm studio',
        icon: Sparkles,
        run: onOpenAIBatch
      });
    }

    workspaces.forEach(workspace => {
      commands.push({
        id: `workspace-${workspace.id}`,
        group: t('app.palette.groupWorkspace'),
        title: t('app.palette.switchWorkspace', { name: workspace.name }),
        subtitle: activeWorkspaceId === workspace.id ? t('app.palette.active') : undefined,
        keywords: `工作区 看板 workspace ${workspace.name}`,
        icon: Folder,
        run: () => onSelectWorkspace(workspace.id)
      });
    });

    if (activeWorkspaceId !== 'all') {
      commands.push({
        id: 'workspace-all',
        group: t('app.palette.groupWorkspace'),
        title: t('app.palette.backToAllSites'),
        keywords: '工作区 全部 workspace all',
        icon: Folder,
        run: () => onSelectWorkspace('all')
      });
    }

    commands.push(
      {
        id: 'open-help',
        group: t('app.palette.groupHelp'),
        title: t('app.palette.openHelp'),
        subtitle: t('app.palette.openHelpSubtitle'),
        keywords: '帮助 快捷键 书签脚本 help shortcuts bookmarklet api',
        icon: HelpCircle,
        run: onOpenHelp
      },
      {
        id: 'open-welcome',
        group: t('app.palette.groupHelp'),
        title: t('app.palette.openWelcome'),
        keywords: '欢迎 向导 引导 设置 welcome wizard setup',
        icon: Compass,
        run: onOpenWelcome
      }
    );

    return commands;
}

export function usePaletteCommands(options: UsePaletteCommandsOptions): PaletteCommand[] {
  const {
    t,
    visibleCategories,
    visibleLinks,
    displayedLinks,
    isStreamMode,
    isReadOnly,
    isPrivateView,
    themeMode,
    cardStyle,
    hasHealthResults,
    showTags,
    selectedTagsCount,
    workspaces,
    activeWorkspaceId,
    onSelectCategory,
    onAddLink,
    onSetTheme,
    onChangeViewMode,
    onOpenSettings,
    onOpenImport,
    onOpenExport,
    onRunHealthForLinks,
    onClearHealth,
    onClearTags,
    onOpenAIBatch,
    onSelectWorkspace,
    onOpenHelp,
    onOpenWelcome
  } = options;

  return useMemo<PaletteCommand[]>(() => buildPaletteCommands({
    t,
    visibleCategories,
    visibleLinks,
    displayedLinks,
    isStreamMode,
    isReadOnly,
    isPrivateView,
    themeMode,
    cardStyle,
    hasHealthResults,
    showTags,
    selectedTagsCount,
    workspaces,
    activeWorkspaceId,
    onSelectCategory,
    onAddLink,
    onSetTheme,
    onChangeViewMode,
    onOpenSettings,
    onOpenImport,
    onOpenExport,
    onRunHealthForLinks,
    onClearHealth,
    onClearTags,
    onOpenAIBatch,
    onSelectWorkspace,
    onOpenHelp,
    onOpenWelcome
  }), [
    t,
    visibleCategories,
    visibleLinks,
    displayedLinks,
    isStreamMode,
    isReadOnly,
    isPrivateView,
    themeMode,
    cardStyle,
    hasHealthResults,
    showTags,
    selectedTagsCount,
    workspaces,
    activeWorkspaceId,
    onSelectCategory,
    onAddLink,
    onSetTheme,
    onChangeViewMode,
    onOpenSettings,
    onOpenImport,
    onOpenExport,
    onRunHealthForLinks,
    onClearHealth,
    onClearTags,
    onOpenAIBatch,
    onSelectWorkspace,
    onOpenHelp,
    onOpenWelcome
  ]);
}
