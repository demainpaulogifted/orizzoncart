import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { MerchantService } from '@/lib/services/merchant.service';
import { sendPlatformNewStoreAlert, sendMerchantWelcomeEmail } from '@/lib/notify';
import { cookies } from 'next/headers';
import { attributeStoreRegistration, INVITE_COOKIE } from '@/lib/invite';

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();

    if (
      !body.business_name?.trim() ||
      !body.store_name?.trim() ||
      !body.store_slug?.trim() ||
      !body.country_code ||
      !body.currency_code
    ) {
      return NextResponse.json(
        { error: 'Complete all required store and country details.' },
        { status: 400 }
      );
    }

    const isAvailable = await MerchantService.validateStoreSlug(body.store_slug);

    if (!isAvailable) {
      return NextResponse.json(
        { error: 'Store URL is already taken' },
        { status: 409 }
      );
    }

    const merchant = await MerchantService.create({
      user_id: user.id,
      business_name: body.business_name,
      store_name: body.store_name,
      store_slug: body.store_slug,
      merchant_type: body.merchant_type || 'physical',
      country_code: body.country_code,
      currency_code: body.currency_code,
    });

    try {
      await sendPlatformNewStoreAlert(merchant);
    } catch (notificationError) {
      // A notification delivery failure must never cancel a successful signup.
      console.error('New-store admin alert failed:', notificationError);
    }

    try {
      await sendMerchantWelcomeEmail(merchant);
    } catch (notificationError) {
      console.error('Merchant welcome email failed:', notificationError);
    }

    try {
      const jar = await cookies();
      const ref = body.referral_code || jar.get(INVITE_COOKIE)?.value || null;
      await attributeStoreRegistration(merchant.id, ref);
    } catch (e) {
      console.error('Invite attribution failed', e);
    }

    return NextResponse.json({ success: true, merchant }, { status: 201 });
  } catch (error: any) {
    console.error('Merchant creation failed:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create store' },
      { status: 500 }
    );
  }
}
