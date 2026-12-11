/**
 * Shared CJ supplier-order status/tracking mapping. Used by the manual
 * sync-tracking action AND the scheduled sync-orders cron — one implementation.
 * supplier_paid is set ONLY when CJ itself confirms a paid state/paymentDate.
 */
import { mapCjOrderStatus, isCjPaidStatus } from '@/lib/dropshipping/fulfillment';

const RANK: Record<string, number> = {
  pending: 0, awaiting_supplier_quote: 1, submitted: 2,
  awaiting_payment_approval: 3, processing: 4, shipped: 5, delivered: 6,
};

export function buildCjOrderUpdate(order: any, cjOrder: any, now = new Date()): Record<string, any> | null {
  if (!cjOrder) return null;
  const status = String(cjOrder.orderStatus || cjOrder.status || '');
  const mapped = mapCjOrderStatus(status);
  const paid = isCjPaidStatus(status) || Boolean(cjOrder.paymentDate);
  const fields: Record<string, any> = { supplier_order_synced_at: now.toISOString() };

  if (paid && !order.supplier_paid) {
    fields.supplier_paid = true;
    const pd = cjOrder.paymentDate ? Date.parse(String(cjOrder.paymentDate).replace(' ', 'T')) : NaN;
    fields.supplier_paid_at = Number.isFinite(pd) ? new Date(pd).toISOString() : now.toISOString();
  }
  const track = cjOrder.trackNumber ? String(cjOrder.trackNumber) : '';
  if (track) { fields.supplier_tracking_number = track; fields.tracking_number = track; }
  if (cjOrder.logisticName) fields.supplier_tracking_carrier = String(cjOrder.logisticName);

  const current = String(order.supplier_fulfillment_status || '');
  if (mapped === 'refund_required') {
    fields.supplier_fulfillment_status = mapped;
  } else if (mapped && (RANK[mapped] ?? -1) >= (RANK[current] ?? -1)) {
    fields.supplier_fulfillment_status = mapped;
  }
  if (mapped === 'shipped' && !order.supplier_shipped_at) {
    fields.supplier_shipped_at = now.toISOString(); fields.status = 'shipped';
  }
  if (mapped === 'delivered' && !order.supplier_delivered_at) {
    fields.supplier_delivered_at = now.toISOString(); fields.status = 'delivered';
  }
  return fields;
}

export function applyTrackingDetails(fields: Record<string, any>, tracking: any, now = new Date()): Record<string, any> {
  if (!tracking) return fields;
  if (tracking.lastMileCarrier) fields.supplier_tracking_carrier = String(tracking.lastMileCarrier);
  const status = String(tracking.trackingStatus || '').toLowerCase();
  if (status.includes('deliver')) {
    fields.supplier_fulfillment_status = 'delivered';
    fields.supplier_delivered_at = fields.supplier_delivered_at || now.toISOString();
    fields.status = 'delivered';
  } else if (status.includes('transit') || status.includes('picked') || status.includes('shipped')) {
    if (fields.supplier_fulfillment_status !== 'delivered') {
      fields.supplier_fulfillment_status = 'shipped';
      fields.supplier_shipped_at = fields.supplier_shipped_at || now.toISOString();
      fields.status = 'shipped';
    }
  }
  return fields;
}