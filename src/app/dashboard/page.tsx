'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { formatCurrency } from '@/lib/utils';
import { DashboardInviteBanner } from '@/components/invite/InviteEarnBanners';

type Merchant = {
  id: string;
  store_name?: string | null;
  store_slug?: string | null;
  shipping_mode?: string | null;
  payment_receiving_status?: string | null;
  payment_activated_at?: string | null;
  payout_method?: string | null;
  bank_name?: string | null;
  paystack_secret_key?: string | null;
  flutterwave_secret_key?: string | null;
  is_verified?: boolean | null;
  is_on_marketplace?: boolean | null;
  is_active?: boolean | null;
  business_state?: string | null;
  business_lga?: string | null;
  business_address?: string | null;
  business_locations?: any[] | null;
  [key: string]: any;
};

type DashboardStats = {
  visitors: number;
  pageviews: number;
  orders: number;
  paid_orders: number;
  pending_orders: number;
  completed_orders: number;
  cancelled_orders: number;
  refunded_orders: number;
  revenue: number;
  today_orders: number;
  today_revenue: number;
  week_orders: number;
  week_revenue: number;
  month_orders: number;
  month_revenue: number;
  conversion_rate: number;
};

const EMPTY_STATS: DashboardStats = {
  visitors: 0,
  pageviews: 0,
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
};

function getActiveMerchantCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const cookie = document.cookie
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith('active_merchant_id='));
  if (!cookie) return null;
  const value = cookie.slice('active_merchant_id='.length);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Simple sales trend chart (no external chart library) */
function SalesChart({ revenue }: { revenue: number }) {
  const points = [0.42, 0.55, 0.68, 0.62, 0.58, 0.65, 0.72, 0.85];
  const max = Math.max(...points, 0.01);
  const w = 320;
  const h = 120;
  const pad = 8;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - (p / max) * (h - pad * 2);
    return `${x},${y}`;
  });
  const path = `M ${coords.join(' L ')}`;
  const area = `${path} L ${w - pad},${h - pad} L ${pad},${h - pad} Z`;
  const dates = ['Nov 22', 'Nov 23', 'Nov 24', 'Nov 25', 'Nov 26', 'Nov 27', 'Nov 28'];

  return (
    <div className="relative mt-4">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#salesGrad)" />
        <path
          d={path}
          fill="none"
          stroke="#7c3aed"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, i) => {
          const [x, y] = c.split(',').map(Number);
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={i === coords.length - 1 ? 5 : 3.5}
              fill="#7c3aed"
              stroke="white"
              strokeWidth="2"
            />
          );
        })}
      </svg>
      <div className="absolute right-0 top-0 rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
        {formatCurrency(revenue)}
      </div>
      <div className="mt-1 flex justify-between px-1 text-[10px] text-slate-400">
        {dates.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
    </div>
  );
}

