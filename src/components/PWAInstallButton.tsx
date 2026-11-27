import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install SSF VNR Unit Finance app"
        title="Install App"
        className="inline-flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] px-2.5 sm:px-3.5 rounded-xl border border-[#e6e2da] dark:border-[#303030] bg-white dark:bg-[#1c1c1c] text-[#111111] dark:text-[#f5f5f5] hover:border-[#ff4f00] dark:hover:border-[#ffc400] hover:text-[#ff4f00] dark:hover:text-[#ffc400] transition-colors text-xs sm:text-sm font-semibold cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showIOSGuide &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-ios-install-title"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-[#e6e2da] dark:border-[#303030] bg-white dark:bg-[#1a1a1a] p-5 shadow-2xl text-[#111111] dark:text-[#f5f5f5]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <img
                    src="/icon.png"
                    alt="SSF VNR Unit Finance icon"
                    className="w-12 h-12 rounded-xl border border-[#e6e2da] dark:border-[#303030] bg-white object-contain shrink-0"
                  />
                  <div>
                    <h2
                      id="pwa-ios-install-title"
                      className="text-base font-bold leading-snug"
                    >
                      Install SSF VNR Unit Finance
                    </h2>
                    <p className="text-xs text-[#666057] dark:text-[#a0a0a0]">
                      Add to your iPhone or iPad Home Screen
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-xl text-[#666057] dark:text-[#a0a0a0] hover:bg-[#f2efe9] dark:hover:bg-[#2a2a2a] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <ol className="space-y-3 text-sm text-[#33302b] dark:text-[#d8d8d8] mb-5">
                <li className="flex items-start gap-3 rounded-xl bg-[#f7f6f3] dark:bg-[#242424] p-3">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#ff4f00]/15 dark:bg-[#ffc400]/15 text-[#ff4f00] dark:text-[#ffc400] text-xs font-bold shrink-0">
                    1
                  </span>
                  <div className="flex-1 leading-relaxed">
                    Tap the{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#111111] dark:text-white align-baseline">
                      <Share className="w-3.5 h-3.5 inline" /> Share
                    </span>{' '}
                    button in your Safari toolbar.
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-xl bg-[#f7f6f3] dark:bg-[#242424] p-3">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#ff4f00]/15 dark:bg-[#ffc400]/15 text-[#ff4f00] dark:text-[#ffc400] text-xs font-bold shrink-0">
                    2
                  </span>
                  <div className="flex-1 leading-relaxed">
                    Scroll down and tap{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#111111] dark:text-white align-baseline">
                      <PlusSquare className="w-3.5 h-3.5 inline" /> Add to Home
                      Screen
                    </span>
                    , then tap <span className="font-semibold">Add</span>.
                  </div>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#ff4f00] dark:bg-[#ffc400] text-white dark:text-[#111111] font-semibold text-sm hover:opacity-95 transition-opacity cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
