'use client';

import { useState, useEffect } from 'react';
import { formatCurrency, formatDate } from '@/lib/utils';

const STEPS = [
  {
    key: 'pending',
    label: 'Order Placed',
    msg: 'We received your order successfully.',
  },
  {
    key: 'processing',
    label: 'Processing',
    msg: 'The merchant is preparing your order.',
  },
  {
    key: 'shipped',
    label: 'Ready for Delivery',
    msg: 'Your order is processed and ready for delivery! 🚚',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    msg: 'Delivered! Enjoy your purchase 💚',
  },
];

export default function TrackOrderPage() {
  const [code, setCode] = useState('');
  const [state, setState] = useState<
    'idle' | 'loading' | 'found' | 'notfound'
  >('idle');

  const [order, setOrder] = useState<any>(null);

  async function lookupOrder(value: string) {
    const cleanCode = value.trim();

    if (!cleanCode) return;

    setState('loading');

    try {
      const res = await fetch(
        `/api/orders/track?code=${encodeURIComponent(cleanCode)}`,
        { cache: 'no-store' }
      );

      if (res.status === 404) {
        setState('notfound');
        setOrder(null);
        return;
      }

      if (!res.ok) {
        throw new Error('Could not retrieve order.');
      }

      const data = await res.json();

      setOrder(data.order);
      setState('found');
    } catch {
      setState('notfound');
      setOrder(null);
    }
  }

  const handleTrack = async (
    e: React.FormEvent
  ) => {
    e.preventDefault();
    await lookupOrder(code);
  };

  // Automatically track when opened using a link:
  // /track-order?code=TRK-XXXXXX
  useEffect(() => {
    const params = new URLSearchParams(
      window.location.search
    );

    const queryCode =
      params.get('code') ||
      params.get('tracking') ||
      '';

    if (queryCode) {
      setCode(queryCode);
      void lookupOrder(queryCode);
    }
  }, []);

  const currentIndex = order
    ? STEPS.findIndex(
        (step) => step.key === order.status
      )
    : -1;

  const shippingAddress =
    typeof order?.shipping_address === 'string'
      ? (() => {
          try {
            return JSON.parse(order.shipping_address);
          } catch {
            return {};
          }
        })()
      : order?.shipping_address || {};

  const methodLabel =
    order?.shipping_method_label ||
    shippingAddress.shipping_method_label ||
    'Standard delivery';

  const zone =
    order?.delivery_zone_name ||
    shippingAddress.delivery_zone_name ||
    methodLabel;

  const deliveryFee =
    order?.delivery_fee ??
    shippingAddress.delivery_fee ??
    order?.shipping_cost ??
    0;

  const addressText = [
    shippingAddress.address_line1,
    shippingAddress.address_line2,
    shippingAddress.city,
    shippingAddress.state,
    shippingAddress.country,
  ]
    .filter(Boolean)
    .join(', ');

  const isPickup =
    order?.shipping_method === 'PICKUP' ||
    shippingAddress.shipping_method === 'PICKUP';

  const isDigital =
    order?.shipping_method === 'DIGITAL' ||
    shippingAddress.shipping_method === 'DIGITAL';

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4">
      <div className="max-w-lg mx-auto space-y-6">

        {/* Header */}
        <div className="text-center">
          <span className="text-5xl">📦</span>

          <h1 className="text-3xl font-extrabold text-gray-900 mt-3">
            Track Your Order
          </h1>

          <p className="text-gray-600 text-sm mt-1">
            Enter your order number or tracking number.
          </p>
        </div>

        {/* Search */}
        <form
          onSubmit={handleTrack}
          className="flex gap-2"
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ORD-... or TRK-..."
            className="flex-1 min-w-0 px-4 py-3.5 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 font-mono text-sm uppercase"
          />

          <button
            type="submit"
            disabled={state === 'loading' || !code.trim()}
            className="px-6 py-3.5 bg-gray-900 text-white rounded-xl font-bold hover:bg-gray-800 disabled:opacity-50"
          >
            {state === 'loading' ? '...' : 'Track'}
          </button>
        </form>

        {/* Error */}
        {state === 'notfound' && (
          <div className="bg-red-100 border border-red-300 text-red-800 rounded-xl p-5 text-center font-bold text-sm">
            ❌ We couldn't find this order. Please check the number and try again.
          </div>
        )}

        {/* Order */}
        {state === 'found' && order && (
          <div className="bg-white rounded-2xl border p-6 space-y-5">

            {/* Order Header */}
            <div className="text-center">
              <p className="text-xs text-gray-500">
                {order.merchants?.store_name}
              </p>

              <p className="font-mono font-bold text-gray-900">
                {order.order_number}
              </p>

              <p className="text-xs text-gray-500 mt-1">
                Placed {formatDate(order.created_at)} •{' '}
                {formatCurrency(order.total_amount)}
              </p>

              <p className="text-xs mt-2">
                Payment:{' '}
                <span className={`font-bold ${
                  order.payment_status === 'paid'
                    ? 'text-green-600'
                    : 'text-yellow-600'
                }`}>
                  {(order.payment_status || '').toUpperCase()}
                </span>
              </p>
            </div>

            {/* Status Timeline */}
            <div className="space-y-0">
              {STEPS.map((step, i) => {
                const done = i <= currentIndex;
                const current = i === currentIndex;

                return (
                  <div key={step.key} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                          done
                            ? 'bg-green-500 text-white'
                            : 'bg-gray-200 text-gray-400'
                        } ${
                          current
                            ? 'ring-4 ring-green-200'
                            : ''
                        }`}
                      >
                        {done ? '✓' : i + 1}
                      </span>

                      {i < STEPS.length - 1 && (
                        <span
                          className={`w-0.5 h-8 ${
                            i < currentIndex
                              ? 'bg-green-500'
                              : 'bg-gray-200'
                          }`}
                        />
                      )}
                    </div>

                    <div className="pb-6">
                      <p
                        className={`font-bold text-sm ${
                          done
                            ? 'text-gray-900'
                            : 'text-gray-400'
                        }`}
                      >
                        {step.label}
                      </p>

                      {current && (
                        <p className="text-xs text-green-700 font-semibold mt-0.5">
                          {step.msg}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Delivery Details */}
            <div className="bg-purple-50 border border-purple-100 rounded-xl p-4 space-y-2">
              <h3 className="font-bold text-purple-900">
                🚚 Delivery Information
              </h3>

              <div className="flex justify-between gap-3 text-sm">
                <span className="text-gray-600">
                  Method
                </span>

                <span className="font-bold text-right">
                  {methodLabel}
                </span>
              </div>

              <div className="flex justify-between gap-3 text-sm">
                <span className="text-gray-600">
                  Zone
                </span>

                <span className="font-bold text-right">
                  {zone}
                </span>
              </div>

              {!isDigital && !isPickup && addressText && (
                <div className="text-sm">
                  <p className="text-gray-600">
                    Delivery Address
                  </p>

                  <p className="font-bold mt-1">
                    {addressText}
                  </p>
                </div>
              )}

              {isPickup && (
                <div className="text-sm">
                  <p className="text-gray-600">
                    Pickup Location
                  </p>

                  <p className="font-bold mt-1">
                    {shippingAddress.pickup_address ||
                      'Please contact the seller for pickup details.'}
                  </p>
                </div>
              )}

              {shippingAddress.local_delivery_label && (
                <p className="text-sm">
                  {shippingAddress.local_delivery_label}
                </p>
              )}

              <div className="flex justify-between gap-3 border-t pt-2 text-sm">
                <span className="text-gray-600">
                  Delivery Fee
                </span>

                <span className="font-bold">
                  {formatCurrency(deliveryFee)}
                </span>
              </div>
            </div>

            {/* Items */}
            <div className="bg-gray-50 rounded-xl p-4 text-sm space-y-1">
              <p className="font-bold text-gray-700 mb-2">
                Items:
              </p>

              {order.order_items?.map(
                (item: any, index: number) => (
                  <p key={index} className="text-gray-600">
                    • {item.product_name} × {item.quantity}
                  </p>
                )
              )}
            </div>

            {/* Tracking Number(s) */}
            <div className="text-center border-t pt-3">
              <p className="text-xs text-gray-500">
                {String(order.tracking_number || '').includes(',') ? 'Tracking Numbers' : 'Tracking Number'}
              </p>
              {order.tracking_number ? String(order.tracking_number).split(',').map((t: string, i: number) => (
                <p key={i} className="font-mono font-bold text-gray-900">{t.trim()}</p>
              )) : (
                <p className="font-mono font-bold text-gray-900">—</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}