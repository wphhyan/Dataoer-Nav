import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  KeyRound,
  Check
} from 'lucide-react';
import { Category, SiteSettings, SiteWidgets, Workspace } from '../../../types';
import { flattenCategoryTree, isCategoryHidden } from '../../../utils/categoryTree';
import { generateId } from '../../../utils/id';
import { useDialog } from '../../ui/DialogProvider';
import {
  ApiTokenRecord,
  ShareRecord,
  createApiToken,
  createShare,
  deleteApiToken,
  deleteShare,
  listApiTokens,
  listShares
} from '../../../services/shareApi';

interface ExtensionsTabProps {
  settings: SiteSettings;
  categories: Category[];
  onChange: (key: keyof SiteSettings, value: any) => void;
  readOnly?: boolean;
}

const formatDateTime = (value?: number) => (
  value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
);

const ExtensionsTab: React.FC<ExtensionsTabProps> = ({ settings, categories, onChange, readOnly = false }) => {
  const { notify } = useDialog();
  const workspaces: Workspace[] = settings.workspaces || [];
  const widgets: SiteWidgets = settings.widgets || {};
  const categoryTree = useMemo(() => flattenCategoryTree(categories), [categories]);

  const updateWorkspaces = (next: Workspace[]) => onChange('workspaces', next);
  const updateWidgets = (next: SiteWidgets) => onChange('widgets', next);

  const handleAddWorkspace = () => {
    if (workspaces.length >= 12) {
      notify('最多创建 12 个工作区', 'warning');
      return;
    }
    updateWorkspaces([
      ...workspaces,
      { id: generateId(), name: `工作区 ${workspaces.length + 1}`, categoryIds: [] }
    ]);
  };

  const handleWorkspaceName = (id: string, name: string) => {
    updateWorkspaces(workspaces.map(ws => (ws.id === id ? { ...ws, name: name.slice(0, 40) } : ws)));
  };

  const handleWorkspaceCategories = (id: string, categoryIds: string[]) => {
    updateWorkspaces(workspaces.map(ws => (ws.id === id ? { ...ws, categoryIds } : ws)));
  };

  const handleRemoveWorkspace = (id: string) => {
    updateWorkspaces(workspaces.filter(ws => ws.id !== id));
  };

  const toggleCategory = (workspace: Workspace, categoryId: string) => {
    const exists = workspace.categoryIds.includes(categoryId);
    handleWorkspaceCategories(
      workspace.id,
      exists
        ? workspace.categoryIds.filter(id => id !== categoryId)
        : [...workspace.categoryIds, categoryId]
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Layers size={15} className="text-accent" />
              多工作区
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              把分类组合成看板，侧边栏可一键切换；工作区定义会随站点设置同步。
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddWorkspace}
            disabled={readOnly}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-40 transition-colors"
          >
            <Plus size={13} />
            添加工作区
          </button>
        </div>

        {workspaces.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
            暂无工作区。默认显示全部网站；添加后可在侧边栏切换。
          </div>
        ) : (
          <div className="space-y-3">
            {workspaces.map(workspace => (
              <div key={workspace.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={workspace.name}
                    onChange={(e) => handleWorkspaceName(workspace.id, e.target.value)}
                    maxLength={40}
                    disabled={readOnly}
                    placeholder="工作区名称"
                    aria-label="工作区名称"
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-accent outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveWorkspace(workspace.id)}
                    disabled={readOnly}
                    aria-label={`删除工作区 ${workspace.name}`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40 transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {categoryTree.map(({ cat, depth }) => {
                    const active = workspace.categoryIds.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        disabled={readOnly}
                        onClick={() => toggleCategory(workspace, cat.id)}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors disabled:opacity-60 ${
                          active
                            ? 'bg-accent text-white border-accent'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent'
                        }`}
                      >
                        {active && <Check size={10} />}
                        {depth > 0 ? `${'·'.repeat(depth)} ${cat.name}` : cat.name}
                      </button>
                    );
                  })}
                  {categoryTree.length === 0 && (
                    <span className="text-[11px] text-slate-400">暂无可选分类</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="h-px bg-slate-100 dark:bg-slate-800" />

      <section className="space-y-3">
        <div>
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">可选组件</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            默认关闭、按需懒加载；便签与天气位置属于个人组件，不会下发给访客。
          </p>
        </div>
        <div className="space-y-2">
          {([
            { key: 'note' as const, label: '便签', desc: '首页显示一块临时笔记，随站点设置同步' },
            { key: 'countdown' as const, label: '倒计时', desc: '为目标日期显示剩余天/时/分' },
            { key: 'weather' as const, label: '天气', desc: '基于浏览器位置获取本地天气（Open-Meteo）' }
          ]).map(item => {
            const enabled = Boolean(widgets[item.key]?.enabled);
            return (
              <div key={item.key} className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                <div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{item.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</div>
                </div>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const current = widgets[item.key] || {};
                    updateWidgets({
                      ...widgets,
                      [item.key]: { ...current, enabled: !enabled }
                    });
                  }}
                  aria-pressed={enabled}
                  aria-label={`切换${item.label}`}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                    enabled ? 'bg-accent' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-5' : 'translate-x-1'}`} />
                </button>
              </div>
            );
          })}
        </div>
        {widgets.countdown?.enabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={widgets.countdown.title}
              onChange={(e) => updateWidgets({ ...widgets, countdown: { ...widgets.countdown!, title: e.target.value.slice(0, 80) } })}
              placeholder="倒计时标题"
              aria-label="倒计时标题"
              disabled={readOnly}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent disabled:opacity-60"
            />
            <input
              type="datetime-local"
              value={widgets.countdown.targetDate}
              onChange={(e) => updateWidgets({ ...widgets, countdown: { ...widgets.countdown!, targetDate: e.target.value } })}
              aria-label="倒计时目标时间"
              disabled={readOnly}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent disabled:opacity-60"
            />
          </div>
        )}
        {widgets.note?.enabled && (
          <textarea
            value={widgets.note.text}
            onChange={(e) => updateWidgets({ ...widgets, note: { ...widgets.note!, text: e.target.value.slice(0, 2000) } })}
            rows={3}
            placeholder="便签内容"
            aria-label="便签内容"
            disabled={readOnly}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent disabled:opacity-60 resize-y"
          />
        )}
      </section>

      <div className="h-px bg-slate-100 dark:bg-slate-800" />

      <ShareLinksSection categories={categories} readOnly={readOnly} />

      <div className="h-px bg-slate-100 dark:bg-slate-800" />

      <ApiTokensSection readOnly={readOnly} />
    </div>
  );
};

const ShareLinksSection: React.FC<{ categories: Category[]; readOnly: boolean }> = ({ categories, readOnly }) => {
  const { notify } = useDialog();
  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [lastUrl, setLastUrl] = useState('');
  const shareableCategories = useMemo(
    () => categories.filter(category => !isCategoryHidden(categories, category)),
    [categories]
  );
  const categoryTree = useMemo(() => flattenCategoryTree(shareableCategories), [shareableCategories]);
  const categoryNames = useMemo(() => new Map(categories.map(cat => [cat.id, cat.name])), [categories]);

  const refresh = useCallback(async () => {
    if (readOnly) return;
    setLoading(true);
    setError('');
    try {
      setShares(await listShares());
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载分享链接失败');
    } finally {
      setLoading(false);
    }
  }, [readOnly]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleCreate = async () => {
    setCreating(true);
    setError('');
    try {
      const share = await createShare({
        ...(categoryId ? { categoryId } : {}),
        expiresInDays
      });
      const url = `${window.location.origin}/?share=${encodeURIComponent(share.id)}`;
      setLastUrl(url);
      setShares(prev => [share, ...prev]);
      await copyText(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建分享链接失败');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteShare(id);
      setShares(prev => prev.filter(share => share.id !== id));
      if (lastUrl.includes(id)) setLastUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤销分享链接失败');
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('已复制到剪贴板', 'success');
    } catch {
      notify('复制失败，请手动复制', 'warning');
    }
  };

  if (readOnly) return null;

  return (
    <section className="space-y-3">
      <div>
        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Share2 size={15} className="text-accent" />
          只读分享链接
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          生成实时只读页面；隐藏链接、隐私金库与个人组件不会包含在内。撤销后立即失效。
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          aria-label="分享范围"
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
        >
          <option value="">全部分类</option>
          {categoryTree.map(({ cat, depth }) => (
            <option key={cat.id} value={cat.id}>
              {depth > 0 ? `　└ ${cat.name}` : cat.name}
            </option>
          ))}
        </select>
        <select
          value={expiresInDays}
          onChange={(e) => setExpiresInDays(Number(e.target.value))}
          aria-label="有效期"
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
        >
          <option value={7}>7 天有效</option>
          <option value={30}>30 天有效</option>
          <option value={90}>90 天有效</option>
          <option value={0}>永久有效</option>
        </select>
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={creating}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-50 transition-colors"
        >
          {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
          {creating ? '创建中…' : '生成分享链接'}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>
      )}
      {lastUrl && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800/40">
          <input
            readOnly
            value={lastUrl}
            aria-label="新建的分享链接"
            className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-emerald-700 dark:text-emerald-300 outline-none"
          />
          <button
            type="button"
            onClick={() => void copyText(lastUrl)}
            className="shrink-0 p-1.5 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
            aria-label="复制分享链接"
          >
            <Copy size={13} />
          </button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-[11px] text-slate-400 dark:text-slate-500">已有分享 {shares.length} 个</span>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-accent transition-colors"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>

      {shares.length > 0 && (
        <ul className="space-y-1.5">
          {shares.map(share => {
            const url = `${window.location.origin}/?share=${encodeURIComponent(share.id)}`;
            return (
              <li key={share.id} className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                <div className="flex-1 min-w-0">
                  <div className="text-xs text-slate-700 dark:text-slate-200 truncate">
                    {share.categoryId ? (categoryNames.get(share.categoryId) || '已删除分类') : '全部分类'}
                    <span className="text-slate-400 dark:text-slate-500">
                      {' '}· {share.expiresAt ? `${formatDateTime(share.expiresAt)} 到期` : '永久有效'}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate">{url}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(url)}
                  aria-label="复制分享链接"
                  className="p-1.5 rounded-md text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-700/50"
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(share.id)}
                  aria-label="撤销分享链接"
                  className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

const ApiTokensSection: React.FC<{ readOnly: boolean }> = ({ readOnly }) => {
  const { notify } = useDialog();
  const [tokens, setTokens] = useState<ApiTokenRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<Array<'read' | 'write'>>(['read']);
  const [newToken, setNewToken] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (readOnly) return;
    setLoading(true);
    setError('');
    try {
      setTokens(await listApiTokens());
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载 Token 失败');
    } finally {
      setLoading(false);
    }
  }, [readOnly]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleScope = (scope: 'read' | 'write') => {
    setScopes(prev => {
      if (prev.includes(scope)) {
        const next = prev.filter(item => item !== scope);
        return next.length > 0 ? next : ['read'];
      }
      return [...prev, scope];
    });
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      notify('请填写 Token 名称', 'warning');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const result = await createApiToken(trimmed, scopes);
      setNewToken(result.token);
      setTokens(prev => [result.record, ...prev]);
      setName('');
      try {
        await navigator.clipboard.writeText(result.token);
        notify('Token 已创建并复制到剪贴板，仅显示这一次', 'success');
      } catch {
        notify('Token 已创建，请手动复制保存', 'info');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建 Token 失败');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteApiToken(id);
      setTokens(prev => prev.filter(token => token.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤销 Token 失败');
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('已复制到剪贴板', 'success');
    } catch {
      notify('复制失败，请手动复制', 'warning');
    }
  };

  if (readOnly) return null;

  return (
    <section className="space-y-3">
      <div>
        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <KeyRound size={15} className="text-accent" />
          开放 API Token
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          用于脚本、监控与外部工具。只读 Token 可请求 <code className="font-mono">/api/v1/feed</code>；写入 Token 还可调用同步写接口。
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2 items-center">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 60))}
          placeholder="Token 名称（如 监控脚本）"
          aria-label="Token 名称"
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
        />
        <div className="flex items-center gap-1.5">
          {(['read', 'write'] as const).map(scope => (
            <button
              key={scope}
              type="button"
              onClick={() => toggleScope(scope)}
              aria-pressed={scopes.includes(scope)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                scopes.includes(scope)
                  ? 'bg-accent/10 border-accent/40 text-accent'
                  : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              {scope === 'read' ? '只读' : '写入'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={creating}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-50 transition-colors"
        >
          {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
          {creating ? '创建中…' : '创建 Token'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {newToken && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40">
          <input
            readOnly
            value={newToken}
            aria-label="新创建的 API Token"
            className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-amber-700 dark:text-amber-300 outline-none"
          />
          <button
            type="button"
            onClick={() => void copyText(newToken)}
            className="shrink-0 p-1.5 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40"
            aria-label="复制 API Token"
          >
            <Copy size={13} />
          </button>
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          Feed 地址：<code className="font-mono">{window.location.origin}/api/v1/feed</code>
        </span>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-accent transition-colors"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>
      {tokens.length > 0 && (
        <ul className="space-y-1.5">
          {tokens.map(token => (
            <li key={token.id} className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
              <div className="flex-1 min-w-0">
                <div className="text-xs text-slate-700 dark:text-slate-200 truncate">
                  {token.name} <span className="text-slate-400 dark:text-slate-500 font-mono">· {token.prefix}…</span>
                </div>
                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                  {token.scopes.map(scope => (scope === 'read' ? '只读' : '写入')).join(' / ')} · 创建于 {formatDateTime(token.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(token.id)}
                aria-label={`撤销 Token ${token.name}`}
                className="p-1.5 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default ExtensionsTab;
