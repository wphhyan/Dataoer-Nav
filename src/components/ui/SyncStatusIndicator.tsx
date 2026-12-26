/**
 * SyncStatusIndicator - 同步状态指示器
 * 
 * 仅在状态变化时显示，同步成功后自动消失
 */

import React, { useState, useEffect, useRef } from 'react';
import { Cloud, CloudOff, RefreshCw, Check, AlertCircle, CloudUpload } from 'lucide-react';
import { SyncStatus } from '../../types';
import { useI18n } from '../../i18n';

interface SyncStatusIndicatorProps {
    status: SyncStatus;
    lastSyncTime: number | null;
    errorMessage?: string | null;
    onManualSync?: () => void;
    onManualPull?: () => void;
    className?: string;
}

// 自动隐藏延迟 (毫秒)
const AUTO_HIDE_DELAY = 2500;

const SyncStatusIndicator: React.FC<SyncStatusIndicatorProps> = ({
    status,
    lastSyncTime,
    errorMessage = null,
    onManualSync,
    onManualPull,
    className = ''
}) => {
    const { t } = useI18n();
    const [visible, setVisible] = useState(false);
    const [isExiting, setIsExiting] = useState(false);
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const prevStatus = useRef<SyncStatus>(status);

    // 清除定时器
    const clearHideTimer = () => {
        if (hideTimer.current) {
            clearTimeout(hideTimer.current);
            hideTimer.current = null;
        }
        if (exitTimer.current) {
            clearTimeout(exitTimer.current);
            exitTimer.current = null;
        }
    };

    // 开始隐藏动画
    const startHide = () => {
        if (exitTimer.current) {
            clearTimeout(exitTimer.current);
        }
        setIsExiting(true);
        exitTimer.current = setTimeout(() => {
            exitTimer.current = null;
            setVisible(false);
            setIsExiting(false);
        }, 300); // 动画持续时间
    };

    // 安排自动隐藏
    const scheduleHide = () => {
        clearHideTimer();
        hideTimer.current = setTimeout(startHide, AUTO_HIDE_DELAY);
    };

    // 监听状态变化
    useEffect(() => {
        // idle 状态不显示，但必须同步 prevStatus 以便下次切到 synced 能正常弹出
        if (status === 'idle') {
            prevStatus.current = 'idle';
            if (hideTimer.current) {
                clearTimeout(hideTimer.current);
                hideTimer.current = null;
            }
            if (visible) startHide();
            return;
        }

        // 状态发生变化时显示
        if (status !== prevStatus.current) {
            prevStatus.current = status;
            setVisible(true);
            setIsExiting(false);
            clearHideTimer();

            // synced 状态自动隐藏
            if (status === 'synced') {
                scheduleHide();
            }
        }
    }, [status, visible]);

    // 清理
    useEffect(() => {
        return () => clearHideTimer();
    }, []);

    const getStatusConfig = () => {
        switch (status) {
            case 'synced':
                return {
                    icon: Check,
                    color: 'text-green-500',
                    bgColor: 'bg-green-500/10 dark:bg-green-500/20',
                    borderColor: 'border-green-500/30',
                    label: t('syncIndicator.synced'),
                    animate: false
                };
            case 'syncing':
                return {
                    icon: RefreshCw,
                    color: 'text-blue-500',
                    bgColor: 'bg-blue-500/10 dark:bg-blue-500/20',
                    borderColor: 'border-blue-500/30',
                    label: t('syncIndicator.syncing'),
                    animate: true
                };
            case 'pending':
                return {
                    icon: CloudUpload,
                    color: 'text-orange-500',
                    bgColor: 'bg-orange-500/10 dark:bg-orange-500/20',
                    borderColor: 'border-orange-500/30',
                    label: t('syncIndicator.pending'),
                    animate: false
                };
            case 'error':
                return {
                    icon: AlertCircle,
                    color: 'text-red-500',
                    bgColor: 'bg-red-500/10 dark:bg-red-500/20',
                    borderColor: 'border-red-500/30',
                    label: t('syncIndicator.error'),
                    animate: false
                };
            case 'conflict':
                return {
                    icon: CloudOff,
                    color: 'text-amber-500',
                    bgColor: 'bg-amber-500/10 dark:bg-amber-500/20',
                    borderColor: 'border-amber-500/30',
                    label: t('syncIndicator.conflict'),
                    animate: false
                };
            default:
                return {
                    icon: Cloud,
                    color: 'text-slate-400',
                    bgColor: 'bg-slate-400/10',
                    borderColor: 'border-slate-400/30',
                    label: t('syncIndicator.idle'),
                    animate: false
                };
        }
    };

    // Keep a refresh action available in the mobile dock.
    if (!visible) return <button className="mobile-refresh" type="button" aria-label={t('syncIndicator.refreshTitle')} onClick={onManualPull}><RefreshCw size={17}/></button>;

    const config = getStatusConfig();
    const Icon = config.icon;

    // 点击处理
    const handleClick = () => {
        if (status === 'error') {
            onManualSync?.();
        } else {
            onManualPull?.();
        }
    };

    return (
        <button
            onClick={handleClick}
            className={`
        flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
        bg-white dark:bg-slate-900 ${config.borderColor} border
        shadow-lg transition-opacity duration-200
        ${isExiting ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'}
        ${className}
      `}
            aria-label={config.label + (status === 'error' && errorMessage ? ' ' + errorMessage : '')}
            disabled={status === 'syncing'}
            title={status === 'error'
                ? t('syncIndicator.retryTitle', { message: errorMessage || t('syncIndicator.error') })
                : t('syncIndicator.refreshTitle')}
        >
            <Icon
                className={`w-4 h-4 ${config.color} ${config.animate ? 'animate-spin' : ''}`}
            />
            <span className="flex flex-col items-start min-w-0 text-left">
                <span className={config.color}>{config.label}</span>
                {status === 'error' && errorMessage && (
                    <span className="max-w-[220px] truncate text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        {errorMessage}
                    </span>
                )}
            </span>
        </button>
    );
};

export default SyncStatusIndicator;

