'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function MarketplaceAppExperience() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [nativeApp, setNativeApp] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const capacitor = (window as any).Capacitor;
    const isNative = Boolean(
      capacitor?.isNativePlatform?.() ||
      (capacitor?.getPlatform && capacitor.getPlatform() !== 'web')
    );

    setNativeApp(isNative);
    if (isNative) return;

    const checkInstalled = () => {
      setInstalled(
        window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true
      );
    };

    checkInstalled();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .catch((error) => console.error('Marketplace service worker:', error));
    }

    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };

    const handleInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      toast.success('OrizzonCart Marketplace installed!');
    };

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  async function handleInstall() {
    if (installed) {
      toast.success('Marketplace is already installed');
      return;
    }

    if (!promptEvent) {
      toast.info(
        /iphone|ipad|ipod/i.test(navigator.userAgent)
          ? 'Tap Share, then Add to Home Screen.'
          : 'Open Chrome menu (⋮), then choose Install app or Add to Home screen.'
      );
      return;
    }

    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;

      if (choice.outcome === 'accepted') {
        toast.success('Installing OrizzonCart Marketplace…');
      } else {
        toast.message('Installation was cancelled');
      }
    } catch (error) {
      console.error('Install prompt failed:', error);
      toast.error('The install prompt could not open. Try the browser menu.');
    } finally {
      setPromptEvent(null);
      setInstalling(false);
    }
  }

  if (nativeApp || installed) return null;

  return (
    <button
      type="button"
      onClick={handleInstall}
      disabled={installing}
      aria-label="Install OrizzonCart Marketplace"
      className="fixed right-3 bottom-20 z-[60] inline-flex items-center justify-center whitespace-nowrap rounded-full border border-purple-200 bg-purple-700 px-4 py-3 text-xs font-extrabold text-white shadow-xl hover:bg-purple-800 disabled:opacity-60"
    >
      {installing ? 'Opening installer…' : '📲 Install App'}
    </button>
  );
}
