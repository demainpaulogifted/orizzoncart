import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { decryptMerchantSecret } from '@/lib/payments/merchant-credentials';
import { safeEqualString, amountsMatchMajor } from '@/lib/payments/security';
import { markOrderPaid } from '@/lib/payments/settlement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    const verifHash = request.headers.get('verif-hash');
    if (!verifHash) return NextResponse.json({ error: 'Missing signature' }, { status: 401 });
    let event: any;
    try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Invalid payload' }, { status: 400 }); }
    const data = event?.data;
    const reference = String(data?.tx_ref || '');
    if (!reference || data?.meta?.type !== 'customer_order') {
      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }
    const admin = createAdminClient();
    const { data: order } = await admin.from('orders')
      .select('id, merchant_id, total_amount, currency, payment_intent_id, payment_status, payment_provider')
      .eq('payment_intent_id', reference).maybeSingle();
    if (!order) return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    if (order.payment_provider !== 'flutterwave') {
      return NextResponse.json({ error: 'Provider mismatch rejected.' }, { status: 409 });
    }
    const { data: credential } = await admin.from('merchant_payment_credentials')
      .select('webhook_secret_ciphertext, webhook_secret_iv, webhook_secret_auth_tag')
      .eq('merchant_id', order.merchant_id).eq('provider', 'flutterwave').maybeSingle();
    if (!credential?.webhook_secret_ciphertext) {
      return NextResponse.json({ error: 'Merchant webhook secret not configured.' }, { status: 401 });
    }
    const expectedHash = decryptMerchantSecret({
      secret_ciphertext: credential.webhook_secret_ciphertext,
      secret_iv: credential.webhook_secret_iv!,
      secret_auth_tag: credential.webhook_secret_auth_tag!,
    });
    if (!safeEqualString(expectedHash, verifHash)) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
    }
    if (event?.event !== 'charge.completed' || data?.status !== 'successful') {
      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }
    if (order.payment_status === 'paid') return NextResponse.json({ received: true }, { status: 200 });
    const currencyOk = String(data?.currency || '').toUpperCase() === String(order.currency || '').toUpperCase();
    const amountOk = amountsMatchMajor(data?.amount, Number(order.total_amount));
    const referenceOk = reference === order.payment_intent_id;
    if (!currencyOk || !amountOk || !referenceOk) {
      console.error('Flutterwave webhook mismatch:', { reference, currencyOk, amountOk });
      return NextResponse.json({ error: 'Payment amount or currency mismatch.' }, { status: 400 });
    }
    const result = await markOrderPaid(admin, order as any, {
      provider: 'flutterwave', eventKey: `webhook:${data.id}`, providerTransactionId: String(data.id),
    });
    return NextResponse.json({ received: true, duplicate: result.alreadyProcessed }, { status: 200 });
  } catch (e) {
    console.error('Flutterwave webhook error:', e);
    return NextResponse.json({ error: 'Webhook failed' }, { status: 500 });
  }
}
