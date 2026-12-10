import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { encryptMerchantSecret } from '@/lib/payments/merchant-credentials';

export const dynamic = 'force-dynamic';

async function getActiveMerchant(request: NextRequest) {
  const authClient = await createClient();
  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser();

  if (authError || !user) {
    return { error: 'Authentication required.', status: 401 as const };
  }

  const admin = createAdminClient();
  const { data: merchants, error } = await admin
    .from('merchants')
    .select('id, country_code, currency_code, preferred_gateway, payout_method')
    .eq('user_id', user.id);

  if (error) throw error;

  const activeId = request.cookies.get('active_merchant_id')?.value;
  const merchant =
    (merchants || []).find((item: any) => item.id === activeId) ||
    ((merchants || []).length === 1 ? merchants[0] : null);

  if (!merchant) {
    return {
      error: 'Select a store you own before connecting a payment account.',
      status: 400 as const,
    };
  }

  return { admin, merchant };
}

export async function GET(request: NextRequest) {
  try {
    const result = await getActiveMerchant(request);

    if ('error' in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { admin, merchant } = result;

    const { data, error } = await admin
      .from('merchant_payment_credentials')
      .select('environment, last_verified_at')
      .eq('merchant_id', merchant.id)
      .eq('provider', 'flutterwave')
      .maybeSingle();

    if (error) throw error;

    return NextResponse.json({
      configured: Boolean(data),
      environment: data?.environment || null,
      last_verified_at: data?.last_verified_at || null,
      preferred_gateway: merchant.preferred_gateway || null,
    });
  } catch (error) {
    console.error('Flutterwave credential lookup failed:', error);
    return NextResponse.json(
      { error: 'Could not load Flutterwave connection status.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getActiveMerchant(request);

    if ('error' in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const { admin, merchant } = result;
    const body = await request.json();

    const secretKey = String(body.secret_key || '').trim();
    const currency = String(merchant.currency_code || 'USD').toUpperCase();

    if (!secretKey || secretKey.length < 20) {
      return NextResponse.json(
        { error: 'Enter a valid Flutterwave Secret Key.' },
        { status: 400 }
      );
    }

    const environment = secretKey.includes('_TEST-') ? 'sandbox' : 'live';

    if (
      !secretKey.startsWith('FLWSECK-') &&
      !secretKey.startsWith('FLWSECK_TEST-')
    ) {
      return NextResponse.json(
        { error: 'The key must be a Flutterwave Secret Key, not a public key.' },
        { status: 400 }
      );
    }

    // Verify the merchant's key directly with Flutterwave.
    const verification = await fetch(
      `https://api.flutterwave.com/v3/balances/${encodeURIComponent(currency)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      }
    );

    const verificationData = await verification.json().catch(() => null);

    if (
      !verification.ok ||
      verificationData?.status !== 'success'
    ) {
      return NextResponse.json(
        {
          error:
            verificationData?.message ||
            'Flutterwave could not verify this Secret Key for the store currency.',
        },
        { status: 400 }
      );
    }

    const encrypted = encryptMerchantSecret(secretKey);

    const { error: credentialError } = await admin
      .from('merchant_payment_credentials')
      .upsert(
        {
          merchant_id: merchant.id,
          provider: 'flutterwave',
          environment,
          client_id: '',
          secret_ciphertext: encrypted.secret_ciphertext,
          secret_iv: encrypted.secret_iv,
          secret_auth_tag: encrypted.secret_auth_tag,
          last_verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'merchant_id,provider' }
      );

    if (credentialError) throw credentialError;

    const { error: merchantError } = await admin
      .from('merchants')
      .update({
        preferred_gateway: 'flutterwave',
        payout_method: 'own_keys',
      })
      .eq('id', merchant.id);

    if (merchantError) throw merchantError;

    return NextResponse.json({
      success: true,
      configured: true,
      environment,
      currency,
      last_verified_at: new Date().toISOString(),
      preferred_gateway: 'flutterwave',
    });
  } catch (error) {
    console.error('Flutterwave credential save failed:', error);
    return NextResponse.json(
      { error: 'Could not securely save Flutterwave credentials.' },
      { status: 500 }
    );
  }
}
