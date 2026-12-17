import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import SharedView from './components/SharedView';
import ErrorBoundary from './components/ui/ErrorBoundary';
import { DialogProvider } from './components/ui/DialogProvider';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
const shareToken = new URLSearchParams(window.location.search).get('share');
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      {shareToken ? (
        <SharedView token={shareToken} />
      ) : (
        <DialogProvider>
          <App />
        </DialogProvider>
      )}
    </ErrorBoundary>
  </React.StrictMode>
);

if (
  'serviceWorker' in navigator
  && window.location.protocol === 'https:'
  && window.location.hostname !== 'localhost'
  && window.location.hostname !== '127.0.0.1'
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Service worker registration failed:', error);
    });
  });
}
