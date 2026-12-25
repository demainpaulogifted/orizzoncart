'use client';
import { ListSkeleton } from '@/components/ui/Skeletons';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/format-currency';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Awaiting customer payment',
  awaiting_supplier_quote: 'Awaiting supplier quotation',
  awaiting_payment_approval: 'Awaiting supplier-payment approval',
  submitted: 'Submitted to CJ',
  supplier_paid: 'Supplier payment confirmed',
  processing: 'Processing at CJ',
  shipped: 'Shipped',
  delivered: 'Delivered',
  failed: 'Fulfilment failed',
  refund_required: 'Refund / dispute required',
  forwarded_to_supplier: 'Submitted to CJ',
  supplier_confirmed: 'Processing at CJ',
  not_applicable: 'Not applicable',
};

export default function DropshippingOrdersPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  useEffect(() => { fetchDropshipOrders(); }, []);

  async function fetchDropshipOrders() {
    setLoading(true);
    try {
      const res = await fetch('/api/dropshipping/orders');
      const data = await res.json();
      const withProfit = await Promise.all((data.orders || []).map(async (order: any) => {
        try {
          const itemsRes = await fetch(`/api/dropshipping/order-items?orderId=${order.id}`);
          const itemsData = await itemsRes.json();
          return { ...order, profit: itemsData.profit || { status: 'unresolved', profit: null } };
        } catch { return { ...order, profit: { status: 'unresolved', profit: null } }; }
      }));
      setOrders(withProfit);
    } catch (e: any) { toast.error(e.message); } finally { setLoading(false); }
  }

  async function callApi(path: string, orderId: string, extra: any = {}) {
    setBusy(orderId);
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId, ...extra }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed.');
      toast.success(data.nextStep || data.message || 'Done.');
      fetchDropshipOrders();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(''); }
  }

  function forward(order: any) {
    if (!confirm(`Submit order #${order.order_number} to CJ? ${order.supplier_sandbox ? '(SANDBOX - no real charges)' : 'A real CJ order will be created. Supplier payment still needs your approval unless auto-pay is enabled.'}`)) return;
    void callApi('/api/dropshipping/fulfill', order.id);
  }
  function approvePayment(order: any) {
    const freight = order.supplier_shipping_cost_usd != null ? `Freight: $${Number(order.supplier_shipping_cost_usd).toFixed(2)} USD. ` : '';
    if (!confirm(`Approve CJ supplier payment for order #${order.order_number}? ${freight}CJ will deduct the supplier total from your CJ balance. This cannot be undone.`)) return;
    void callApi('/api/dropshipping/fulfill', order.id, { approveSupplierPayment: true });
  }

  const statusColors: any = {
    pending: 'bg-yellow-100 text-yellow-800',
    awaiting_supplier_quote: 'bg-amber-100 text-amber-800',
    awaiting_payment_approval: 'bg-orange-100 text-orange-800',
    submitted: 'bg-blue-100 text-blue-800',
    forwarded_to_supplier: 'bg-blue-100 text-blue-800',
    supplier_paid: 'bg-indigo-100 text-indigo-800',
    supplier_confirmed: 'bg-indigo-100 text-indigo-800',
    processing: 'bg-indigo-100 text-indigo-800',
    shipped: 'bg-green-100 text-green-800',
    delivered: 'bg-emerald-100 text-emerald-800',
    failed: 'bg-red-100 text-red-800',
    refund_required: 'bg-red-100 text-red-800',
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <Link href="/dashboard/orders" className="text-purple-600 text-sm hover:underline">← Back to All Orders</Link>
        <h1 className="text-2xl font-bold mt-2">📦 Dropshipping Orders</h1>
        <p className="text-gray-500 text-sm mt-1">CJ supplier orders. Profit is calculated from immutable checkout cost, freight and exchange-rate snapshots.</p>
      </div>

      {loading ? <ListSkeleton />
      : orders.length === 0 ? (
        <div className="bg-white border rounded-xl p-10 text-center">
          <p className="text-gray-500">No dropshipping orders yet</p>
          <p className="text-sm text-gray-400 mt-2">Orders with supplier products will appear here</p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const currency = order.currency_code || order.currency;
            const status = order.supplier_fulfillment_status || 'pending';
            const profit = order.profit || { status: 'unresolved' };
            const canForward = order.payment_status === 'paid' && ['pending', 'awaiting_supplier_quote', 'failed'].includes(status);
            const canApprove = status === 'awaiting_payment_approval' || (status === 'submitted' && !order.supplier_paid);
            const canSync = !!order.supplier_order_id;
            // A paid order still at 'pending' is awaiting CJ submission, not customer payment.
            const statusLabel = status === 'pending' && order.payment_status === 'paid'
              ? 'Awaiting CJ submission'
              : (STATUS_LABELS[status] || status.replace(/_/g, ' '));
            return (
              <div key={order.id} className="bg-white border rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="font-bold">Order #{order.order_number} {order.supplier_sandbox && <span className="ml-1 text-[10px] font-bold bg-gray-200 text-gray-700 px-2 py-0.5 rounded-full">SANDBOX</span>}</p>
                    <p className="text-xs text-gray-500">{new Date(order.created_at).toLocaleString()} • {order.customer_name}</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-bold ${statusColors[status] || 'bg-gray-100 text-gray-800'}`}>
                    {statusLabel.toUpperCase()}
                  </span>
                </div>

                {profit.status === 'verified' ? (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                    <p className="text-sm font-bold text-green-900">Verified profit: {formatCurrency(profit.profit, currency)}</p>
                    <p className="text-xs text-green-700 mt-1">Goods {formatCurrency(profit.goodsCost, currency)} + freight {formatCurrency(profit.freightCost, currency)} · {profit.note}</p>
                  </div>
                ) : profit.status === 'estimated' ? (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                    <p className="text-sm font-bold text-blue-900">Estimated profit: {formatCurrency(profit.profit, currency)}</p>
                    <p className="text-xs text-blue-700 mt-1">{profit.note}</p>
                  </div>
                ) : (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
                    <p className="text-sm font-bold text-amber-900">Profit not yet verified</p>
                    <p className="text-xs text-amber-800 mt-1">{profit.note || 'Cost, freight or exchange-rate snapshots are unresolved. Final profit is never shown until they are recorded.'}</p>
                  </div>
                )}

                {order.supplier_fulfillment_error && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">⚠️ {order.supplier_fulfillment_error}</p>
                )}

                <div className="text-sm text-gray-600">
                  <p><strong>Customer:</strong> {order.customer_email} • {order.customer_phone}</p>
                  <p><strong>Delivery address:</strong> {order.shipping_address?.address_line1}, {order.shipping_address?.city}, {order.shipping_address?.state}</p>
                  {order.supplier_shipping_method && <p><strong>CJ method:</strong> {order.supplier_shipping_method} {order.supplier_shipping_cost_usd != null && <>(${Number(order.supplier_shipping_cost_usd).toFixed(2)} USD)</>}</p>}
                  {order.supplier_order_id && <p><strong>CJ order:</strong> <span className="font-mono text-xs">{order.supplier_order_id}</span></p>}
                </div>

                {order.supplier_tracking_number && (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                    <p className="text-xs font-bold text-green-800 mb-1">Tracking Number</p>
                    <p className="text-sm font-mono font-bold text-green-900">{order.supplier_tracking_number}</p>
                  </div>
                )}

                <div className="flex gap-2 flex-wrap">
                  {order.payment_status !== 'paid' && <span className="px-4 py-2 bg-yellow-100 text-yellow-900 text-xs font-bold rounded-lg">Awaiting verified customer payment</span>}
                  {canForward && (
                    <button onClick={() => forward(order)} disabled={busy === order.id}
                      className="px-4 py-2 bg-purple-600 text-white text-xs font-bold rounded-lg hover:bg-purple-700 disabled:opacity-50">
                      {busy === order.id ? 'Working…' : status === 'failed' ? '🔁 Retry CJ Submission' : '🚀 Submit to CJ'}
                    </button>
                  )}
                  {canApprove && (
                    <>
                      <button onClick={() => approvePayment(order)} disabled={busy === order.id}
                        className="px-4 py-2 bg-orange-600 text-white text-xs font-bold rounded-lg hover:bg-orange-700 disabled:opacity-50">
                        ✅ Approve Supplier Payment
                      </button>
                      <button onClick={() => callApi('/api/dropshipping/mark-paid', order.id)} disabled={busy === order.id}
                        className="px-4 py-2 bg-gray-100 text-gray-800 text-xs font-bold rounded-lg hover:bg-gray-200 disabled:opacity-50">
                        💳 I paid in My CJ — verify
                      </button>
                    </>
                  )}
                  {canSync && (
                    <button onClick={() => callApi('/api/dropshipping/sync-tracking', order.id)} disabled={busy === order.id}
                      className="px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-lg hover:bg-blue-700 disabled:opacity-50">
                      {busy === order.id ? 'Syncing…' : '🔄 Sync Tracking'}
                    </button>
                  )}
                  {order.supplier_paid && <span className="px-4 py-2 bg-green-100 text-green-800 text-xs font-bold rounded-lg">Supplier payment confirmed by CJ</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}