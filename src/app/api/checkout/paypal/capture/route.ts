import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { decryptMerchantSecret } from '@/lib/payments/merchant-credentials';
import { getPayPalToken, capturePayPalOrder, isPayPalCaptureValid, type PayPalEnv } from '@/lib/payments/paypal-engine';
import { markOrderPaid } from '@/lib/payments/settlement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const reference = p.get('reference');
  const paypalOrderId = p.get('token');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
  const redirect = (orderId: string | null, state: string) => {
    const dest = new URL('/checkout/success', appUrl);
    if (orderId) dest.searchParams.set('order', orderId);
    if (reference) dest.searchParams.set('reference', reference);
    dest.searchParams.set('payment', state);
    return NextResponse.redirect(dest);
  };
  try {
    if (!reference || !paypalOrderId) return redirect(null, 'pending');
    const admin = createAdminClient();
    const { data: order } = await admin.from('orders')
      .select('id, merchant_id, total_amount, currency, payment_intent_id, payment_status, payment_provider, provider_transaction_id')
      .eq('payment_intent_id', reference).maybeSingle();
    if (!order || order.payment_provider !== 'paypal') return redirect(order?.id || null, 'pending');
    if (order.provider_transaction_id && order.provider_transaction_id !== paypalOrderId) return redirect(order.id, 'pending');
    if (order.payment_status === 'paid') return redirect(order.id, 'paid');
    const { data: credential } = await admin.from('merchant_payment_credentials')
      .select('client_id, environment, secret_ciphertext, secret_iv, secret_auth_tag')
      .eq('merchant_id', order.merchant_id).eq('provider', 'paypal').maybeSingle();
    if (!credential) return redirect(order.id, 'pending');
    const env = (credential.environment === 'live' ? 'live' : 'sandbox') as PayPalEnv;
    const token = await getPayPalToken(credential.client_id, decryptMerchantSecret(credential), env);
    const captured = await capturePayPalOrder(token, env, paypalOrderId);
    const valid = isPayPalCaptureValid(
      { reference, orderId: order.id, amount: Number(order.total_amount), currency: String(order.currency || '').toUpperCase() },
      captured
    );
    if (!valid) {
      console.error('PayPal capture validation failed:', { reference, status: captured?.status });
      return redirect(order.id, 'pending');
    }
    const captureId = captured?.purchase_units?.[0]?.payments?.captures?.[0]?.id || paypalOrderId;
    await markOrderPaid(admin, order as any, { provider: 'paypal', eventKey: `capture:${captureId}`, providerTransactionId: captureId });
    return redirect(order.id, 'paid');
  } catch (e) {
    console.error('PayPal capture error:', e);
    return redirect(null, 'pending');
  }
}
