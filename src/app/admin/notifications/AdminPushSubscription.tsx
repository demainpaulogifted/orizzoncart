'use client';

import { useEffect, useState } from 'react';

function urlBase64ToUint8Array(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export default function AdminPushSubscription() {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

    let cancelled = false;

    async function syncSubscription() {
      try {
        const registration = await navigator.serviceWorker.getRegistration('/');
        if (!registration) return;

        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) return;

        const response = await fetch('/api/admin/notifications/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(subscription.toJSON()),
        });

        if (!response.ok) {
          throw new Error('Could not synchronize this device subscription.');
        }

        if (!cancelled) setEnabled(true);
      } catch (cause) {
        if (!cancelled) {
          setEnabled(false);
          setError(cause instanceof Error ? cause.message : 'Push subscription sync failed.');
        }
      }
    }

    syncSubscription();

    return () => {
      cancelled = true;
    };
  }, []);

  async function enableAlerts() {
    setLoading(true);
    setError('');

    try {
      if (
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        throw new Error('This browser does not support push notifications.');
      }

      const permission = await Notification.requestPermission();

      if (permission !== 'granted') {
        throw new Error('Allow notifications in your browser to receive admin alerts.');
      }

      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
      });
      await navigator.serviceWorker.ready;

      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        const response = await fetch('/api/notifications/vapid');

        if (!response.ok) {
          throw new Error('Unable to load notification security settings.');
        }

        const { publicKey } = await response.json();

        if (!publicKey) {
          throw new Error('The public notification key is not configured.');
        }

        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const response = await fetch('/api/admin/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Could not save this device subscription.');
      }

      setEnabled(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not enable admin alerts.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white border rounded-xl p-3 space-y-2">
      {!enabled && <button
        type="button"
        onClick={enableAlerts}
        disabled={loading || enabled}
        className={`rounded-lg px-4 py-2.5 text-sm font-bold ${
          enabled
            ? 'bg-green-100 text-green-800'
            : 'bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60'
        }`}
      >
        {loading
          ? 'Enabling...'
          : enabled
            ? '🔔 Admin alerts enabled'
            : '🔔 Enable admin push alerts'}
      </button>}
      {enabled && (
        <p className="text-xs font-semibold text-green-700">
          🔔 Admin notifications are enabled on this device.
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600 max-w-xs">
          {error}
        </p>
      )}
      <p className="text-[11px] text-gray-500">
        Browser permission is required on each device.
      </p>
    </div>
  );
}
