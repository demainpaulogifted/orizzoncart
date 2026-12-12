import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const admin = createAdminClient();

    const { data, error } = await admin
      .from('merchants')
      .select('id, store_name, store_slug, is_verified, country_code, currency_code, business_state, business_lga, business_address, business_postal_code, business_locations, cac_number, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Include merchants with a PRIMARY address OR additional locations.
    // (Old code required business_locations.length > 0, so US merchants
    // who only saved the primary location never showed up for review.)
    const merchants = (data || []).filter((m: any) =>
      (m.business_address && String(m.business_address).trim().length > 0) ||
      (Array.isArray(m.business_locations) && m.business_locations.length > 0)
    );

    const pending = merchants.filter((m: any) => !m.is_verified);
    const verified = merchants.filter((m: any) => m.is_verified);

    return NextResponse.json({ pending, verified });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}