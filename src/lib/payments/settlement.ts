import { assertOrderProvider } from './security';
import { sendOrderAlert } from '@/lib/notify';
import type { PaymentProvider } from './provider-capabilities';

/**
 * The ONLY function allowed to mark a customer order paid.
 * Provider isolation + idempotency ledger + exactly-once side effects.
 */
export async function markOrderPaid(
  admin: any,
  order: { id: string; merchant_id: string; payment_intent_id: string; payment_status: string; payment_provider?: string | null },
  opts: { provider: PaymentProvider; eventKey: string; providerTransactionId?: string | null }
): Promise<{ alreadyProcessed: boolean }> {
  assertOrderProvider(order, opts.provider);
  if (order.payment_status === 'paid') return { alreadyProcessed: true };

  const { error: eventError } = await admin.from('payment_events').insert({
    provider: opts.provider,
    event_key: opts.eventKey,
    order_id: order.id,
    reference: order.payment_intent_id,
  });
  if (eventError) {
    if ((eventError as any).code === '23505') return { alreadyProcessed: true };
    throw eventError;
  }

  let q = admin.from('orders')
    .update({
      payment_status: 'paid',
      status: 'processing',
      payment_method: opts.provider,
      ...(opts.providerTransactionId ? { provider_transaction_id: String(opts.providerTransactionId) } : {}),
    })
    .eq('id', order.id)
    .neq('payment_status', 'paid');
  q = opts.provider === 'paystack'
    ? q.or('payment_provider.eq.paystack,payment_provider.is.null')
    : q.eq('payment_provider', opts.provider);

  const { data: updated, error: updateError } = await q.select('id').maybeSingle();
  if (updateError) {
    await admin.from('payment_events').delete()
      .eq('provider', opts.provider).eq('event_key', opts.eventKey);
    throw updateError;
  }
  if (!updated) return { alreadyProcessed: true };

  const { data: full } = await admin.from('orders').select('*').eq('id', order.id).maybeSingle();
  if (full) {
    if (full.has_dropship_products && full.auto_fulfill_enabled !== false) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://orizzoncart.com.ng';
      fetch(`${appUrl}/api/dropshipping/fulfill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {}) },
        body: JSON.stringify({ orderId: full.id }),
      }).catch((e) => console.error('Auto-fulfillment failed:', e));
    }
    const { data: items } = await admin
      .from('order_items').select('product_name, quantity').eq('order_id', order.id);
    const itemList = (items || []).map((i: any) => `${i.product_name} x${i.quantity}`).join(', ');
    sendOrderAlert(order.merchant_id, full, itemList)
      .catch((e) => console.error('Order notification failed:', e));
  }
  return { alreadyProcessed: false };
}
