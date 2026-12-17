import { useCallback, useSyncExternalStore } from 'react';

export type Language = 'zh' | 'en';

type MessageKey = string;

const messages: Record<MessageKey, { zh: string; en: string }> = {
  'common.close': { zh: '关闭', en: 'Close' },
  'common.save': { zh: '保存', en: 'Save' },
  'common.cancel': { zh: '取消', en: 'Cancel' },
  'common.add': { zh: '添加', en: 'Add' },
  'common.copy': { zh: '复制', en: 'Copy' },
  'common.copied': { zh: '已复制', en: 'Copied' },
  'common.delete': { zh: '删除', en: 'Delete' },
  'common.search': { zh: '搜索', en: 'Search' },
  'sidebar.pinnedSites': { zh: '置顶网站', en: 'Pinned sites' },
  'sidebar.backToTop': { zh: '回到顶部', en: 'Back to top' },
  'sidebar.categories': { zh: '分类目录', en: 'Categories' },
  'sidebar.locate': { zh: '定位', en: 'Locate' },
  'sidebar.manageCategories': { zh: '管理分类', en: 'Manage categories' },
  'sidebar.workspace': { zh: '工作区', en: 'Workspace' },
  'sidebar.allSites': { zh: '全部网站', en: 'All sites' },
  'sidebar.expand': { zh: '展开侧边栏', en: 'Expand sidebar' },
  'sidebar.collapse': { zh: '收起侧边栏', en: 'Collapse sidebar' },
  'sidebar.expandSub': { zh: '展开子分类', en: 'Expand subcategories' },
  'sidebar.collapseSub': { zh: '收起子分类', en: 'Collapse subcategories' },
  'sidebar.privacyGroup': { zh: '隐私分组', en: 'Private group' },
  'sidebar.help': { zh: '帮助与快捷键', en: 'Help & shortcuts' },
  'header.internal': { zh: '站内', en: 'Site' },
  'header.external': { zh: '站外', en: 'Web' },
  'header.searchInternal': { zh: '站内搜索', en: 'Search site' },
  'header.chooseSearchSource': { zh: '选择搜索源', en: 'Choose search source' },
  'header.searchPlaceholder': { zh: '搜索站内资源...', en: 'Search links...' },
  'header.searchWebPlaceholder': { zh: '搜索全网内容...', en: 'Search the web...' },
  'header.searchAria': { zh: '搜索站内链接或全网内容', en: 'Search links or the web' },
  'header.manageSearchSources': { zh: '管理搜索源', en: 'Manage search sources' },
  'header.openSidebar': { zh: '打开侧边栏', en: 'Open sidebar' },
  'header.detailedView': { zh: '详情视图（大图标）', en: 'Detailed view' },
  'header.simpleView': { zh: '简约视图', en: 'Simple view' },
  'header.compactView': { zh: '小图标宫格', en: 'Compact grid' },
  'header.adjustWidth': { zh: '调节主页面宽度', en: 'Adjust content width' },
  'header.sortPinned': { zh: '排序置顶', en: 'Sort pinned' },
  'header.sortCategory': { zh: '排序分类', en: 'Sort category' },
  'header.openSettings': { zh: '系统设置', en: 'Settings' },
  'header.addLink': { zh: '添加链接', en: 'Add link' },
  'header.commandPalette': { zh: '打开命令面板', en: 'Open command palette' },
  'settings.title': { zh: '设置', en: 'Settings' },
  'settings.save': { zh: '保存设置', en: 'Save settings' },
  'settings.readOnlySave': { zh: '站长模式：访客只读，需验证站长密码后才能保存', en: 'Read-only visitor mode: verify the webmaster password to save' },
  'settings.tab.site': { zh: '网站设置', en: 'Site' },
  'settings.tab.ai': { zh: 'AI 助手', en: 'AI' },
  'settings.tab.appearance': { zh: '外观', en: 'Appearance' },
  'settings.tab.icons': { zh: '图标库', en: 'Icons' },
  'settings.tab.data': { zh: '数据', en: 'Data' },
  'settings.tab.extensions': { zh: '扩展', en: 'Extensions' },
  'dashboard.readyForDay': { zh: '准备开始高效的一天了吗？', en: 'Ready for a productive day?' },
  'dashboard.greetingMorning': { zh: '早上好', en: 'Good morning' },
  'dashboard.greetingNoon': { zh: '中午好', en: 'Good afternoon' },
  'dashboard.greetingAfternoon': { zh: '下午好', en: 'Good afternoon' },
  'dashboard.greetingEvening': { zh: '晚上好', en: 'Good evening' },
  'dashboard.healthCheck': { zh: '链接巡检', en: 'Link health' },
  'dashboard.checkingHealth': { zh: '正在检查 {done} / {total}…', en: 'Checking {done} / {total}…' },
  'dashboard.checkedCount': { zh: '已检查 {count} 条', en: '{count} checked' },
  'dashboard.problemCount': { zh: '，发现 {count} 条异常', en: ', {count} issues' },
  'dashboard.checkCurrent': { zh: '巡检当前视图', en: 'Check current view' },
  'dashboard.checkAll': { zh: '巡检全部', en: 'Check all' },
  'dashboard.clearResults': { zh: '清除结果', en: 'Clear results' },
  'dashboard.tags': { zh: '标签', en: 'Tags' },
  'dashboard.matchAllTags': { zh: '同时满足全部标签', en: 'Match all tags' },
  'dashboard.matchAnyTag': { zh: '满足任一标签', en: 'Match any tag' },
  'dashboard.clear': { zh: '清空', en: 'Clear' },
  'dashboard.pinnedFrequent': { zh: '置顶 / 常用', en: 'Pinned / Frequent' },
  'dashboard.sites': { zh: '站点', en: 'sites' },
  'dashboard.categories': { zh: '分类', en: 'categories' },
  'dashboard.pinned': { zh: '置顶', en: 'pinned' },
  'dashboard.sort': { zh: '排序', en: 'Sort' },
  'dashboard.saveSort': { zh: '保存排序', en: 'Save order' },
  'dashboard.collapsed': { zh: '已折叠', en: 'Collapsed' },
  'dashboard.expandAll': { zh: '全部展开', en: 'Expand all' },
  'dashboard.collapseAll': { zh: '全部折叠', en: 'Collapse all' },
  'dashboard.noLinks': { zh: '暂无链接', en: 'No links yet' },
  'dashboard.noResults': { zh: '没有找到匹配的链接', en: 'No matching links' },
  'palette.title': { zh: '命令面板', en: 'Command palette' },
  'palette.placeholder': { zh: '输入命令、分类或搜索词…', en: 'Type a command, category or search…' },
  'palette.shortcuts': { zh: '键盘快捷键', en: 'Keyboard shortcuts' },
  'palette.back': { zh: '返回命令面板', en: 'Back to palette' },
  'palette.help': { zh: '查看键盘快捷键', en: 'View keyboard shortcuts' },
  'palette.searchGroup': { zh: '搜索', en: 'Search' },
  'palette.helpGroup': { zh: '帮助', en: 'Help' },
  'palette.searchInternal': { zh: '站内搜索「{query}」', en: 'Search site for “{query}”' },
  'palette.searchExternal': { zh: '站外搜索「{query}」', en: 'Search the web for “{query}”' },
  'palette.searchInternalHint': { zh: '按相关度筛选站内链接（支持拼音 / 首字母）', en: 'Filter links by relevance (pinyin initials supported)' },
  'palette.searchExternalHint': { zh: '使用 {source}', en: 'Using {source}' },
  'palette.searchExternalDefault': { zh: '使用当前默认搜索源', en: 'Using the default search source' },
  'palette.shortcutHelpHint': { zh: '在输入框内打字或弹窗打开时，单字母 / 数字快捷键不会触发。', en: 'Single-letter and number shortcuts are disabled while typing or when a dialog is open.' },
  'palette.empty': { zh: '没有匹配的命令', en: 'No matching commands' },
  'palette.footer': { zh: '↑↓ 选择 · Enter 执行 · Esc 关闭', en: '↑↓ select · Enter run · Esc close' },
  'palette.shortcutHint': { zh: '⌘K 打开命令面板 · ? 查看快捷键', en: '⌘K command palette · ? shortcuts' },
  'shortcut.commandPalette': { zh: '打开命令面板', en: 'Open command palette' },
  'shortcut.focusSearch': { zh: '聚焦搜索框', en: 'Focus search' },
  'shortcut.newLink': { zh: '新建链接', en: 'New link' },
  'shortcut.jumpCategory': { zh: '跳转到第 N 个分类', en: 'Jump to category N' },
  'shortcut.help': { zh: '查看快捷键帮助', en: 'Show shortcut help' },
  'shortcut.escape': { zh: '清空搜索 / 关闭弹窗', en: 'Clear search / close dialog' },
  'welcome.title': { zh: '欢迎使用 Dataoer Nav', en: 'Welcome to Dataoer Nav' },
  'welcome.subtitle': { zh: '几步完成初始设置，随时可以在设置里修改。', en: 'A few quick steps to get started. You can change these later in Settings.' },
  'welcome.language': { zh: '界面语言', en: 'Language' },
  'welcome.theme': { zh: '主题', en: 'Theme' },
  'welcome.light': { zh: '浅色', en: 'Light' },
  'welcome.dark': { zh: '深色', en: 'Dark' },
  'welcome.system': { zh: '跟随系统', en: 'System' },
  'welcome.startTitle': { zh: '从哪里开始？', en: 'How would you like to start?' },
  'welcome.addFirst': { zh: '添加第一个链接', en: 'Add your first link' },
  'welcome.addFirstHint': { zh: '输入网址，自动抓取标题与图标', en: 'Enter a URL to fetch its title and icon' },
  'welcome.importBookmarks': { zh: '导入浏览器书签', en: 'Import browser bookmarks' },
  'welcome.importBookmarksHint': { zh: '支持书签 HTML 与 JSON 备份', en: 'Supports bookmarks HTML and JSON backups' },
  'welcome.browseFirst': { zh: '先随便逛逛', en: 'Explore first' },
  'welcome.browseFirstHint': { zh: '稍后可在命令面板或设置中继续', en: 'You can continue anytime from the palette or Settings' },
  'welcome.helpTitle': { zh: '常用快捷键', en: 'Useful shortcuts' },
  'welcome.next': { zh: '下一步', en: 'Next' },
  'welcome.back': { zh: '上一步', en: 'Back' },
  'welcome.finish': { zh: '开始使用', en: 'Get started' },
  'welcome.skip': { zh: '跳过向导', en: 'Skip' },
  'help.title': { zh: '帮助与快捷键', en: 'Help & shortcuts' },
  'help.shortcuts': { zh: '快捷键', en: 'Shortcuts' },
  'help.bookmarklet': { zh: '书签脚本', en: 'Bookmarklet' },
  'help.bookmarkletHint': { zh: '把下面的链接拖到浏览器书签栏；在任意网页点击即可快速收藏到本站。', en: 'Drag this link to your bookmarks bar. Click it on any page to save that page here.' },
  'help.bookmarkletLabel': { zh: '收藏到 Dataoer Nav', en: 'Save to Dataoer Nav' },
  'help.api': { zh: '开放 API 与分享', en: 'Open API & sharing' },
  'help.apiHint': { zh: '在「设置 → 扩展」里可以创建只读分享链接，以及受限的只读/写入 API Token。', en: 'Create read-only share links and scoped read/write API tokens in Settings → Extensions.' },
  'help.security': { zh: '安全提示', en: 'Security tips' },
  'help.securityHint': { zh: '公开站点建议配置同步密码；自定义域名请只在部署配置中维护。', en: 'Set a sync password for public sites; keep custom domains in deployment config only.' },
  'extensions.title': { zh: '扩展', en: 'Extensions' },
  'extensions.workspaces': { zh: '多工作区', en: 'Workspaces' },
  'extensions.workspacesHint': { zh: '把常用分类组合成独立看板，可在侧边栏一键切换。', en: 'Group categories into focused boards and switch them from the sidebar.' },
  'extensions.addWorkspace': { zh: '添加工作区', en: 'Add workspace' },
  'extensions.workspaceName': { zh: '工作区名称', en: 'Workspace name' },
  'extensions.widgets': { zh: '可选组件', en: 'Widgets' },
  'extensions.widgetsHint': { zh: '默认关闭，开启后按需加载，不阻塞首屏。', en: 'Off by default; lazy-loaded when enabled.' },
  'extensions.note': { zh: '便签', en: 'Note' },
  'extensions.countdown': { zh: '倒计时', en: 'Countdown' },
  'extensions.weather': { zh: '天气', en: 'Weather' },
  'extensions.shareLinks': { zh: '只读分享链接', en: 'Read-only share links' },
  'extensions.shareLinksHint': { zh: '为全部分类或某个分类生成实时只读页面，不暴露隐藏链接与隐私金库。', en: 'Create a live read-only page for all or one category. Hidden links and the private vault are excluded.' },
  'extensions.apiTokens': { zh: '开放 API Token', en: 'API tokens' },
  'extensions.apiTokensHint': { zh: '用于脚本、监控或外部工具。只读 Token 只能读取公开可见数据，写入 Token 可调用同步写接口。', en: 'For scripts, monitoring and external tools. Read tokens return public-safe data; write tokens can call write endpoints.' },
  'widgets.weatherHint': { zh: '点击获取本地天气（需要位置权限）', en: 'Get local weather (location permission required)' },
  'widgets.weatherLoading': { zh: '正在获取天气…', en: 'Loading weather…' },
  'widgets.weatherError': { zh: '天气获取失败，可稍后重试', en: 'Weather unavailable. Try again later.' },
  'widgets.weatherRetry': { zh: '刷新天气', en: 'Refresh weather' },
  'widgets.days': { zh: '天', en: 'days' },
  'widgets.hours': { zh: '小时', en: 'hrs' },
  'widgets.minutes': { zh: '分', en: 'min' },
  'widgets.countdownEnded': { zh: '已到达目标时间', en: 'Time is up' },
  'widgets.notePlaceholder': { zh: '写点临时笔记…', en: 'Write a quick note…' },
  'shared.title': { zh: '只读分享', en: 'Read-only share' },
  'shared.loading': { zh: '正在加载分享内容…', en: 'Loading shared links…' },
  'shared.notFound': { zh: '分享链接不存在或已失效', en: 'This share link does not exist or has expired' },
  'shared.footer': { zh: '只读分享 · Dataoer Nav', en: 'Read-only share · Dataoer Nav' },
  'shared.empty': { zh: '该分享暂时没有可显示的链接', en: 'No links to show in this share yet' }
};

let currentLanguage: Language = 'zh';
const listeners = new Set<() => void>();

export const setLanguage = (language: Language) => {
  if (currentLanguage === language) return;
  currentLanguage = language;
  listeners.forEach(listener => listener());
};

export const getLanguage = (): Language => currentLanguage;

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
  const entry = messages[key];
  let text = entry ? entry[language] : key;
  if (params) {
    Object.entries(params).forEach(([name, value]) => {
      text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), () => String(value));
    });
  }
  return text;
};

export const useI18n = () => {
  const language = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(key, language, params),
    [language]
  );
  return { language, t };
};
