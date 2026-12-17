import React, { useState } from 'react';
import { Cloud, Lock, Eye, EyeOff } from 'lucide-react';

interface SyncCredentialsCardProps {
    password: string;
    viewPassword: string;
    onPasswordChange: (value: string) => void;
    onViewPasswordChange: (value: string) => void;
}

const SyncCredentialsCard: React.FC<SyncCredentialsCardProps> = ({
    password,
    viewPassword,
    onPasswordChange,
    onViewPasswordChange
}) => {
    const [showPassword, setShowPassword] = useState(false);
    const [showViewPassword, setShowViewPassword] = useState(false);

    return (
        <div className="mb-4 p-4 rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
            <div className="flex items-center gap-3">
                <Cloud className="w-5 h-5 text-green-600 dark:text-green-400" />
                <div className="flex-1">
                    <div className="font-medium text-green-700 dark:text-green-300">云端同步</div>
                    <div className="text-xs text-green-600 dark:text-green-400 mt-0.5">
                        数据变更会自动同步到 Cloudflare KV；线上写入需要配置同步密码
                    </div>
                </div>
            </div>

            {/* API Password Input */}
            <div className="mt-4 pt-4 border-t border-green-200 dark:border-green-800/50">
                <label className="block text-xs font-bold text-green-800 dark:text-green-200 mb-2 flex items-center gap-1.5">
                    <Lock size={12} />
                    同步密码 (线上必填)
                </label>
                <div className="relative">
                    <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => onPasswordChange(e.target.value)}
                        placeholder="输入与 Worker Secret 相同的密码"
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
                    线上部署必须在 Cloudflare Workers 后台设置 <code>SYNC_PASSWORD</code> Secret，并在此处输入相同密码；未配置时线上写入与同步会被拒绝（仅 localhost 本地开发可免密码写入）。
                </p>
            </div>

            {/* View Password Input (reveal hidden links/categories in webmaster mode) */}
            <div className="mt-3 pt-3 border-t border-green-200/70 dark:border-green-800/40">
                <label className="block text-xs font-bold text-green-800 dark:text-green-200 mb-2 flex items-center gap-1.5">
                    <EyeOff size={12} />
                    隐藏内容密码 (可选)
                </label>
                <div className="relative">
                    <input
                        type={showViewPassword ? 'text' : 'password'}
                        value={viewPassword}
                        onChange={(e) => onViewPasswordChange(e.target.value)}
                        placeholder="未设置密码"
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
                    站长模式下可用于“只读解锁隐藏内容”。在 Cloudflare 后台设置 <code>VIEW_PASSWORD</code> 环境变量后生效。
                </p>
            </div>
        </div>
    );
};

export default SyncCredentialsCard;
