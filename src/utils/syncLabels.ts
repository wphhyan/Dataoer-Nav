import type { useI18n } from '../i18n';

export function syncLabels({ language, t }: ReturnType<typeof useI18n>) {
    const locale = language === 'en' ? 'en-US' : 'zh-CN';

    const formatTime = (timestamp?: number) => {
        if (!timestamp) return t('syncConflict.unknownTime');
        return new Date(timestamp).toLocaleString(locale, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const formatDeviceLabel = (deviceId?: string) => {
        if (!deviceId) return t('syncConflict.unknownDevice');
        const parts = deviceId.split('_');
        if (parts.length >= 3 && parts[0] === 'device') {
            const timestamp = Number(parts[1]);
            if (!Number.isNaN(timestamp)) {
                return t('syncConflict.device', {
                    time: new Date(timestamp).toLocaleString(locale, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    })
                });
            }
        }
        return deviceId;
    };
    return { formatTime, formatDeviceLabel };
}
