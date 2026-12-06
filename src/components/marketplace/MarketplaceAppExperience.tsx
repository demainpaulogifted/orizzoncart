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
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    const capacitor = (window as any).Capacitor;
    const isNative = Boolean(
      capacitor?.isNativePlatform?.() ||
      (capacitor?.getPlatform && capacitor.getPlatform() !== 'web')
    );

    setNativeApp(isNative);
    if (isNative) return;

    const checkInstalled = () => {
      let marketplaceInstalled = false;
      try {
        marketplaceInstalled =
          window.localStorage.getItem('orizzon-marketplace-installed') === '1';
      } catch {
        // Keep the Marketplace install button available if storage is blocked.
      }
      setInstalled(marketplaceInstalled);
    };

    checkInstalled();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/marketplace' })
        .catch((error) => console.error('Marketplace service worker:', error));
    }

    // Recover an install event captured before React hydration.
    if (window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__) {
      setPromptEvent(window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ || null);
    }

    const handlePrompt = (event: Event) => {
      event.preventDefault();
      const installEvent = event as InstallPromptEvent;
      window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ = installEvent;
      setPromptEvent(installEvent);
    };

    const handleInstalled = () => {
      try {
        window.localStorage.setItem('orizzon-marketplace-installed', '1');
      } catch {
        // Installation still succeeded even if storage is unavailable.
      }
      setInstalled(true);
      setPromptEvent(null);
      window.__ORIZZON_MARKETPLACE_INSTALL_PROMPT__ = null;
      setShowModal(false);
      toast.success('OrizzonCart Marketplace installed!');
    };

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);

    // Show the Marketplace install invitation once per browser session.
    try {
      if (!sessionStorage.getItem('orizzon-marketplace-install-invited')) {
        setShowModal(true);
        sessionStorage.setItem('orizzon-marketplace-install-invited', '1');
      }
    } catch {
      // The persistent Install App button remains available.
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  async function handleInstall() {
    if (installed) {
      toast.success('Marketplace is already installed');
      setShowModal(false);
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
        setShowModal(false);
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

  if (nativeApp || installed) return null;

  return (
    <>
      <button
        type="button"
        onClick={handleInstall}
        disabled={installing}
        aria-label="Install OrizzonCart Marketplace"
        className="fixed right-3 bottom-20 z-[60] inline-flex items-center justify-center whitespace-nowrap rounded-full border border-purple-200 bg-purple-700 px-4 py-3 text-xs font-extrabold text-white shadow-xl hover:bg-purple-800 disabled:opacity-60"
      >
        📲 {installing ? 'Opening installer…' : 'Install Marketplace'}
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowModal(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketplace-install-title"
            className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl"
          >
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-purple-100 text-3xl">
              🛍️
            </div>
            <h2 id="marketplace-install-title" className="text-xl font-extrabold text-gray-900">
              Get OrizzonCart Marketplace
            </h2>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              Install the Marketplace on your phone for a faster, app-like shopping experience.
              Discover stores and shop whenever you want.
            </p>
            <button
              type="button"
              onClick={handleInstall}
              disabled={installing}
              className="mt-5 w-full rounded-full bg-purple-700 px-5 py-3.5 text-sm font-extrabold text-white shadow-lg hover:bg-purple-800 disabled:opacity-60"
            >
              {installing ? 'Opening installer…' : '📲 Install Marketplace App'}
            </button>
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="mt-3 w-full rounded-full px-5 py-3 text-sm font-semibold text-gray-500 hover:bg-gray-100"
            >
              Continue browsing
            </button>
            {!promptEvent && (
              <p className="mt-3 text-xs text-gray-400">
                If your browser does not show the installer, use its menu and select
                Install app or Add to Home screen.
              </p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
