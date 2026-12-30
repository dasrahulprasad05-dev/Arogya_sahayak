import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { registerSW } from 'virtual:pwa-register'

// Prevent duplicate reload loops when a new service worker takes control
let refreshing = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

// Register PWA service worker with instant auto-update activation
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new Event('arogya_sw_update_available'));
    // Automatically activate updated service worker so installed apps stay synced
    updateSW(true);
  },
  onOfflineReady() {
    window.dispatchEvent(new Event('arogya_sw_offline_ready'));
  },
  onRegisteredSW(_swUrl, r) {
    if (!r) return;
    window.__arogyaSWRegistration = r;

    const triggerCheck = async () => {
      if (r.installing || !navigator.onLine) return;
      try {
        await r.update();
      } catch {
        // Ignore transient network errors
      }
    };

    // Check for updates every 5 minutes
    setInterval(triggerCheck, 5 * 60 * 1000);

    // Check immediately whenever user returns to the app or reconnects
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void triggerCheck();
      }
    });
    window.addEventListener('online', () => {
      void triggerCheck();
    });
  }
});

window.__arogyaUpdateSW = updateSW;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
