import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import { ErrorBoundary } from './ui/components/ErrorBoundary.js';
import './index.css';
import { loadAssetManifest } from './assets/factorio-icons.js';
import { browserStore } from './core/board-store.js';
import { restorePacks } from './core/mods/store.js';
import './plugins/index.js';

loadAssetManifest().finally(() => {
  // what was imported from mods comes back before any board is opened, so that its entities are known
  restorePacks(browserStore());
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
});
