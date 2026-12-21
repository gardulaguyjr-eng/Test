import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PosController } from './core/controller.js';
import { openIdbStore } from './core/kv.js';
import { App } from './ui/App.js';
import './styles.css';

const store = await openIdbStore();
const controller = new PosController(store, { appVersion: import.meta.env.VITE_APP_VERSION ?? '0.1.0' });
await controller.start();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App controller={controller} />
  </StrictMode>,
);
// App-Hülle für Neuladen bei kurzem Bridge-Neustart (nur in sicherem Kontext verfügbar)
if ('serviceWorker' in navigator && window.isSecureContext) void navigator.serviceWorker.register('/sw.js');
