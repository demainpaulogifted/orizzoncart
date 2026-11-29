import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: NextRequest) {
try {
const body = await request.json();

const {
  merchant_id,
  session_id,
  path,
  source,
  referrer,
  device,
  duration,
  type,
} = body;

if (!merchant_id || !session_id) {
  return NextResponse.json({ ok: false }, { status: 400 });
}

const ua = request.headers.get('user-agent') || '';
if (/bot|crawl|spider|lighthouse|preview/i.test(ua)) {
  return NextResponse.json({ ok: true });
}

const admin = createAdminClient();

const { data: existing, error: lookupError } = await admin
  .from('store_sessions')
  .select('id, pages_viewed')
  .eq('session_id', session_id)
  .eq('merchant_id', merchant_id)
  .maybeSingle();

if (lookupError) throw lookupError;

if (existing) {
  const { error: updateError } = await admin
    .from('store_sessions')
    .update({
      pages_viewed:
        type === 'pageview'
          ? Number(existing.pages_viewed || 0) + 1
          : Number(existing.pages_viewed || 0),
      duration_sec: Math.max(0, Number(duration || 0)),
      last_seen: new Date().toISOString(),
      path,
    })
    .eq('id', existing.id)
    .eq('merchant_id', merchant_id);

  if (updateError) throw updateError;
} else if (type === 'pageview') {
  const { error: insertError } = await admin
    .from('store_sessions')
    .insert({
      merchant_id,
      session_id,
      path,
      source: source || 'Direct',
      referrer: referrer || null,
      device: device || null,
      duration_sec: Math.max(0, Number(duration || 0)),
      pages_viewed: 1,
    });

  if (insertError) throw insertError;
}

return NextResponse.json({ ok: true });

} catch (error) {
console.error('Visit tracking error:', error);
return NextResponse.json({ ok: false });
}
}