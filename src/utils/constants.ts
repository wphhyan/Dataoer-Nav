import { generateId } from './id';
import { safeGetJsonStorage, safeGetStorage, safeSetJsonStorage, safeSetStorage } from './storage';

// Local Storage Keys
export const LOCAL_STORAGE_KEY = 'ynav_data_cache_v2';
export const AI_CONFIG_KEY = 'ynav_ai_config';
export const SEARCH_CONFIG_KEY = 'ynav_search_config';
export const FAVICON_CACHE_KEY = 'ynav_favicon_cache';
export const SITE_SETTINGS_KEY = 'ynav_site_settings';
export const THEME_KEY = 'theme';

// Sync System Keys
export const DEVICE_ID_KEY = 'ynav_device_id';
export const DEVICE_INFO_KEY = 'ynav_device_info';
export const SYNC_META_KEY = 'ynav_sync_meta';
export const SYNC_PASSWORD_KEY = 'ynav_sync_password';
export const VIEW_PASSWORD_KEY = 'ynav_view_password';
export const SESSION_ONLY_CREDENTIALS_KEY = 'ynav_session_only_credentials';
export const LAST_SYNC_KEY = 'ynav_last_sync';
export const WEBMASTER_UNLOCKED_KEY = 'ynav_webmaster_unlocked';
export const ONBOARDING_DONE_KEY = 'ynav_onboarding_done';
export const ACTIVE_WORKSPACE_KEY = 'ynav_active_workspace';
export const LAST_VISITS_KEY = 'ynav_last_visits';
export const RECENT_LINKS_KEY = 'ynav_recent_links';
export const WEATHER_CACHE_KEY = 'ynav_weather_cache';

// Privacy Vault Keys
export const PRIVATE_VAULT_KEY = 'ynav_private_vault_v1';
export const PRIVACY_PASSWORD_KEY = 'ynav_privacy_password';
export const PRIVACY_USE_SEPARATE_PASSWORD_KEY = 'ynav_privacy_use_separate_password';
export const PRIVACY_GROUP_ENABLED_KEY = 'ynav_privacy_group_enabled';
export const PRIVACY_AUTO_UNLOCK_KEY = 'ynav_privacy_auto_unlock';
export const PRIVACY_SESSION_UNLOCKED_KEY = 'ynav_privacy_session_unlocked';
export const PRIVATE_CATEGORY_ID = '__private__';

// 侧边栏：被手动折叠的父分类 id 列表（默认全部展开）
export const SIDEBAR_COLLAPSED_CATEGORIES_KEY = 'ynav_sidebar_collapsed_categories';
// 导航主界面：选中的多线路模式（auto / default / 自定义线路名）与子分类区块折叠记忆
export const ACTIVE_ROUTE_MODE_KEY = 'ynav_active_route_mode_v1';
export const SUBCATEGORY_COLLAPSED_GROUPS_KEY = 'ynav_collapsed_subgroups_v1';

// Sync Configuration
export const SYNC_DEBOUNCE_MS = 3000; // 3秒内无新操作则触发同步
export const SYNC_OUTBOX_KEY = 'ynav_sync_outbox'; // 待推送同步快照（离线/失败后持久化重试）
export const SYNC_API_ENDPOINT = '/api/v1/sync';
export const AI_PROXY_API_ENDPOINT = '/api/v1/ai-proxy';
export const SITE_META_API_ENDPOINT = '/api/v1/meta';
export const ICON_LIBRARY_API_ENDPOINT = '/api/v1/icon-library';
export const HEALTH_CHECK_API_ENDPOINT = '/api/v1/health-check';
// Sync API/Schema Versions
export const SYNC_API_VERSION = 'v1';
export const SYNC_DATA_SCHEMA_VERSION = 1;

// Brand & Repo Defaults
export const DEFAULT_SITE_TITLE = 'Dataoer Nav - 个人智能导航';
export const DEFAULT_NAV_TITLE = '大桃子';
export const FOOTER_BRAND_NAME = 'Dataoer';
export const GITHUB_REPO_URL = 'https://github.com/wphhyan/Dataoer-Nav';

// 获取浏览器信息
export const detectBrowserFromUA = (ua: string): string => {
    if (/Edg(?:A|iOS)?\//i.test(ua)) return 'Edge';
    if (/OPR\/|Opera\//i.test(ua)) return 'Opera';
    if (/CriOS\/|Chrome\//i.test(ua)) return 'Chrome';
    if (/FxiOS\/|Firefox\//i.test(ua)) return 'Firefox';
    if (/Safari\//i.test(ua)) return 'Safari';
    return 'Unknown';
};

// 获取操作系统信息（先匹配移动系统，避免 iOS/Android 命中 Mac/Linux）
export const detectOSFromUA = (ua: string, maxTouchPoints: number = 0): string => {
    if (/iPhone|iPad|iPod|iOS/i.test(ua) || (ua.includes('Mac') && maxTouchPoints > 1)) {
        return 'iOS';
    }
    if (/Android/i.test(ua)) return 'Android';
    if (ua.includes('Win')) return 'Windows';
    if (ua.includes('Mac')) return 'macOS';
    if (ua.includes('Linux')) return 'Linux';
    return 'Unknown';
};

const getBrowserInfo = (): string => (
    typeof navigator !== 'undefined' ? detectBrowserFromUA(navigator.userAgent) : 'Unknown'
);

const getOSInfo = (): string => (
    typeof navigator !== 'undefined'
        ? detectOSFromUA(navigator.userAgent, navigator.maxTouchPoints || 0)
        : 'Unknown'
);

// 设备信息接口
export interface DeviceInfo {
    id: string;
    browser: string;
    os: string;
    createdAt: number;
}

// 生成或获取设备唯一ID
export const getDeviceId = (): string => {
    let deviceId = safeGetStorage(DEVICE_ID_KEY);
    const browser = getBrowserInfo();
    const os = getOSInfo();

    if (!deviceId) {
        deviceId = `device_${generateId()}`;
        safeSetStorage(DEVICE_ID_KEY, deviceId);

        const deviceInfo: DeviceInfo = {
            id: deviceId,
            browser,
            os,
            createdAt: Date.now()
        };
        safeSetJsonStorage(DEVICE_INFO_KEY, deviceInfo);
    } else {
        const existingInfo = safeGetJsonStorage<DeviceInfo | null>(DEVICE_INFO_KEY, null);
        if (!existingInfo) {
            const deviceInfo: DeviceInfo = {
                id: deviceId,
                browser,
                os,
                createdAt: Date.now()
            };
            safeSetJsonStorage(DEVICE_INFO_KEY, deviceInfo);
        } else if (existingInfo.browser !== browser || existingInfo.os !== os) {
            const refreshedInfo: DeviceInfo = {
                ...existingInfo,
                id: existingInfo.id || deviceId,
                browser,
                os
            };
            safeSetJsonStorage(DEVICE_INFO_KEY, refreshedInfo);
        }
    }
    return deviceId;
};

// 获取设备信息
export const getDeviceInfo = (): DeviceInfo | null => {
    return safeGetJsonStorage<DeviceInfo | null>(DEVICE_INFO_KEY, null);
};

export const VISIT_COUNTS_KEY = 'ynav_visit_counts';
