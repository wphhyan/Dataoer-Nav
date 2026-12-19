import type { LucideIcon } from 'lucide-react';

export type { LucideIcon };

const normalizeName = (name: string): string => name.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

const toPascalCase = (kebabName: string): string => {
    return kebabName
        .split('-')
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join('');
};

type IconLoader = () => Promise<unknown>;

let dynamicMapPromise: Promise<{ byKey: Record<string, IconLoader>; byNormalized: Record<string, string> }> | null = null;

/**
 * 懒加载 lucide 的单图标动态导入表（gzip 约 51KB），不会拉起完整的 863KB 图标库。
 * 每个图标对应一个独立的小 chunk，只在真正用到该图标时才下载。
 */
const loadDynamicIconMap = () => {
    if (!dynamicMapPromise) {
        dynamicMapPromise = import('lucide-react/dynamicIconImports')
            .then((mod) => {
                const byKey = (mod.default || {}) as Record<string, IconLoader>;
                const byNormalized: Record<string, string> = {};
                for (const key of Object.keys(byKey)) {
                    const normalized = normalizeName(key);
                    if (!(normalized in byNormalized)) byNormalized[normalized] = key;
                }
                return { byKey, byNormalized };
            });
    }
    return dynamicMapPromise;
};

/**
 * 把用户输入的图标名（PascalCase / kebab-case / 小写）解析为 lucide 的标准 PascalCase 名称。
 * 找不到时返回 null。只解析名称，不加载图标组件代码。
 */
export const resolveLucideIconName = async (name: string): Promise<string | null> => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { byKey, byNormalized } = await loadDynamicIconMap();
    const key = byNormalized[normalizeName(trimmed)];
    if (!key || !byKey[key]) return null;
    return toPascalCase(key);
};

/**
 * 按图标名只加载单个 lucide 图标组件。名称不存在或加载失败时返回 null。
 */
export const loadLucideIcon = async (name: string): Promise<LucideIcon | null> => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { byKey, byNormalized } = await loadDynamicIconMap();
    const key = byNormalized[normalizeName(trimmed)];
    const loader = key ? byKey[key] : undefined;
    if (!loader) return null;
    try {
        const mod = await loader();
        const candidate = (mod as { default?: unknown })?.default;
        if (candidate && (typeof candidate === 'function' || (typeof candidate === 'object' && candidate !== null && '$$typeof' in candidate))) {
            return candidate as LucideIcon;
        }
        return null;
    } catch {
        return null;
    }
};
