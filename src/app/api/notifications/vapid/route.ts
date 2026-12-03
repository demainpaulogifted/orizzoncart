import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function GET() {
  try {
    const admin = createAdminClient();

    const { data, error } = await admin
      .from('platform_settings')
      .select('vapid_public')
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('VAPID public key lookup failed:', error);
      return NextResponse.json(
        { error: 'Push notifications are temporarily unavailable.' },
        { status: 503 }
      );
    }

    if (!data?.vapid_public) {
      return NextResponse.json(
        { error: 'Push notifications have not been configured.' },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { publicKey: data.vapid_public },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('VAPID endpoint failed:', error);
    return NextResponse.json(
      { error: 'Push notifications are temporarily unavailable.' },
      { status: 503 }
    );
  }
}
