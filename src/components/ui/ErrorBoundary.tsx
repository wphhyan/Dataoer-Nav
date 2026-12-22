import React from 'react';
import { AlertTriangle, Copy, RefreshCw, Download } from 'lucide-react';
import { translate } from '../../i18n';
import { attemptChunkErrorReload, isChunkLoadError } from '../../utils/chunkRecovery';
import {
  AI_CONFIG_KEY,
  PRIVACY_PASSWORD_KEY,
  PRIVACY_SESSION_UNLOCKED_KEY,
  PRIVATE_VAULT_KEY,
  SYNC_OUTBOX_KEY,
  VIEW_PASSWORD_KEY,
  WEBMASTER_UNLOCKED_KEY,
  SYNC_PASSWORD_KEY,
} from '../../utils/constants';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
  copied: boolean;
}

const collectLocalData = (): string => {
  const sensitiveKeys = new Set([
    AI_CONFIG_KEY,
    SYNC_PASSWORD_KEY,
    VIEW_PASSWORD_KEY,
    PRIVACY_PASSWORD_KEY,
    PRIVATE_VAULT_KEY,
    PRIVACY_SESSION_UNLOCKED_KEY,
    WEBMASTER_UNLOCKED_KEY,
    SYNC_OUTBOX_KEY,
  ]);
  const snapshot: Record<string, string | null> = {};
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key) continue;
      if (key.startsWith('ynav_') || key === 'theme') {
        snapshot[key] = sensitiveKeys.has(key) ? '[redacted]' : localStorage.getItem(key);
      }
    }
  } catch {
    return '{}';
  }
  return JSON.stringify(snapshot, null, 2);
};

const ReactComponent = React.Component as unknown as {
  new (): {
    props: { children: React.ReactNode };
    state: ErrorBoundaryState;
    setState(
      state: Partial<ErrorBoundaryState> | ((previous: ErrorBoundaryState) => Partial<ErrorBoundaryState>)
    ): void;
  };
};

class ErrorBoundary extends ReactComponent {
  state: ErrorBoundaryState = { hasError: false, message: '', isChunkError: false, copied: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
      isChunkError: isChunkLoadError(error),
      copied: false
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info);
    if (isChunkLoadError(error)) {
      attemptChunkErrorReload();
    }
  }

  private handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(collectLocalData());
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      this.setState({ copied: false });
    }
  };

  private handleDownload = () => {
    const blob = new Blob([collectLocalData()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `dataoer-nav-local-${Date.now()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-900/20 text-rose-500 flex items-center justify-center">
            <AlertTriangle size={22} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-800 dark:text-slate-100">{translate('errorBoundary.title')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 break-words">
              {this.state.isChunkError
                ? translate('errorBoundary.chunkLoadHint')
                : (this.state.message || translate('errorBoundary.unknownError'))}
            </p>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {translate('errorBoundary.backupHint')}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <Copy size={14} />
              {this.state.copied ? translate('common.copied') : translate('errorBoundary.copyLocalData')}
            </button>
            <button
              type="button"
              onClick={this.handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <Download size={14} />
              {translate('errorBoundary.downloadBackup')}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-accent text-white hover:bg-accent/90 ml-auto"
            >
              <RefreshCw size={14} />
              {translate('errorBoundary.reload')}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
