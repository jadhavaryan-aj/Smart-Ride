import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './index.css';
import './i18n';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppProviders } from './app/providers';
import { initTextSize } from './lib/textSize';
import { createApi } from './services';

initTextSize(); // apply the member's chosen text size before anything is drawn

/** Offline support: installs the service worker in production builds only (never during development or tests). */
function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
}

async function bootstrap() {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root element');
  const api = await createApi();
  createRoot(root).render(
    <StrictMode>
      <AppProviders api={api}>
        <App />
      </AppProviders>
    </StrictMode>,
  );
}

void bootstrap();
registerServiceWorker();
