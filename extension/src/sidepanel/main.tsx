import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getSettings } from '../shared/storage';
import {
  applyDocumentTheme,
  getSystemPrefersDark,
  readCachedThemeMode,
  resolveTheme,
  writeCachedThemeMode,
} from '../shared/theme';
import './index.css';
import App from './App';

// Apply cached or system theme synchronously before first paint to prevent flash.
applyDocumentTheme(resolveTheme(readCachedThemeMode() ?? 'system', getSystemPrefersDark()));

async function bootstrap() {
  try {
    const settings = await getSettings();
    const themeMode = settings.theme ?? 'system';
    writeCachedThemeMode(themeMode);
    applyDocumentTheme(resolveTheme(themeMode, getSystemPrefersDark()));
  } catch {
    // Keep synchronous theme if chrome.storage is unavailable
  }

  const rootEl = document.getElementById('root');
  if (rootEl) {
    createRoot(rootEl).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
}

void bootstrap();
