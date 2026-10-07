import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppProviders } from './app/providers';
import { createApi } from './services';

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
