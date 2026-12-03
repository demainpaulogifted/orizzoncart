'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

function urlBase64ToUint8Array(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

export function VisitorPushOptIn() {
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function syncExistingSubscription() {
      try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

        const registration = await navigator.serviceWorker.getRegistration('/');
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription) return;

        const response = await fetch('/api/visitor-notifications/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(subscription),
        });

        if (response.ok && !cancelled) setEnabled(true);
      } catch (error) {
        console.error('Visitor subscription sync failed:', error);
      }
    }

    void syncExistingSubscription();
    return () => { cancelled = true; };
  }, []);

  async function subscribe() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      toast.error('Push notifications are not supported by this browser');
      return;
    }

    setLoading(true);

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        toast.message('Notification permission was not granted');
        return;
      }

      const keyResponse = await fetch('/api/notifications/vapid');
      if (!keyResponse.ok) throw new Error('Could not load notification settings');

      const { publicKey } = await keyResponse.json();
      if (!publicKey) throw new Error('Push notifications are not configured');

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const response = await fetch('/api/visitor-notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription),
      });

      if (!response.ok) throw new Error('Could not save your subscription');

      setEnabled(true);
      toast.success('You are subscribed to marketplace updates');
    } catch (error) {
      console.error('Visitor notification opt-in failed:', error);
      toast.error(error instanceof Error ? error.message : 'Could not enable notifications');
    } finally {
      setLoading(false);
    }
  }

  if (enabled) return null;

  return (
    <button
      type="button"
      onClick={() => void subscribe()}
      disabled={loading}
      className="fixed bottom-32 right-3 z-[60] rounded-full bg-purple-700 px-4 py-2 text-xs font-bold text-white shadow-lg disabled:opacity-60"
    >
      {loading ? 'Enabling…' : 'Get Marketplace Alerts'}
    </button>
  );
}
