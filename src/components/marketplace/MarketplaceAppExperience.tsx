'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

export function MarketplaceAppExperience() {
  const [deferred, setDeferred] = useState<any>(null);
  const [showButton, setShowButton] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isNativeApp, setIsNativeApp] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const capacitor = (window as any).Capacitor;
    const nativeApp = Boolean(
      capacitor?.isNativePlatform?.() ||
        (capacitor?.getPlatform && capacitor.getPlatform() !== 'web')
    );

    setIsNativeApp(nativeApp);
    if (nativeApp) return;

    const link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    if (link) {
      link.setAttribute('href', '/manifest-marketplace.json');
    } else {
      const l = document.createElement('link');
      l.rel = 'manifest';
      l.href = '/manifest-marketplace.json';
      document.head.appendChild(l);
    }

    setIsIOS(/iphone|ipad|ipod/i.test(navigator.userAgent));
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches ||
        // @ts-expect-error iOS
        window.navigator.standalone === true
    );

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch((err) => console.warn('SW register failed:', err));
    }

    // Capture the browser's native install prompt for the user's manual action.
    const onPrompt = (e: any) => {
      e.preventDefault();
      setDeferred(e);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    setShowButton(true);

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
    };
  }, []);

  async function install() {
    if (isStandalone) {
      toast.success('Marketplace App is already installed');
      return;
    }

    if (deferred) {
      setInstalling(true);
      try {
        deferred.prompt();
        const choice = await deferred.userChoice;

        if (choice?.outcome === 'accepted') {
          toast.success('Marketplace App installed!');
        } else {
          toast.message('Install cancelled');
        }
      } catch {
        toast.error('Could not open install prompt');
      } finally {
        setDeferred(null);
        setInstalling(false);
      }
      return;
    }

    if (isIOS) {
      toast.info('On iPhone: tap Share → Add to Home Screen');
    } else {
      toast.info('Use the browser menu (⋮) → Install app / Add to Home screen');
    }
  }

  if (isNativeApp || isStandalone || !showButton) return null;

  return (
    <button
      type="button"
      onClick={() => void install()}
      disabled={installing}
      className="fixed right-3 bottom-20 z-[60] inline-flex items-center justify-center whitespace-nowrap rounded-full border border-blue-200 bg-blue-700 px-2.5 py-1 text-[11px] leading-4 font-bold text-white shadow-lg hover:bg-blue-800 disabled:opacity-60"
    >
      {installing ? 'Installing…' : 'Install App'}
    </button>
  );
}
