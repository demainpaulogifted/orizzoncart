'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __ORIZZON_MARKETPLACE_INSTALL_PROMPT__?: InstallPromptEvent | null;
  }
}

export function MarketplaceAppExperience() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [nativeApp, setNativeApp] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showInstalledModal, setShowInstalledModal] = useState(false);

  useEffect(() => {
    const capacitor = (window as any).Capacitor;
    const isNative = Boolean(
      capacitor?.isNativePlatform?.() ||
      (capacitor?.getPlatform && capacitor.getPlatform() !== 'web')
    );

    setNativeApp(isNative);
    if (isNative) return;

    const isStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as any).standalone === true;

    const checkInstalled = () => {
      let storedInstallation = false;

      try {
        storedInstallation =
          window.localStorage.getItem('orizzon-marketplace-installed') === '1';
      } catch {
        // Continue with standalone detection when storage is unavailable.
      }

      const detected = storedInstallation || isStandalone();
      setInstalled(detected);

      if (isStandalone()) {
        try {
          window.localStorage.setItem('orizzon-marketplace-installed', '1');
        } catch {
          // Standalone detection still works for this session.
        }
      }

      if (detected) {
        try {
          if (!sessionStorage.getItem('orizzon-marketplace-installed-popup')) {
            setShowInstalledModal(true);
            sessionStorage.setItem('orizzon-marketplace-installed-popup', '1');
          }
        } catch {
          setShowInstalledModal(true);
        }
      }
    };

    checkInstalled();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .catch((error) => console.error('Marketplace service worker:', error));

      // Retire the legacy /marketplace-scoped worker from older installs.
      navigator.serviceWorker.getRegistrations()
        .then((regs) => {
          for (const reg of regs) {
            try {
              if (new URL(reg.scope).pathname === '/marketplace') {
                void reg.unregister();
              }
            } catch {}
          }
        })
        .catch(() => {});
    }

    if (window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__) {
      setPromptEvent(window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__);
    }

    const handlePrompt = (event: Event) => {
      event.preventDefault();

      if (isStandalone()) return;

      const installEvent = event as InstallPromptEvent;
      window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ = installEvent;
      setPromptEvent(installEvent);
    };

    const handleInstalled = () => {
      try {
        window.localStorage.setItem('orizzon-marketplace-installed', '1');
        sessionStorage.setItem('orizzon-marketplace-installed-popup', '1');
      } catch {
        // Installation succeeded even if storage is blocked.
      }

      setInstalled(true);
      setPromptEvent(null);
      window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ = null;
      setShowInstalledModal(true);
    };

    const refreshInstallation = () => checkInstalled();

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('pageshow', refreshInstallation);
    document.addEventListener('visibilitychange', refreshInstallation);

    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('pageshow', refreshInstallation);
      document.removeEventListener('visibilitychange', refreshInstallation);
    };
  }, []);

  async function handleInstall() {
    if (installed) {
      setShowInstalledModal(true);
      return;
    }

    const availablePrompt =
      promptEvent || window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ || null;

    if (!availablePrompt) {
      toast.info(
        /iphone|ipad|ipod/i.test(navigator.userAgent)
          ? 'To install: tap Share, then Add to Home Screen.'
          : 'To install: open Chrome menu (⋮), then choose Install app or Add to Home screen.'
      );
      return;
    }

    setInstalling(true);

    try {
      await availablePrompt.prompt();
      const choice = await availablePrompt.userChoice;

      if (choice.outcome === 'accepted') {
        toast.success('Installing OrizzonCart Marketplace…');
      } else {
        toast.message('You can install Marketplace whenever you are ready.');
      }
    } catch (error) {
      console.error('Marketplace install prompt failed:', error);
      toast.error('The install prompt could not open. Try the browser menu.');
    } finally {
      setPromptEvent(null);
      window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ = null;
      setInstalling(false);
    }
  }

  if (nativeApp) return null;

  return (
    <>
      {!installed && (
        <button
          type="button"
          onClick={handleInstall}
          disabled={installing}
          aria-label="Install OrizzonCart Marketplace"
          className="fixed right-3 bottom-20 z-[60] inline-flex items-center justify-center whitespace-nowrap rounded-full border border-purple-200 bg-purple-700 px-4 py-3 text-xs font-extrabold text-white shadow-xl hover:bg-purple-800 disabled:opacity-60"
        >
          📲 {installing ? 'Opening installer…' : 'Install Marketplace'}
        </button>
      )}

      {showInstalledModal && installed && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4"
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketplace-installed-title"
            className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl"
          >
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-green-100 text-3xl">
              ✅
            </div>

            <h2
              id="marketplace-installed-title"
              className="text-xl font-extrabold text-gray-900"
            >
              OrizzonCart Marketplace is installed
            </h2>

            <p className="mt-3 text-sm leading-6 text-gray-600">
              Your Marketplace app is ready. Open it from your phone's home
              screen and enjoy shopping!
            </p>

            <button
              type="button"
              onClick={() => setShowInstalledModal(false)}
              className="mt-5 w-full rounded-full bg-purple-700 px-5 py-3.5 text-sm font-extrabold text-white shadow-lg hover:bg-purple-800"
            >
              Continue shopping
            </button>
          </section>
        </div>
      )}
    </>
  );
}
