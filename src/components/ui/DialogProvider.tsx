import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { AlertTriangle, Info } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';
export type ConfirmVariant = 'default' | 'danger';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  actionLabel?: string;
  onAction?: () => void;
}

export interface NotifyOptions {
  actionLabel?: string;
  onAction?: () => void;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmVariant;
}

interface ConfirmState {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export interface DialogContextValue {
  notify: (message: string, variant?: ToastVariant, options?: NotifyOptions) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const DialogContext = createContext<DialogContextValue | null>(null);

const useDocumentTheme = (): 'light' | 'dark' => {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') return 'light';
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => {
      setTheme(root.classList.contains('dark') ? 'dark' : 'light');
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return theme;
};

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useI18n();
  const toasterTheme = useDocumentTheme();
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const handleResolveRef = React.useRef<(value: boolean) => void>(() => {});
  const confirmDialogRef = useFocusTrap<HTMLDivElement>(Boolean(confirmState), () => handleResolveRef.current(false));

  const notify = useCallback((message: string, variant: ToastVariant = 'info', options?: NotifyOptions) => {
    const toastOptions = {
      duration: options?.onAction ? 6500 : 2800,
      action: options?.actionLabel && options?.onAction
        ? {
            label: options.actionLabel,
            onClick: () => {
              options.onAction?.();
            },
          }
        : undefined,
    };

    if (variant === 'success') {
      toast.success(message, toastOptions);
    } else if (variant === 'warning') {
      toast.warning(message, toastOptions);
    } else if (variant === 'error') {
      toast.error(message, toastOptions);
    } else {
      toast.info(message, toastOptions);
    }
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const handleResolve = useCallback((value: boolean) => {
    if (!confirmState) return;
    confirmState.resolve(value);
    setConfirmState(null);
  }, [confirmState]);
  handleResolveRef.current = handleResolve;

  const contextValue = useMemo(() => ({ notify, confirm }), [notify, confirm]);

  return (
    <DialogContext.Provider value={contextValue}>
      {children}

      {/* Sonner Global Toaster */}
      <Toaster
        theme={toasterTheme}
        position="top-right"
        richColors
        closeButton
        visibleToasts={4}
        containerAriaLabel={t('dialog.notificationsAria')}
        toastOptions={{
          classNames: {
            toast: '!rounded-2xl !shadow-lg !backdrop-blur-md !border !border-slate-200/70 dark:!border-slate-700/70',
            title: '!text-sm !font-medium !whitespace-pre-line',
            actionButton: '!rounded-lg !text-xs !font-semibold !px-2.5 !py-1',
            closeButton: '!border-slate-200/80 dark:!border-slate-700/80',
          },
        }}
      />

      {/* Confirm Dialog */}
      {confirmState && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div
            ref={confirmDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ynav-confirm-title"
            tabIndex={-1}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden outline-none"
          >
            <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800/50">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center ${confirmState.options.variant === 'danger'
                  ? 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400'
                  : 'bg-accent/10 text-accent'
                  }`}
                >
                  {confirmState.options.variant === 'danger' ? <AlertTriangle size={18} /> : <Info size={18} />}
                </div>
                <div className="flex-1">
                  <h3 id="ynav-confirm-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {confirmState.options.title || t('dialog.confirmDefaultTitle')}
                  </h3>
                </div>
              </div>
            </div>

            <div className="max-h-[50dvh] overflow-y-auto px-6 py-5 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {confirmState.options.message}
            </div>

            <div className="px-6 pb-6 flex items-center justify-end gap-2">
              <button
                onClick={() => handleResolve(false)}
                data-autofocus
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {confirmState.options.cancelText || t('common.cancel')}
              </button>
              <button
                onClick={() => handleResolve(true)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold text-white transition-colors shadow-sm ${confirmState.options.variant === 'danger'
                  ? 'bg-red-500 hover:bg-red-600'
                  : 'bg-accent hover:bg-accent/90'
                  }`}
              >
                {confirmState.options.confirmText || t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
};

export const useDialog = () => {
  const context = useContext(DialogContext);
  if (!context) {
    throw new Error('useDialog must be used within DialogProvider');
  }
  return context;
};
