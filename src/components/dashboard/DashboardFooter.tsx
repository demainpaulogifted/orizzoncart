'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}

export function DashboardFooter() {
  const [deferred, setDeferred] = useState<any>(null);
  const [alertsOn, setAlertsOn] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const syncStandalone = () => {
      setIsStandalone(
        standaloneQuery.matches ||
          // @ts-expect-error iOS standalone mode
          window.navigator.standalone === true
      );
    };
    const onInstalled = () => setIsStandalone(true);
    syncStandalone();
    standaloneQuery.addEventListener?.('change', syncStandalone);
    window.addEventListener('appinstalled', onInstalled);

    const onPrompt = (e: any) => {
      e.preventDefault();
      setDeferred(e);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);

    let cancelled = false;

    async function syncExistingSubscription() {
      try {
        if (
          !('serviceWorker' in navigator) ||
          !('PushManager' in window) ||
          !('Notification' in window) ||
          Notification.permission !== 'granted'
        ) return;

        const registration = await navigator.serviceWorker.getRegistration('/');
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription) return;

        const response = await fetch('/api/notifications/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(subscription.toJSON()),
        });

        if (response.ok && !cancelled) setAlertsOn(true);
      } catch (error) {
        console.error('Merchant subscription sync failed:', error);
      }
    }

    void syncExistingSubscription();

    return () => {
      cancelled = true;
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      standaloneQuery.removeEventListener?.('change', syncStandalone);
    };
  }, []);

  const install = async () => {
    if (!deferred) {
      toast.info('Use your browser menu → "Add to Home screen"');
      return;
    }

    deferred.prompt();
    setDeferred(null);
  };

  const enableAlerts = async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        toast.error('This browser does not support alerts');
        return;
      }

      const perm = await Notification.requestPermission();

      if (perm !== 'granted') {
        toast.error('Notification permission denied');
        return;
      }

      const vapidRes = await fetch('/api/notifications/vapid');
      if (!vapidRes.ok) throw new Error('Could not load notification settings');

      const { publicKey } = await vapidRes.json();
      if (!publicKey) throw new Error('Notification key is unavailable');

      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      const sub = existing || await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      const res = await fetch('/api/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });

      if (!res.ok) throw new Error('Subscription failed');

      setAlertsOn(true);
      toast.success('Order alerts enabled on this device');
    } catch {
      toast.error('Could not enable alerts on this device');
    }
  };

  return (
    <div className="fixed bottom-5 right-4 z-[60] flex flex-col items-end gap-2">
      {!isStandalone && (
        <button
          onClick={install}
          className="rounded-full border border-gray-200 bg-white/95 px-4 py-2 text-xs font-semibold text-gray-700 shadow-lg backdrop-blur hover:bg-gray-50"
        >
          📲 Install App
        </button>
      )}

      {!alertsOn && <button
        onClick={enableAlerts}
        disabled={alertsOn}
        aria-label="Stay updated with order alerts"
        className={`rounded-full px-5 py-3 text-sm font-bold shadow-xl transition ${
          alertsOn
            ? 'bg-green-100 text-green-800'
            : 'bg-gray-900 text-white hover:bg-gray-800'
        }`}
      >
        Stay updated with order alerts 📢
      </button>}
    </div>
  );
}
