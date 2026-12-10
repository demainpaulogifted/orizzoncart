import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import {
  validateProviderSupport, supportedCountries, type PaymentProvider,
} from '@/lib/payments/provider-capabilities';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getOwnedMerchant() {
  const auth = await createClient();
  const { data: { user }, error } = await auth.auth.getUser();
  if (error || !user) return { error: 'Please sign in again.', status: 401 as const };
  const activeId = (await cookies()).get('active_merchant_id')?.value;
  const admin = createAdminClient();
  const { data: merchants, error: mErr } = await admin
    .from('merchants')
    .select('id, user_id, country_code, currency_code, preferred_gateway, payout_method, bank_name, account_number')
    .eq('user_id', user.id);
  if (mErr) return { error: 'Could not verify your store.', status: 500 as const };
  const list = merchants || [];
  const merchant = list.find((m: any) => m.id === activeId) || list[0];
  if (!merchant) return { error: 'No active store was found for your account.', status: 404 as const };
  return { merchant, admin };
}

export async function GET() {
  try {
    const r = await getOwnedMerchant();
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status });
    const { merchant, admin } = r;
    const { data: creds, error } = await admin
      .from('merchant_payment_credentials')
      .select('provider, client_id, environment, last_verified_at, webhook_secret_ciphertext')
      .eq('merchant_id', merchant.id);
    if (error) throw error;
    const providers: Record<string, any> = {};
    for (const p of ['paystack', 'flutterwave', 'paypal'] as PaymentProvider[]) {
      const row = (creds || []).find((c: any) => c.provider === p);
      providers[p] = {
        configured: Boolean(row),
        public_key: row?.client_id || '',
        environment: row?.environment || null,
        last_verified_at: row?.last_verified_at || null,
        webhook_configured: Boolean(row?.webhook_secret_ciphertext),
        supported_here: validateProviderSupport(p, merchant.country_code, merchant.currency_code).ok,
        supported_countries: supportedCountries(p),
      };
    }
    return NextResponse.json({
      providers,
      preferred_gateway: merchant.preferred_gateway || null,
      payout_method: merchant.payout_method || null,
      country_code: merchant.country_code,
      currency_code: merchant.currency_code,
      orizzonpay_available: merchant.country_code === 'NG' && merchant.currency_code === 'NGN'
        && Boolean(merchant.bank_name && merchant.account_number),
    });
  } catch (e) {
    console.error('Payment settings load error:', e);
    return NextResponse.json({ error: 'Could not load payment settings.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const r = await getOwnedMerchant();
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status });
    const { merchant, admin } = r;
    const body = await request.json().catch(() => ({}));

    if (body.arrangement === 'orizzonpay') {
      if (!(merchant.country_code === 'NG' && merchant.currency_code === 'NGN' && merchant.bank_name && merchant.account_number)) {
        return NextResponse.json({ error: 'OrizzonPay requires a Nigerian NGN store with a bank account.' }, { status: 400 });
      }
      const { error } = await admin.from('merchants')
        .update({ payout_method: 'orizzonpay', preferred_gateway: 'paystack' }).eq('id', merchant.id);
      if (error) throw error;
      return NextResponse.json({ success: true, arrangement: 'orizzonpay' });
    }

    const provider = String(body.provider || '').toLowerCase() as PaymentProvider;
    if (!['paystack', 'flutterwave', 'paypal'].includes(provider)) {
      return NextResponse.json({ error: 'Unsupported provider.' }, { status: 400 });
    }
    const support = validateProviderSupport(provider, merchant.country_code, merchant.currency_code);
    if (!support.ok) return NextResponse.json({ error: support.reason }, { status: 400 });
    const { data: cred } = await admin.from('merchant_payment_credentials')
      .select('id').eq('merchant_id', merchant.id).eq('provider', provider).maybeSingle();
    if (!cred) return NextResponse.json({ error: `Connect your ${provider} credentials first.` }, { status: 400 });
    const { error } = await admin.from('merchants')
      .update({ preferred_gateway: provider, payout_method: 'own_keys' }).eq('id', merchant.id);
    if (error) throw error;
    return NextResponse.json({ success: true, provider });
  } catch (e) {
    console.error('Payment arrangement update error:', e);
    return NextResponse.json({ error: 'Could not update payment arrangement.' }, { status: 500 });
  }
}
