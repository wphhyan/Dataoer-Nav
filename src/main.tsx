import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ui/ErrorBoundary';
import AppUpdateBanner from './components/ui/AppUpdateBanner';
import { DialogProvider } from './components/ui/DialogProvider';
import { detectInitialLanguage, ensureLanguageLoaded, setLanguage, translate } from './i18n';
import { installVitePreloadErrorHandler } from './utils/chunkRecovery';
import { bindServiceWorkerUpdates } from './utils/appUpdate';
import './index.css';

installVitePreloadErrorHandler();

const SharedView = lazy(() => import('./components/SharedView'));

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
const shareToken = new URLSearchParams(window.location.search).get('share');
const initialLanguage = detectInitialLanguage();
setLanguage(initialLanguage);

const renderApp = () => {
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        {shareToken ? (
          <Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 text-sm">
                {translate('shared.loading', initialLanguage)}
              </div>
            }
          >
            <SharedView token={shareToken} />
          </Suspense>
        ) : (
          <DialogProvider>
            <App />
          </DialogProvider>
        )}
        <AppUpdateBanner />
      </ErrorBoundary>
    </React.StrictMode>
  );
};

if (initialLanguage === 'en') {
  ensureLanguageLoaded('en').finally(renderApp);
} else {
  renderApp();
}

if (
  'serviceWorker' in navigator
  && window.location.protocol === 'https:'
  && window.location.hostname !== 'localhost'
  && window.location.hostname !== '127.0.0.1'
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then((registration) => {
        bindServiceWorkerUpdates(registration);
      })
      .catch((error) => {
        console.warn('Service worker registration failed:', error);
      });
  });
}
