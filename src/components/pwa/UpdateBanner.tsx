import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, X } from 'lucide-react';
import { usePWA } from '../../context/PWAContext';

const UpdateBanner: React.FC = () => {
  const { updateAvailable, applyUpdate } = usePWA();
  const [dismissed, setDismissed] = React.useState(false);

  return (
    <AnimatePresence>
      {updateAvailable && !dismissed && (
        <motion.div
          initial={{ y: -80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -80, opacity: 0 }}
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[1001] w-[calc(100%-1.5rem)] max-w-md"
        >
          <div className="bg-slate-900/95 text-white border border-purple-500/40 backdrop-blur-md rounded-2xl shadow-2xl px-4 py-3 flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-purple-600/25 border border-purple-500/40 flex items-center justify-center shrink-0">
              <RefreshCw className="w-4 h-4 text-purple-300 animate-spin" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold leading-tight">App Update Ready</p>
              <p className="text-[11px] text-slate-300 truncate">New features &amp; fixes synced automatically.</p>
            </div>
            <button
              onClick={applyUpdate}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-cyan-600 text-white font-bold text-[11px] shrink-0 hover:opacity-90 transition-opacity"
            >
              Update
            </button>
            <button
              onClick={() => setDismissed(true)}
              aria-label="Dismiss update banner"
              className="p-1 text-slate-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default UpdateBanner;
