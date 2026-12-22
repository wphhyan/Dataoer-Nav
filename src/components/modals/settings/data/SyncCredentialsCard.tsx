import React, { useState } from 'react';
import { Cloud, Lock, Eye, EyeOff } from 'lucide-react';
import { useI18n } from '../../../../i18n';

interface SyncCredentialsCardProps {
    password: string;
    viewPassword: string;
    sessionOnly: boolean;
    onPasswordChange: (value: string) => void;
    onViewPasswordChange: (value: string) => void;
    onSessionOnlyChange: (enabled: boolean) => void;
}

const SyncCredentialsCard: React.FC<SyncCredentialsCardProps> = ({
    password,
    viewPassword,
    sessionOnly,
    onPasswordChange,
    onViewPasswordChange,
    onSessionOnlyChange
}) => {
    const { t } = useI18n();
    const [showPassword, setShowPassword] = useState(false);
    const [showViewPassword, setShowViewPassword] = useState(false);

    return (
        <div className="mb-4 p-4 rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
            <div className="flex items-center gap-3">
                <Cloud className="w-5 h-5 text-green-600 dark:text-green-400" />
                <div className="flex-1">
                    <div className="font-medium text-green-700 dark:text-green-300">{t('settings.data.syncTitle')}</div>
                    <div className="text-xs text-green-600 dark:text-green-400 mt-0.5">
                        {t('settings.data.syncHint')}
                    </div>
                </div>
            </div>

            {/* API Password Input */}
            <div className="mt-4 pt-4 border-t border-green-200 dark:border-green-800/50">
                <label className="block text-xs font-bold text-green-800 dark:text-green-200 mb-2 flex items-center gap-1.5">
                    <Lock size={12} />
                    {t('settings.data.syncPassword')}
                </label>
                <div className="relative">
                    <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => onPasswordChange(e.target.value)}
                        placeholder={t('settings.data.syncPasswordPlaceholder')}
                        className="w-full pl-3 pr-10 py-2 bg-white dark:bg-slate-900 border border-green-200 dark:border-green-800 rounded-lg text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-green-500/20 focus:border-green-500 transition-all"
                    />
                    <button
                        type="button"
                        onClick={() => setShowPassword(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                    >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                </div>
                <p className="text-[10px] text-green-600/80 dark:text-green-400/80 mt-1.5 leading-relaxed">
                    {t('settings.data.syncPasswordHelpPrefix')}<code>SYNC_PASSWORD</code>{t('settings.data.syncPasswordHelpMiddle')}
                </p>
            </div>

            {/* View Password Input (reveal hidden links/categories in webmaster mode) */}
            <div className="mt-3 pt-3 border-t border-green-200/70 dark:border-green-800/40">
                <label className="block text-xs font-bold text-green-800 dark:text-green-200 mb-2 flex items-center gap-1.5">
                    <EyeOff size={12} />
                    {t('settings.data.viewPassword')}
                </label>
                <div className="relative">
                    <input
                        type={showViewPassword ? 'text' : 'password'}
                        value={viewPassword}
                        onChange={(e) => onViewPasswordChange(e.target.value)}
                        placeholder={t('settings.data.viewPasswordPlaceholder')}
                        className="w-full pl-3 pr-10 py-2 bg-white dark:bg-slate-900 border border-green-200 dark:border-green-800 rounded-lg text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-green-500/20 focus:border-green-500 transition-all"
                    />
                    <button
                        type="button"
                        onClick={() => setShowViewPassword(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                    >
                        {showViewPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                </div>
                <p className="text-[10px] text-green-600/80 dark:text-green-400/80 mt-1.5 leading-relaxed">
                    {t('settings.data.viewPasswordHelpPrefix')}<code>VIEW_PASSWORD</code>{t('settings.data.viewPasswordHelpSuffix')}
                </p>
            </div>

            <div className="mt-3 pt-3 border-t border-green-200/70 dark:border-green-800/40">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={sessionOnly}
                        onChange={(e) => onSessionOnlyChange(e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-green-300 dark:border-green-700 text-accent focus:ring-accent/30"
                    />
                    <span className="flex-1 min-w-0">
                        <span className="block text-xs font-medium text-green-800 dark:text-green-200">
                            {t('settings.data.sessionOnlyCredentials')}
                        </span>
                        <span className="block text-[10px] text-green-600/80 dark:text-green-400/80 mt-0.5 leading-relaxed">
                            {t('settings.data.sessionOnlyCredentialsHint')}
                        </span>
                    </span>
                </label>
            </div>
        </div>
    );
};

export default SyncCredentialsCard;
