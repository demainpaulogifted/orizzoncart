import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');

  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = createAdminClient();
  const now = new Date().toISOString();

  const { data: expired, error } = await admin
    .from('merchants')
    .select('id')
    .not('maintenance_expires_at', 'is', null)
    .lt('maintenance_expires_at', now)
    .eq('payment_receiving_status', 'ACTIVE');

  if (error) {
    console.error('Maintenance cron lookup failed:', error);
    return NextResponse.json(
      { error: 'Maintenance check failed.' },
      { status: 500 }
    );
  }

  for (const merchant of expired || []) {
    const { error: updateError } = await admin
      .from('merchants')
      .update({
        payment_receiving_status: 'SUSPENDED',
        cart_status: 'LOCKED',
        checkout_status: 'DISABLED',
        maintenance_status: 'expired',
      })
      .eq('id', merchant.id);

    if (updateError) {
      console.error('Failed to suspend expired merchant:', merchant.id, updateError);
    }
  }

  return NextResponse.json({ suspended: expired?.length || 0 });
}
