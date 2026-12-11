'use client';

import {
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { formatCurrency } from "@/lib/format-currency";

import {
  getSharedCart,
  removeSharedCartItem,
  updateSharedCartItem,
} from '@/lib/marketplace-cart-client';

type OrderItem = {
  product_id: string;
  name: string;
  quantity: number;
  total: number;
  variant_id?: string;
  variant_name?: string;
};

type OrderInfo = {
  order_number: string;
  store_name: string;
  store_slug: string;
  customer_name: string;
  subtotal: number;
  shipping_cost: number;
  total_amount: number;
  currency_code: string;
  tracking_number: string | null;

  shipping_method: string;
  shipping_method_label: string;
  delivery_zone_name: string | null;
  delivery_fee: number;

  shipping_address: any;
  pickup_address: string | null;
  local_delivery_label: string | null;

  items: OrderItem[];
  digital_files: { name: string; url: string }[];
};

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string
  ));
}

function CheckoutSuccessContent() {
  const searchParams = useSearchParams();

  const orderId = searchParams.get('order');
  const reference = searchParams.get('reference');

  const [info, setInfo] =
    useState<OrderInfo | null>(null);

  const [loadError, setLoadError] =
    useState(false);

  const processedOrder =
    useRef<string | null>(null);

  const processingOrder =
    useRef<string | null>(null);

  // ==========================================
  // LOAD ORDER
  // ==========================================

  useEffect(() => {
    if (!orderId) return;

    let cancelled = false;

    const load = async () => {
      setLoadError(false);

      try {
        const url = new URL(
          `/api/orders/${encodeURIComponent(orderId)}/public`,
          window.location.origin
        );

        if (reference) {
          url.searchParams.set('ref', reference);
        }

        const response = await fetch(
          url.toString(),
          { cache: 'no-store' }
        );

        if (!response.ok) {
          throw new Error(
            response.status === 403
              ? 'Payment has not been confirmed yet.'
              : 'Could not load your order.'
          );
        }

        const data =
          (await response.json()) as OrderInfo;

        if (!cancelled) {
          setInfo(data);
        }
      } catch (error) {
        console.error(
          'Could not load confirmed order:',
          error
        );

        if (!cancelled) {
          setLoadError(true);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [orderId, reference]);

  // ==========================================
  // REMOVE PURCHASED ITEMS FROM CART
  // ==========================================

  useEffect(() => {
    if (
      !orderId ||
      !info?.store_slug ||
      !Array.isArray(info.items) ||
      processedOrder.current === orderId ||
      processingOrder.current === orderId
    ) {
      return;
    }

    let cancelled = false;

    processingOrder.current = orderId;

    const clearPurchasedQuantities = async () => {
      try {
        let cartItems = await getSharedCart();

        for (const orderedItem of info.items) {
          if (cancelled) return;

          const productId = String(
            orderedItem.product_id || ''
          );

          const orderedQuantity = Math.max(
            0,
            Number(orderedItem.quantity) || 0
          );

          if (!productId || orderedQuantity <= 0) {
            continue;
          }

          const orderedVariantId = String(
            orderedItem.variant_id || ''
          );

          const cartItem = cartItems.find(
            (item) =>
              item.merchant_slug === info.store_slug &&
              String(item.product_id) === productId &&
              String(item.variant_id || '') === orderedVariantId
          );

          if (!cartItem) continue;

          const remainingQuantity =
            cartItem.quantity - orderedQuantity;

          if (remainingQuantity > 0) {
            cartItems =
              await updateSharedCartItem(
                cartItem.merchant_id,
                cartItem.product_id,
                remainingQuantity,
                cartItem.variant_id || ''
              );
          } else {
            cartItems =
              await removeSharedCartItem(
                cartItem.merchant_id,
                cartItem.product_id,
                cartItem.variant_id || ''
              );
          }
        }

        if (!cancelled) {
          processedOrder.current = orderId;
        }
      } catch (error) {
        console.error(
          'Could not clear purchased quantities from the shared cart:',
          error
        );
      } finally {
        if (
          processingOrder.current === orderId
        ) {
          processingOrder.current = null;
        }
      }
    };

    void clearPurchasedQuantities();

    return () => {
      cancelled = true;
    };
  }, [orderId, info]);

  // ==========================================
  // LOADING / ERROR
  // ==========================================

  if (!orderId) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <p className="text-gray-600 font-bold">
          Order not found.
        </p>
      </div>
    );
  }

  if (loadError && !info) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md text-center">
          <p className="text-lg font-bold text-gray-900">
            We could not confirm your order yet.
          </p>

          <p className="mt-2 text-sm text-gray-600">
            Please check your payment status before
            trying to pay again.
          </p>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-xl bg-gray-900 px-5 py-3 font-bold text-white"
          >
            Check Again
          </button>
        </div>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto" />

          <p className="mt-4 text-gray-600">
            Confirming your order...
          </p>
        </div>
      </div>
    );
  }

  // ==========================================
  // SHIPPING DISPLAY
  // ==========================================

  const shippingAddress =
    typeof info.shipping_address === 'string'
      ? (() => {
          try {
            return JSON.parse(info.shipping_address);
          } catch {
            return {};
          }
        })()
      : info.shipping_address || {};

  const methodLabel =
    info.shipping_method_label ||
    'Standard delivery';

  const deliveryZone =
    info.delivery_zone_name ||
    methodLabel;

  const isPickup =
    info.shipping_method === 'PICKUP';

  const isDigital =
    info.shipping_method === 'DIGITAL';

  const isLocal =
    info.shipping_method === 'LOCAL' ||
    /neigh/i.test(info.shipping_method || '');

  const addressText = [
    shippingAddress.address_line1,
    shippingAddress.address_line2,
    shippingAddress.city,
    shippingAddress.state,
    shippingAddress.country,
  ]
    .filter(Boolean)
    .join(', ');

  const trackingURL = info.tracking_number
    ? `/track-order?code=${encodeURIComponent(info.tracking_number)}`
    : `/track-order?code=${encodeURIComponent(info.order_number)}`;

  const currency = info.currency_code || 'NGN';

  // ==========================================
  // DOWNLOAD RECEIPT (self-contained printable HTML)
  // ==========================================

  const downloadReceipt = () => {
    const rows = (info.items || [])
      .map(
        (it) =>
          `<tr><td>${escapeHtml(it.name)} &times; ${Number(it.quantity) || 0}</td><td class="r">${escapeHtml(formatCurrency(it.total, currency))}</td></tr>`
      )
      .join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Receipt ${escapeHtml(info.order_number)}</title>
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111827;margin:0;padding:24px;background:#f9fafb}
  .card{max-width:640px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:24px}
  h1{font-size:20px;margin:0 0 4px}
  .muted{color:#6b7280;font-size:12px}
  table{width:100%;border-collapse:collapse;margin-top:16px}
  td{padding:8px 0;border-bottom:1px solid #f3f4f6;font-size:14px;vertical-align:top}
  td.r{text-align:right;white-space:nowrap;font-weight:700}
  tr.tot td{border-bottom:none;font-weight:800;font-size:16px;padding-top:12px}
  .sec{margin-top:16px;font-size:13px;color:#374151;line-height:1.5}
  .pill{display:inline-block;background:#f3e8ff;color:#6b21a8;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:700}
  @media print{body{background:#fff;padding:0}.card{border:none}}
</style></head><body><div class="card">
<h1>${escapeHtml(info.store_name)}</h1>
<div class="muted">Receipt &bull; Order #${escapeHtml(info.order_number)} &bull; ${escapeHtml(new Date().toLocaleString())}</div>
<div class="muted">Customer: ${escapeHtml(info.customer_name)}</div>
<div style="margin-top:8px"><span class="pill">PAID</span></div>
<table>
  ${rows}
  <tr><td>Subtotal</td><td class="r">${escapeHtml(formatCurrency(info.subtotal || 0, currency))}</td></tr>
  <tr><td>Delivery Fee</td><td class="r">${escapeHtml(formatCurrency(info.delivery_fee || 0, currency))}</td></tr>
  <tr class="tot"><td>Total</td><td class="r">${escapeHtml(formatCurrency(info.total_amount, currency))}</td></tr>
</table>
<div class="sec"><strong>Delivery:</strong> ${escapeHtml(methodLabel)}${deliveryZone ? ` &bull; ${escapeHtml(deliveryZone)}` : ''}
${addressText ? `<br/>${escapeHtml(addressText)}` : ''}
${info.tracking_number ? `<br/>Tracking: ${escapeHtml(info.tracking_number)}` : ''}</div>
<div class="sec muted">Thank you for your purchase. Generated by OrizzonCart.</div>
</div></body></html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Receipt-${info.order_number}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // ==========================================
  // PAGE
  // ==========================================

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-blue-50 py-12 px-4">
      <div className="max-w-2xl mx-auto bg-white rounded-3xl shadow-2xl p-8">

        {/* Success Header */}
        <div className="text-center">
          <div className="text-6xl mb-4">
            🎉
          </div>

          <h1 className="text-3xl font-extrabold text-gray-900 mb-2">
            Payment Successful!
          </h1>

          <p className="text-gray-600 mb-6">
            Thank you for your purchase from{' '}
            <strong>{info.store_name}</strong>
          </p>
        </div>

        {/* Order Summary */}
        <div className="bg-gray-50 rounded-2xl p-6 mb-6">
          <p className="text-sm font-bold text-gray-500 uppercase mb-3">
            Order #{info.order_number}
          </p>

          <div className="space-y-2">
            {info.items?.map((item, index) => (
              <div
                key={`${item.product_id || item.name}-${index}`}
                className="flex justify-between gap-4"
              >
                <span className="text-gray-700">
                  {item.name} × {item.quantity}
                </span>

                <span className="font-bold whitespace-nowrap">
                  {formatCurrency(item.total, currency)}
                </span>
              </div>
            ))}

            <div className="border-t pt-2 mt-2 flex justify-between gap-4">
              <span>Subtotal</span>

              <span className="font-bold">
                {formatCurrency(info.subtotal || 0, currency)}
              </span>
            </div>

            <div className="flex justify-between gap-4">
              <span>Delivery Fee</span>

              <span className="font-bold">
                {formatCurrency(info.delivery_fee || 0, currency)}
              </span>
            </div>

            <div className="border-t pt-2 mt-2 flex justify-between gap-4 font-extrabold text-lg">
              <span>Total</span>

              <span>
                {formatCurrency(info.total_amount, currency)}
              </span>
            </div>
          </div>
        </div>

        {/* Delivery Information */}
        <div className="bg-purple-50 border border-purple-200 rounded-2xl p-5 mb-6 text-left">
          <h2 className="font-bold text-purple-900 mb-3">
            🚚 Delivery Information
          </h2>

          <div className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-gray-600">
                Method
              </span>

              <span className="font-bold text-right">
                {methodLabel}
              </span>
            </div>

            <div className="flex justify-between gap-3">
              <span className="text-gray-600">
                Zone
              </span>

              <span className="font-bold text-right">
                {deliveryZone}
              </span>
            </div>

            {!isPickup &&
              !isDigital &&
              addressText && (
                <div>
                  <p className="text-gray-600">
                    Delivery Address
                  </p>

                  <p className="font-bold mt-1">
                    {addressText}
                  </p>
                </div>
              )}

            {isPickup && (
              <div>
                <p className="text-gray-600">
                  Pickup Location
                </p>

                <p className="font-bold mt-1">
                  {info.pickup_address ||
                    shippingAddress.pickup_address ||
                    'Please contact the seller for pickup details.'}
                </p>
              </div>
            )}

            {isLocal && info.local_delivery_label && (
              <p className="font-semibold">
                {info.local_delivery_label}
              </p>
            )}

            {isDigital && (
              <p className="text-gray-600">
                Your digital products are available below.
              </p>
            )}

            {info.tracking_number && (
              <div className="border-t pt-2">
                <p className="text-gray-600">
                  Tracking Number
                </p>

                <p className="font-mono font-bold mt-1">
                  {info.tracking_number}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Digital Products */}
        {info.digital_files?.length > 0 && (
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-6 mb-6 text-left">
            <p className="font-bold text-purple-900 mb-3">
              ⚡ Your Digital Products — Download Now:
            </p>

            <div className="space-y-2">
              {info.digital_files.map((file, index) => (
                <a
                  key={`${file.url}-${index}`}
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 bg-purple-600 text-white py-3 px-4 rounded-xl font-bold hover:bg-purple-700"
                >
                  <span className="truncate">
                    📄 {file.name}
                  </span>

                  <span className="text-xs shrink-0">
                    DOWNLOAD ↓
                  </span>
                </a>
              ))}
            </div>

            <p className="text-xs text-purple-700 mt-3">
              💡 Bookmark this page — your downloads stay available here.
            </p>
          </div>
        )}

        {/* Buttons */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={downloadReceipt}
            className="block w-full bg-purple-600 text-white py-3.5 rounded-xl font-bold hover:bg-purple-700 text-center"
          >
            🧾 Download Receipt
          </button>

          <Link
            href={trackingURL}
            className="block bg-gray-900 text-white py-3.5 rounded-xl font-bold hover:bg-gray-800 text-center"
          >
            📦 Track Your Order
          </Link>

          <Link
            href="/marketplace"
            className="block text-purple-600 font-bold hover:underline text-center"
          >
            Continue Shopping
          </Link>

          <Link
            href="/marketplace/cart"
            className="block text-sm text-gray-600 font-bold hover:underline text-center"
          >
            View Remaining Cart Items
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto" />

            <p className="mt-4 text-gray-600">
              Loading...
            </p>
          </div>
        </div>
      }
    >
      <CheckoutSuccessContent />
    </Suspense>
  );
}