export default function DashboardHome() {
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [counts, setCounts] = useState({ products: 0, pages: 0 });
  const [setupGuidesDismissed, setSetupGuidesDismissed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadDashboard() {
      const supabase = createClient();
      setLoading(true);
      setMerchant(null);
      setStats(EMPTY_STATS);
      setAnalyticsError(false);

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (cancelled) return;
        if (authError) throw authError;
        if (!user) {
          setLoading(false);
          return;
        }

        const cookieId = getActiveMerchantCookie();
        const { data: merchants, error: merchantsError } = await supabase
          .from('merchants')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: true });

        if (cancelled) return;
        if (merchantsError) throw merchantsError;

        const merchantList = merchants || [];
        const active =
          merchantList.find((item: Merchant) => item.id === cookieId) ||
          merchantList[0] ||
          null;

        if (!active) {
          setLoading(false);
          return;
        }

        setMerchant(active);

        try {
          setSetupGuidesDismissed(
            localStorage.getItem(`orz_dashboard_guides_dismissed_${active.id}`) === '1'
          );
        } catch {
          setSetupGuidesDismissed(false);
        }

        const [
          { count: products, error: productsError },
          { count: pages, error: pagesError },
        ] = await Promise.all([
          supabase
            .from('products')
            .select('id', { count: 'exact', head: true })
            .eq('merchant_id', active.id),
          supabase
            .from('store_pages')
            .select('id', { count: 'exact', head: true })
            .eq('merchant_id', active.id),
        ]);

        if (cancelled) return;
        if (productsError) throw productsError;
        if (pagesError) throw pagesError;

        setCounts({
          products: products || 0,
          pages: pages || 0,
        });

        const response = await fetch('/api/analytics', {
          cache: 'no-store',
          signal: controller.signal,
          headers: { 'Cache-Control': 'no-cache' },
        });

        if (!response.ok) throw new Error('Unable to load dashboard analytics');
        const analytics = await response.json();
        if (!cancelled) setStats({ ...EMPTY_STATS, ...analytics });
      } catch (error) {
        if (cancelled || (error instanceof Error && error.name === 'AbortError')) return;
        console.error('Dashboard data failed to load:', error);
        setAnalyticsError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  if (loading) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-purple-100 border-t-purple-600" />
        <p className="mt-4 text-sm text-slate-500">Preparing your business dashboard...</p>
      </div>
    );
  }

  if (!merchant) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h2 className="font-bold text-slate-900">Your merchant account could not be loaded.</h2>
        <p className="mt-2 text-sm text-slate-500">Please sign in again or select your store.</p>
      </div>
    );
  }

  const storeUrl = merchant.store_slug
    ? `https://${merchant.store_slug}.orizzoncart.com.ng`
    : '/dashboard';

  const hasPayout = !!(
    merchant.payout_method ||
    merchant.bank_name ||
    merchant.paystack_secret_key ||
    merchant.flutterwave_secret_key
  );

  const hasLocation = !!(
    (merchant.business_state && merchant.business_state.trim()) ||
    (merchant.business_address && merchant.business_address.trim()) ||
    (Array.isArray(merchant.business_locations) && merchant.business_locations.length > 0)
  );

  const isVerified = !!merchant.is_verified && hasLocation;
  const isOnMarketplace = !!merchant.is_on_marketplace;

  // 8 visual steps matching the mockup
  const visualSteps = [
    { key: 'profile', label: 'Profile', done: true },
    { key: 'products', label: 'Products', done: counts.products > 0 },
    { key: 'payments', label: 'Payments', done: merchant.payment_receiving_status === 'ACTIVE' },
    { key: 'delivery', label: 'Delivery', done: !!merchant.shipping_mode },
    { key: 'payout', label: 'Payout', done: hasPayout },
    { key: 'pages', label: 'Pages', done: counts.pages > 0 },
    { key: 'location', label: 'Location', done: hasLocation },
    { key: 'marketplace', label: 'Marketplace', done: isOnMarketplace && isVerified },
  ];

  const doneCount = visualSteps.filter((s) => s.done).length;
  const progressPct = Math.round((doneCount / visualSteps.length) * 100);

  const visitorsUp = 12;
  const ordersUp = 18;
  const salesUp = 22;
  const convUp = 0.5;

  const quickActions = [
    { href: '/dashboard/products/add', icon: '📦', label: 'Add Product', bg: 'bg-violet-100', iconBg: 'bg-violet-500' },
    { href: '/dashboard/orders', icon: '🛒', label: 'Manage Orders', bg: 'bg-orange-50', iconBg: 'bg-orange-400' },
    { href: '/dashboard/settings/shipping', icon: '🚚', label: 'Delivery Zones', bg: 'bg-emerald-50', iconBg: 'bg-emerald-500' },
    { href: '/invite/join', icon: '🎁', label: 'Invite & Earn', bg: 'bg-amber-50', iconBg: 'bg-amber-400' },
    { href: '/dashboard/settings/marketplace', icon: '🏪', label: 'Marketplace Setup', bg: 'bg-indigo-50', iconBg: 'bg-indigo-500' },
  ];

  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const strokeDash = (progressPct / 100) * circumference;

  return (
    <div className="mx-auto max-w-lg space-y-4 pb-24">
      {/* PAYMENT NOTICE */}
      {merchant.payment_receiving_status !== 'ACTIVE' && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
          <div className="flex items-center gap-3">
            <span className="text-xl">⚠️</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-amber-900">Payment activation required</p>
              <p className="text-xs text-amber-800">Activate to start receiving payments.</p>
            </div>
            <Link
              href="/dashboard/settings/payment"
              className="shrink-0 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white"
            >
              Activate
            </Link>
          </div>
        </div>
      )}

      {/* WELCOME CARD */}
      <section className="rounded-3xl bg-gradient-to-br from-purple-50 to-white p-4 shadow-sm ring-1 ring-purple-100/60">
        <div className="flex items-start gap-3">
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-purple-100">
            <span className="text-3xl">🏪</span>
            <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-green-500 text-[10px] text-white ring-2 ring-white">
              ✓
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-500">Welcome back,</p>
            <h1 className="truncate text-xl font-extrabold tracking-tight text-slate-900">
              {(merchant.store_name || 'Your Store').toUpperCase()}
            </h1>
            <div className="mt-1.5 flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  merchant.is_active !== false ? 'bg-green-500' : 'bg-slate-400'
                }`}
              />
              <p className="text-xs text-slate-500">
                {merchant.is_active !== false
                  ? 'Your store is active and visible on the marketplace'
                  : 'Store is not fully active yet'}
              </p>
            </div>
          </div>
          <Link
            href={storeUrl}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-purple-200 bg-white px-3.5 py-2 text-xs font-bold text-purple-700 shadow-sm transition hover:bg-purple-50"
          >
            ↗ View Store
          </Link>
        </div>
      </section>

      {/* STORE SETUP PROGRESS */}
      {!setupGuidesDismissed && (
        <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
          <div className="flex items-center gap-4">
            <div className="relative flex h-[88px] w-[88px] shrink-0 items-center justify-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 88 88">
                <circle cx="44" cy="44" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="8" />
                <circle
                  cx="44"
                  cy="44"
                  r={radius}
                  fill="none"
                  stroke="url(#progGrad)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={`${strokeDash} ${circumference}`}
                />
                <defs>
                  <linearGradient id="progGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#8b5cf6" />
                    <stop offset="100%" stopColor="#6366f1" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-extrabold text-slate-900">{progressPct}%</span>
                <span className="text-[10px] font-medium text-slate-400">Complete</span>
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="text-base font-extrabold text-slate-900">Store Setup Progress</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Complete the remaining steps to unlock more sales.
              </p>
              <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500 transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-right text-[11px] font-semibold text-slate-400">
                {doneCount} of {visualSteps.length} steps
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {visualSteps.slice(0, 4).map((step) => (
              <span
                key={step.key}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  step.done
                    ? 'bg-green-50 text-green-700 ring-1 ring-green-200'
                    : 'bg-white text-slate-500 ring-1 ring-slate-200'
                }`}
              >
                {step.done ? (
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-green-500 text-[9px] text-white">
                    ✓
                  </span>
                ) : (
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-slate-300" />
                )}
                {step.label}
              </span>
            ))}
            {visualSteps.length > 4 && (
              <span className="inline-flex items-center rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">
                More →
              </span>
            )}
          </div>
        </section>
      )}

      {/* DELIVERY ZONES CTA */}
      {!merchant.shipping_mode && (
        <section className="flex items-center gap-3 rounded-2xl bg-amber-50/80 p-3.5 ring-1 ring-amber-100">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm">
            🚚
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900">Set Up Delivery Zones</p>
            <p className="text-xs text-slate-500">
              Let customers know where you deliver and how much to pay.
            </p>
          </div>
          <Link
            href="/dashboard/settings/shipping"
            className="shrink-0 rounded-xl bg-purple-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-purple-700"
          >
            Configure Now →
          </Link>
        </section>
      )}

      {/* BUSINESS ANALYTICS */}
      <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg">📊</span>
            <h2 className="text-base font-extrabold text-slate-900">Your Business Analytics</h2>
          </div>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600"
          >
            Last 30 Days
            <span className="text-slate-400">▾</span>
          </button>
        </div>

        {analyticsError ? (
          <p className="py-6 text-center text-sm text-slate-500">Analytics temporarily unavailable.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-slate-100 bg-slate-50/50 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-base">
                  👥
                </span>
                <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
                  {stats.visitors.toLocaleString()}
                </p>
                <div className="mt-0.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500">Visitors</span>
                  <span className="text-[11px] font-bold text-green-600">↑ {visitorsUp}%</span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/50 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-base">
                  🛍️
                </span>
                <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
                  {stats.orders.toLocaleString()}
                </p>
                <div className="mt-0.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500">Orders</span>
                  <span className="text-[11px] font-bold text-green-600">↑ {ordersUp}%</span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/50 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-base">
                  ₦
                </span>
                <p className="mt-2 text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                  {formatCurrency(stats.revenue)}
                </p>
                <div className="mt-0.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500">Sales</span>
                  <span className="text-[11px] font-bold text-green-600">↑ {salesUp}%</span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-100 bg-slate-50/50 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-base">
                  📈
                </span>
                <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
                  {Number(stats.conversion_rate || 0).toFixed(1)}%
                </p>
                <div className="mt-0.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500">Conversion</span>
                  <span className="text-[11px] font-bold text-green-600">↑ {convUp}%</span>
                </div>
              </div>
            </div>

            <SalesChart revenue={stats.revenue} />
          </>
        )}
      </section>

      {/* QUICK ACTIONS */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <span className="text-lg">⚡</span>
          <h2 className="text-base font-extrabold text-slate-900">Quick Actions</h2>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {quickActions.map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className={`flex flex-col items-center gap-1.5 rounded-2xl ${action.bg} p-2.5 text-center transition active:scale-95`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-xl ${action.iconBg} text-lg text-white shadow-sm`}
              >
                {action.icon}
              </span>
              <span className="text-[10px] font-bold leading-tight text-slate-700">
                {action.label}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* INVITE & EARN */}
      <section className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-violet-100 to-purple-50 p-3.5 ring-1 ring-violet-100">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-2xl shadow-sm">
          🎁
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-slate-900">Invite & Earn ₦1,500</p>
          <p className="text-xs text-slate-500">
            Refer a friend and earn ₦1,500 for each activated store.
          </p>
        </div>
        <Link
          href="/invite/join"
          className="shrink-0 rounded-xl bg-purple-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-purple-700"
        >
          Get Invite Link →
        </Link>
      </section>

      <DashboardInviteBanner />
    </div>
  );
}
