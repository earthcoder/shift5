import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      {variant === 'full' ? (
        <button
          onClick={handleClick}
          className="w-full py-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Smartphone className="w-4 h-4" />
          <span>{isInstallable ? 'Install App on Phone' : 'Install on Phone / APK'}</span>
        </button>
      ) : (
        <button
          onClick={handleClick}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isInstallable ? 'Install App' : 'Install on Phone'}</span>
        </button>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-md bg-[#131F35] border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-sky-400" />
                <h3 className="font-display text-base font-bold text-white">
                  Install SHIFT // 5 on Your Phone
                </h3>
              </div>
              <button
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm text-slate-300">
              {isIOS ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-sky-400">iPhone / iPad (Safari)</div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-slate-300">
                    <li>Open the shared app URL directly in Safari.</li>
                    <li>
                      Tap the <strong className="text-white">Share</strong> button in the bottom
                      toolbar.
                    </li>
                    <li>
                      Scroll down and tap <strong className="text-white">Add to Home Screen</strong>
                      .
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-400">
                    Android Direct Install (Full-Screen + Offline)
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-slate-300">
                    <li>Open the shared app URL directly in Chrome on your Android phone.</li>
                    <li>
                      Tap the <strong className="text-white">Install App</strong> prompt, or tap the
                      Chrome menu (<strong className="text-white">⋮</strong>) and choose{' '}
                      <strong className="text-white">Add to Home screen / Install app</strong>.
                    </li>
                    <li>
                      It installs with its own launcher icon, full-screen view, and offline play.
                    </li>
                  </ol>
                </div>
              )}

              <div className="pt-3 border-t border-slate-800 space-y-1.5">
                <div className="text-xs font-semibold text-amber-400">Need a Standalone .APK File?</div>
                <p className="text-xs leading-relaxed text-slate-400">
                  SHIFT // 5 is now a complete PWA with a Web App Manifest, offline service worker,
                  and maskable icons. To package an installable Android <code className="text-slate-200">.apk</code>,
                  paste the shared app URL into <strong className="text-slate-200">PWABuilder.com</strong>{' '}
                  (generates a signed Android TWA APK in ~1 minute) or wrap <code className="text-slate-200">dist/</code>{' '}
                  with Capacitor in Android Studio.
                </p>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 left-3 z-40 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-lg pointer-events-none">
      <WifiOff className="w-3.5 h-3.5" />
      <span>Offline Mode — Playing from cached files</span>
    </div>
  );
};
