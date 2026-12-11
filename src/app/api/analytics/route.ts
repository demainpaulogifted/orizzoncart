import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const EMPTY_ANALYTICS = {
visitors: 0,
pageviews: 0,
avg_duration: 0,
sources: [],
orders: 0,
paid_orders: 0,
pending_orders: 0,
completed_orders: 0,
cancelled_orders: 0,
refunded_orders: 0,
revenue: 0,
today_orders: 0,
today_revenue: 0,
week_orders: 0,
week_revenue: 0,
month_orders: 0,
month_revenue: 0,
conversion_rate: 0,
daily: [],
store_opened_at: null,
currency_code: null,
};

function startOfToday() {
const d = new Date();
d.setHours(0, 0, 0, 0);
return d;
}

function startOfWeek() {
const d = startOfToday();
const day = d.getDay();
d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
return d;
}

function startOfMonth() {
const d = startOfToday();
d.setDate(1);
return d;
}

function isQualifyingSale(order: any) {
return (
order.payment_status === 'paid' &&
order.status !== 'cancelled' &&
order.status !== 'refunded'
);
}

function sumRevenue(orders: any[]) {
return orders
.filter(isQualifyingSale)
.reduce((total, order) => total + Number(order.total_amount || 0), 0);
}

function dateKey(value: string | Date) {
const d = new Date(value);
return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function GET() {
try {
const supabase = await createClient();
const {
data: { user },
error: authError,
} = await supabase.auth.getUser();

if (authError || !user) {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

const cookieStore = await cookies();
const activeId = cookieStore.get('active_merchant_id')?.value;
const admin = createAdminClient();

const { data: merchants, error: merchantError } = await admin
  .from('merchants')
  .select('id, created_at, currency_code')
  .eq('user_id', user.id);

if (merchantError) throw merchantError;

const merchantList = merchants || [];
const active =
  merchantList.find((merchant: any) => merchant.id === activeId) ||
  merchantList[0];

if (!active) {
  return NextResponse.json(EMPTY_ANALYTICS);
}

const storeOpenedAt = active.created_at || new Date().toISOString();
const currencyCode = active.currency_code || 'NGN';

const [
  { data: sessions, error: sessionError },
  { data: orders, error: orderError },
] = await Promise.all([
  admin
    .from('store_sessions')
    .select('created_at, source, pages_viewed, duration_sec')
    .eq('merchant_id', active.id)
    .gte('created_at', storeOpenedAt)
    .order('created_at', { ascending: true }),

  admin
    .from('orders')
    .select('total_amount, created_at, status, payment_status')
    .eq('merchant_id', active.id)
    .gte('created_at', storeOpenedAt)
    .order('created_at', { ascending: true }),
]);

if (sessionError) throw sessionError;
if (orderError) throw orderError;

const sess = sessions || [];
const allOrders = orders || [];

const visitors = sess.length;
const pageviews = sess.reduce(
  (total: number, s: any) => total + Number(s.pages_viewed || 1),
  0
);

const avg_duration = visitors
  ? Math.round(
      sess.reduce(
        (total: number, s: any) => total + Number(s.duration_sec || 0),
        0
      ) / visitors
    )
  : 0;

const sourceMap = new Map<string, number>();
for (const s of sess) {
  const source = s.source || 'Direct';
  sourceMap.set(source, (sourceMap.get(source) || 0) + 1);
}

const sources = Array.from(sourceMap.entries())
  .map(([name, count]) => ({ name, count }))
  .sort((a, b) => b.count - a.count);

const todayStart = startOfToday();
const weekStart = startOfWeek();
const monthStart = startOfMonth();

const todayOrders = allOrders.filter(
  (o: any) => new Date(o.created_at) >= todayStart
);
const weekOrders = allOrders.filter(
  (o: any) => new Date(o.created_at) >= weekStart
);
const monthOrders = allOrders.filter(
  (o: any) => new Date(o.created_at) >= monthStart
);

const pendingOrders = allOrders.filter(
  (o: any) => o.payment_status === 'pending'
);
const completedOrders = allOrders.filter(
  (o: any) => o.status === 'delivered'
);
const cancelledOrders = allOrders.filter(
  (o: any) => o.status === 'cancelled'
);
const refundedOrders = allOrders.filter(
  (o: any) => o.status === 'refunded' || o.payment_status === 'refunded'
);

const qualifyingOrders = allOrders.filter(isQualifyingSale);

const visitorDaily = new Map<string, number>();
const orderDaily = new Map<string, number>();
const revenueDaily = new Map<string, number>();

for (const s of sess) {
  const key = dateKey(s.created_at);
  visitorDaily.set(key, (visitorDaily.get(key) || 0) + 1);
}

for (const o of allOrders) {
  const key = dateKey(o.created_at);
  orderDaily.set(key, (orderDaily.get(key) || 0) + 1);

  if (isQualifyingSale(o)) {
    revenueDaily.set(
      key,
      (revenueDaily.get(key) || 0) + Number(o.total_amount || 0)
    );
  }
}

// Build a daily series from store creation through today.
const daily: any[] = [];
const cursor = new Date(storeOpenedAt);
cursor.setHours(0, 0, 0, 0);

const today = startOfToday();
while (cursor <= today) {
  const key = dateKey(cursor);
  daily.push({
    date: key,
    visitors: visitorDaily.get(key) || 0,
    orders: orderDaily.get(key) || 0,
    revenue: revenueDaily.get(key) || 0,
  });
  cursor.setDate(cursor.getDate() + 1);
}

const conversion_rate = visitors
  ? Number(((allOrders.length / visitors) * 100).toFixed(2))
  : 0;

return NextResponse.json(
  {
    visitors,
    pageviews,
    avg_duration,
    sources,

    orders: allOrders.length,
    paid_orders: qualifyingOrders.length,
    pending_orders: pendingOrders.length,
    completed_orders: completedOrders.length,
    cancelled_orders: cancelledOrders.length,
    refunded_orders: refundedOrders.length,

    revenue: sumRevenue(allOrders),

    today_orders: todayOrders.length,
    today_revenue: sumRevenue(todayOrders),

    week_orders: weekOrders.length,
    week_revenue: sumRevenue(weekOrders),

    month_orders: monthOrders.length,
    month_revenue: sumRevenue(monthOrders),

    conversion_rate,
    daily,
    store_opened_at: storeOpenedAt,
    currency_code: currencyCode,
  },
  {
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  }
);

} catch (error) {
console.error('Analytics API error:', error);

return NextResponse.json(
  { error: 'Unable to load analytics.' },
  { status: 500 }
);

}
}