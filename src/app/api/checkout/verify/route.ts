import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { decryptMerchantSecret } from '@/lib/payments/merchant-credentials';
import { minorUnits } from '@/lib/payments/security';
import { verifyFlutterwaveTransaction, isFlutterwavePaymentValid } from '@/lib/payments/flutterwave-engine';
import { markOrderPaid } from '@/lib/payments/settlement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function verifyOrder(orderId: string | null, reference: string | null, transactionId: string | null) {
  const admin = createAdminClient();
  let query = admin.from('orders')
    .select('id, merchant_id, total_amount, currency, payment_intent_id, payment_status, payment_provider, provider_transaction_id');
  query = orderId ? query.eq('id', orderId) : query.eq('payment_intent_id', reference || '');
  const { data: order, error } = await query.maybeSingle();
  if (error || !order) return { status: 404, body: { error: 'Order not found.' } };
  if (!reference || order.payment_intent_id !== reference) return { status: 400, body: { error: 'Payment reference mismatch.' } };
  if (order.payment_status === 'paid') return { status: 200, body: { payment_status: 'paid', order_id: order.id } };

  const provider = String(order.payment_provider || '').toLowerCase();
  const { data: credential } = await admin.from('merchant_payment_credentials')
    .select('client_id, environment, secret_ciphertext, secret_iv, secret_auth_tag')
    .eq('merchant_id', order.merchant_id).eq('provider', provider).maybeSingle();

  if (provider === 'flutterwave') {
    if (!credential) return { status: 400, body: { error: 'Merchant Flutterwave credentials unavailable.' } };
    if (!transactionId) return { status: 200, body: { payment_status: order.payment_status, awaiting_confirmation: true } };
    const secret = decryptMerchantSecret(credential);
    const tx = await verifyFlutterwaveTransaction(secret, transactionId);
    if (!tx) return { status: 200, body: { payment_status: order.payment_status, awaiting_confirmation: true } };
    const valid = isFlutterwavePaymentValid(
      { reference, amount: Number(order.total_amount), currency: order.currency, transactionId }, tx
    );
    if (!valid) return { status: 400, body: { error: 'Flutterwave payment details could not be verified.' } };
    const result = await markOrderPaid(admin, order as any, {
      provider: 'flutterwave', eventKey: `verify:${transactionId}`, providerTransactionId: transactionId,
    });
    return { status: 200, body: { payment_status: 'paid', order_id: order.id, already: result.alreadyProcessed } };
  }

  if (provider === 'paystack') {
    let secret: string | null = credential ? decryptMerchantSecret(credential) : null;
    if (!secret) {
      const { data: merchant } = await admin.from('merchants')
        .select('payout_method, bank_name, account_number').eq('id', order.merchant_id).maybeSingle();
      if (merchant?.payout_method === 'orizzonpay' && merchant.bank_name && merchant.account_number) {
        const { data: keys } = await admin.from('platform_payment_keys')
          .select('secret_key').eq('gateway', 'paystack').maybeSingle();
        secret = keys?.secret_key || process.env.ORIZZONCART_PAY_SECRET_KEY || process.env.PLATFORM_PAYSTACK_SECRET_KEY || null;
      }
    }
    if (!secret) return { status: 400, body: { error: 'Merchant Paystack credentials unavailable.' } };
    const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store',
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.status || result.data?.status !== 'success') {
      return { status: 200, body: { payment_status: order.payment_status, awaiting_confirmation: true } };
    }
    const expected = minorUnits(Number(order.total_amount), String(order.currency || '').toUpperCase());
    if (result.data.reference !== reference ||
        Number(result.data.amount) !== expected ||
        String(result.data.currency || '').toUpperCase() !== String(order.currency || '').toUpperCase()) {
      return { status: 400, body: { error: 'Payment amount or currency mismatch.' } };
    }
    const settled = await markOrderPaid(admin, order as any, {
      provider: 'paystack', eventKey: `verify:${result.data.id || reference}`, providerTransactionId: String(result.data.id || ''),
    });
    return { status: 200, body: { payment_status: 'paid', order_id: order.id, already: settled.alreadyProcessed } };
  }

  return { status: 400, body: { error: 'This provider is verified through its dedicated return route.' } };
}

// Flutterwave hosted-checkout redirect lands here. Browser `status` is NEVER trusted.
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const reference = p.get('tx_ref') || p.get('reference');
  const orderId = p.get('order') || p.get('order_id');
  const transactionId = p.get('transaction_id');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
  const dest = new URL('/checkout/success', appUrl);
  if (orderId) dest.searchParams.set('order', orderId);
  if (reference) dest.searchParams.set('reference', reference);
  try {
    const { status, body } = await verifyOrder(orderId, reference, transactionId);
    if (status !== 200 || (body as any).payment_status !== 'paid') dest.searchParams.set('payment', 'pending');
    return NextResponse.redirect(dest);
  } catch (e) {
    console.error('Checkout verify redirect error:', e);
    dest.searchParams.set('payment', 'pending');
    return NextResponse.redirect(dest);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { status, body: result } = await verifyOrder(
      String(body.order_id || '') || null,
      String(body.reference || '') || null,
      body.transaction_id ? String(body.transaction_id) : null
    );
    return NextResponse.json(result, { status });
  } catch (e) {
    console.error('Checkout verify error:', e);
    return NextResponse.json({ error: 'Verification failed.' }, { status: 500 });
  }
}
