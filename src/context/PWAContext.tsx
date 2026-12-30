import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface PWAContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  updateAvailable: boolean;
  offlineReady: boolean;
  checkingUpdate: boolean;
  lastCheckedAt: Date | null;
  modalOpen: boolean;
  openDownloadModal: () => void;
  closeDownloadModal: () => void;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  applyUpdate: () => void;
  checkForUpdates: () => Promise<boolean>;
}

const PWAContext = createContext<PWAContextValue | null>(null);

declare global {
  interface Window {
    __arogyaUpdateSW?: (reloadPage?: boolean) => Promise<void>;
    __arogyaSWRegistration?: ServiceWorkerRegistration;
  }
}

export const PWAProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isStandaloneMedia = window.matchMedia?.('(display-mode: standalone)').matches;
    const isIOSStandalone = Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
    return Boolean(isStandaloneMedia || isIOSStandalone);
  });
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const isIOS = /iphone|ipad|ipod/.test(ua) && !/windows/.test(ua);
  const isAndroid = /android/.test(ua);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      window.dispatchEvent(
        new CustomEvent('arogya_toast', {
          detail: { message: 'Arogya Sahayak installed! Updates now sync automatically.', type: 'success' },
        })
      );
    };

    const handleUpdateAvailable = () => {
      setUpdateAvailable(true);
    };

    const handleOfflineReady = () => {
      setOfflineReady(true);
    };

    const displayMedia = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) setIsInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('arogya_sw_update_available', handleUpdateAvailable);
    window.addEventListener('arogya_sw_offline_ready', handleOfflineReady);
    displayMedia?.addEventListener?.('change', handleDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('arogya_sw_update_available', handleUpdateAvailable);
      window.removeEventListener('arogya_sw_offline_ready', handleOfflineReady);
      displayMedia?.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) {
      setModalOpen(true);
      return 'unavailable';
    }
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        setModalOpen(false);
      }
      return outcome;
    } catch {
      setModalOpen(true);
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const applyUpdate = useCallback(() => {
    if (window.__arogyaUpdateSW) {
      void window.__arogyaUpdateSW(true);
    } else {
      window.location.reload();
    }
  }, []);

  const checkForUpdates = useCallback(async (): Promise<boolean> => {
    if (!navigator.onLine) return false;
    setCheckingUpdate(true);
    try {
      const reg = window.__arogyaSWRegistration || (await navigator.serviceWorker?.getRegistration());
      if (reg) {
        await reg.update();
        setLastCheckedAt(new Date());
        if (reg.waiting || reg.installing) {
          setUpdateAvailable(true);
          return true;
        }
      }
      setLastCheckedAt(new Date());
      return false;
    } catch {
      return false;
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  return (
    <PWAContext.Provider
      value={{
        canInstall: Boolean(deferredPrompt),
        isInstalled,
        isIOS,
        isAndroid,
        updateAvailable,
        offlineReady,
        checkingUpdate,
        lastCheckedAt,
        modalOpen,
        openDownloadModal: () => setModalOpen(true),
        closeDownloadModal: () => setModalOpen(false),
        promptInstall,
        applyUpdate,
        checkForUpdates,
      }}
    >
      {children}
    </PWAContext.Provider>
  );
};

export function usePWA(): PWAContextValue {
  const ctx = useContext(PWAContext);
  if (!ctx) {
    throw new Error('usePWA must be used inside PWAProvider');
  }
  return ctx;
}
