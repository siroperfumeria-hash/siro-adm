import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {installCookieCsrfFetchGuard} from './utils/safeFetch';

installCookieCsrfFetchGuard();

const isElectronEnv =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' ||
    Boolean((window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron));

if (!isElectronEnv && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
