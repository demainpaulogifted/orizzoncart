import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  try {
    const subscription = await request.json();
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;

    if (
      typeof endpoint !== 'string' ||
      !endpoint.startsWith('https://') ||
      typeof p256dh !== 'string' ||
      typeof auth !== 'string' ||
      endpoint.length > 4096
    ) {
      return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { error } = await admin
      .from('visitor_push_subscriptions')
      .upsert({ endpoint, p256dh, auth }, { onConflict: 'endpoint' });

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Visitor push subscription failed:', error);
    return NextResponse.json({ error: 'Subscription failed' }, { status: 500 });
  }
}
