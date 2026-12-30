import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Download,
  Smartphone,
  RefreshCw,
  CheckCircle2,
  WifiOff,
  ShieldCheck,
  X,
  Share,
  PlusSquare,
  MoreVertical,
  Sparkles,
} from 'lucide-react';
import { usePWA } from '../../context/PWAContext';

const DownloadAppModal: React.FC = () => {
  const {
    modalOpen,
    closeDownloadModal,
    canInstall,
    isInstalled,
    isIOS,
    isAndroid,
    updateAvailable,
    offlineReady,
    checkingUpdate,
    lastCheckedAt,
    promptInstall,
    applyUpdate,
    checkForUpdates,
  } = usePWA();
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  const handleInstallClick = async () => {
    const result = await promptInstall();
    if (result === 'dismissed') {
      setUpdateMsg('Install cancelled — you can install anytime from this menu.');
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateMsg(null);
    const found = await checkForUpdates();
    if (found) {
      setUpdateMsg('New version found! Tap "Update Now" to refresh.');
    } else if (!navigator.onLine) {
      setUpdateMsg('You are offline. Updates will check automatically when online.');
    } else {
      setUpdateMsg('You are already on the latest version of Arogya Sahayak.');
    }
  };

  return (
    <AnimatePresence>
      {modalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={closeDownloadModal}
          className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-[#0b0d1f] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="relative p-5 pb-4 bg-gradient-to-br from-purple-600/15 via-indigo-600/10 to-cyan-500/15 border-b border-slate-200/70 dark:border-slate-800/80">
              <button
                onClick={closeDownloadModal}
                aria-label="Close download modal"
                className="absolute top-4 right-4 p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-slate-500 dark:text-slate-300 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3.5 pr-8">
                <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-lg shrink-0">
                  <img src="/pwa-192x192.png" alt="Arogya Sahayak App" className="w-10 h-10 object-contain rounded-lg" />
                </div>
                <div>
                  <h2 className="text-lg font-heading font-extrabold text-slate-900 dark:text-white leading-tight">
                    Arogya Sahayak App
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Android, iPhone &amp; Desktop • Auto-Updating PWA
                  </p>
                  <div className="mt-1.5 inline-flex items-center gap-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="w-3 h-3" />
                    {isInstalled ? 'Installed on this device' : canInstall ? 'Ready for 1-Tap Install' : 'Install via Browser'}
                  </div>
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Key benefits */}
              <div className="grid grid-cols-1 gap-2.5">
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                  <RefreshCw className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold text-slate-900 dark:text-white">Always Auto-Updated</p>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Every improvement pushed to the website automatically updates inside the app — zero manual re-downloads.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                    <WifiOff className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div className="text-[11px]">
                      <p className="font-bold text-slate-900 dark:text-white">Offline Ready</p>
                      <p className="text-slate-500 dark:text-slate-400">{offlineReady ? 'Cached & ready' : '29+ rules + scans'}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                    <ShieldCheck className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
                    <div className="text-[11px]">
                      <p className="font-bold text-slate-900 dark:text-white">Lightweight</p>
                      <p className="text-slate-500 dark:text-slate-400">Fast &amp; lag-free</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Action section */}
              {isInstalled ? (
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-3 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>You are running the installed Arogya Sahayak app!</span>
                </div>
              ) : canInstall ? (
                <button
                  onClick={handleInstallClick}
                  className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-cyan-600 hover:from-purple-500 hover:to-cyan-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-purple-500/25 transition-all active:scale-[0.98]"
                >
                  <Download className="w-4 h-4" />
                  <span>{isAndroid ? 'Download & Install Android App' : 'Install App on This Device'}</span>
                </button>
              ) : isIOS ? (
                <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 space-y-2.5">
                  <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-indigo-500" />
                    Install on iPhone / iPad (Safari):
                  </p>
                  <ol className="text-xs text-slate-700 dark:text-slate-300 space-y-2 pl-1">
                    <li className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 font-bold flex items-center justify-center text-[10px] shrink-0">1</span>
                      <span>Tap the <Share className="w-3.5 h-3.5 inline mx-0.5 text-indigo-500" /> <strong>Share</strong> button at the bottom of Safari.</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 font-bold flex items-center justify-center text-[10px] shrink-0">2</span>
                      <span>Scroll down and tap <PlusSquare className="w-3.5 h-3.5 inline mx-0.5 text-indigo-500" /> <strong>Add to Home Screen</strong>.</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 font-bold flex items-center justify-center text-[10px] shrink-0">3</span>
                      <span>Tap <strong>Add</strong> — the app appears on your home screen.</span>
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-purple-500/10 border border-purple-500/25 space-y-2.5">
                  <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-purple-500" />
                    How to Install on Android Chrome / Desktop:
                  </p>
                  <ol className="text-xs text-slate-700 dark:text-slate-300 space-y-2 pl-1">
                    <li className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-600 dark:text-purple-300 font-bold flex items-center justify-center text-[10px] shrink-0">1</span>
                      <span>Tap the <MoreVertical className="w-3.5 h-3.5 inline mx-0.5 text-purple-500" /> browser menu (top-right).</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-600 dark:text-purple-300 font-bold flex items-center justify-center text-[10px] shrink-0">2</span>
                      <span>Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-600 dark:text-purple-300 font-bold flex items-center justify-center text-[10px] shrink-0">3</span>
                      <span>Confirm <strong>Install</strong> for full-screen app experience.</span>
                    </li>
                  </ol>
                </div>
              )}

              {/* Live update controls */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2">
                {updateAvailable ? (
                  <button
                    onClick={applyUpdate}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Update Available — Refresh to Latest</span>
                  </button>
                ) : (
                  <button
                    onClick={handleCheckUpdate}
                    disabled={checkingUpdate}
                    className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    <span>{checkingUpdate ? 'Checking for updates...' : 'Check for App Updates'}</span>
                  </button>
                )}

                {updateMsg && (
                  <p className="text-[11px] text-center text-slate-600 dark:text-slate-400">{updateMsg}</p>
                )}
                {lastCheckedAt && !updateMsg && (
                  <p className="text-[10px] text-center text-slate-400">
                    Last checked: {lastCheckedAt.toLocaleTimeString()}
                  </p>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default DownloadAppModal;
