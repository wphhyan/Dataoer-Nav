import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n';

interface UnlockScreenProps {
    siteTitle: string;
    passwordConfigured: boolean | null;
    onUnlock: (password: string) => Promise<{ ok: boolean; error?: string }>;
}

const UnlockScreen: React.FC<UnlockScreenProps> = ({ siteTitle, passwordConfigured, onUnlock }) => {
    const { t } = useI18n();
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (isSubmitting) return;
        if (!password.trim()) {
            setError(t('cloudSync.authRequired'));
            return;
        }
        setIsSubmitting(true);
        setError(null);
        try {
            const result = await onUnlock(password);
            if (!result.ok) {
                setError(result.error || t('unlock.failed'));
            }
        } catch {
            setError(t('unlock.networkError'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center px-4 py-10 bg-[#f8fafc] dark:bg-[#0b1120] text-slate-900 dark:text-slate-100">
            <div className="w-full max-w-md">
                <div className="rounded-3xl border border-slate-200/70 dark:border-white/10 bg-white dark:bg-slate-900/90 shadow-xl shadow-slate-200/60 dark:shadow-none p-7 sm:p-9">
                    <div className="flex items-center gap-3 mb-7">
                        <div className="w-11 h-11 rounded-2xl bg-accent/10 text-accent flex items-center justify-center">
                            <Lock size={20} />
                        </div>
                        <div className="min-w-0">
                            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Dataoer Nav</div>
                            <div className="truncate text-sm font-medium text-slate-600 dark:text-slate-300">{siteTitle}</div>
                        </div>
                    </div>

                    <h1 className="text-2xl font-bold tracking-tight">{t('unlock.title')}</h1>
                    <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                        {t('unlock.description')}
                    </p>

                    {passwordConfigured === false ? (
                        <div className="mt-6 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200 flex gap-3">
                            <ShieldAlert size={18} className="shrink-0 mt-0.5" />
                            <div>
                                <div className="font-semibold">{t('unlock.notConfiguredTitle')}</div>
                                <p className="mt-1 text-xs leading-relaxed">{t('unlock.notConfiguredDescription')}</p>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                            <div>
                                <label htmlFor="unlock-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                                    {t('unlock.passwordLabel')}
                                </label>
                                <div className="relative">
                                    <input
                                        id="unlock-password"
                                        type={showPassword ? 'text' : 'password'}
                                        value={password}
                                        onChange={(e) => {
                                            setPassword(e.target.value);
                                            if (error) setError(null);
                                        }}
                                        autoFocus
                                        autoComplete="current-password"
                                        placeholder={t('unlock.passwordPlaceholder')}
                                        className="w-full pl-4 pr-11 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent transition-colors"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(prev => !prev)}
                                        aria-label={showPassword ? t('unlock.hidePassword') : t('unlock.showPassword')}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                                    >
                                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                            </div>
                            {error && (
                                <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>
                            )}
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full flex items-center justify-center gap-2 bg-accent text-white font-semibold py-3 px-4 rounded-xl hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed text-sm"
                            >
                                {isSubmitting ? t('unlock.submitting') : t('unlock.submit')}
                                {!isSubmitting && <ArrowRight size={16} />}
                            </button>
                        </form>
                    )}
                </div>
                <p className="mt-5 text-center text-xs text-slate-400 dark:text-slate-500">
                    {t('unlock.passwordPrivacy')}
                </p>
            </div>
        </div>
    );
};

export default UnlockScreen;
