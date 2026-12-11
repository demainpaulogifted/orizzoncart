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

type DailyStat = {
  date: string;
  visitors?: number;
  pageviews?: number;
  orders?: number;
  revenue?: number;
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
  daily?: DailyStat[];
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
  daily: [],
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

function DailySalesChart({ daily }: { daily: DailyStat[] }) {
  const entries = Array.isArray(daily)
    ? daily.filter((item) => item && typeof item.date === 'string')
    : [];

  const values = entries.map((item) => Number(item.revenue || 0));

  if (entries.length === 0) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
        <p className="text-sm font-medium text-slate-500">
          Daily sales history will appear here.
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Sales activity will be displayed as it is recorded.
        </p>
      </div>
    );
  }

  const w = 700;
  const h = 180;
  const padX = 12;
  const padTop = 20;
  const padBottom = 30;

  const maxValue = Math.max(...values, 1);
  const chartHeight = h - padTop - padBottom;
  const chartWidth = w - padX * 2;

  const coords = values.map((value, i) => {
    const x =
      entries.length === 1
        ? w / 2
        : padX + (i / (entries.length - 1)) * chartWidth;

    const y = h - padBottom - (value / maxValue) * chartHeight;

    return { x, y, value };
  });

  const path = coords
    .map((point, i) => `${i === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');

  const area =
    entries.length > 1
      ? `${path} L ${coords[coords.length - 1].x} ${
          h - padBottom
        } L ${coords[0].x} ${h - padBottom} Z`
      : '';

  const labelIndices = Array.from(
    new Set([
      0,
      Math.floor((entries.length - 1) / 4),
      Math.floor((entries.length - 1) / 2),
      Math.floor(((entries.length - 1) * 3) / 4),
      entries.length - 1,
    ])
  );

  function formatDate(value: string) {
    const parsed = new Date(`${value}T00:00:00`);

    if (Number.isNaN(parsed.getTime())) return value;

    return parsed.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  }

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-600">
          Daily sales performance
        </p>
        <span className="text-[10px] text-slate-400">
          {entries.length} recorded days
        </span>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-40 w-full"
          preserveAspectRatio="none"
          role="img"
          aria-label="Daily revenue chart"
        >
          {[0, 0.5, 1].map((fraction) => {
            const y = padTop + fraction * chartHeight;

            return (
              <line
                key={fraction}
                x1={padX}
                x2={w - padX}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity="0.08"
                strokeDasharray="4 4"
              />
            );
          })}

          <defs>
            <linearGradient
              id="realSalesGradient"
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {area && <path d={area} fill="url(#realSalesGradient)" />}

          {entries.length > 1 && (
            <path
              d={path}
              fill="none"
              stroke="#7c3aed"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {coords.map((point, i) => (
            <circle
              key={entries[i].date}
              cx={point.x}
              cy={point.y}
              r={entries.length === 1 ? 5 : 3}
              fill="#7c3aed"
              stroke="white"
              strokeWidth="1.5"
            />
          ))}

          {labelIndices.map((index) => (
            <text
              key={index}
              x={coords[index].x}
              y={h - 8}
              textAnchor={
                index === 0
                  ? 'start'
                  : index === entries.length - 1
                    ? 'end'
                    : 'middle'
              }
              fontSize="11"
              fill="currentColor"
              opacity="0.6"
            >
              {formatDate(entries[index].date)}
            </text>
          ))}
        </svg>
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
            localStorage.getItem(
              `orz_dashboard_guides_dismissed_${active.id}`
            ) === '1'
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
          headers: {
            'Cache-Control': 'no-cache',
          },
        });

        if (!response.ok) {
          throw new Error('Unable to load dashboard analytics');
        }

        const analytics = await response.json();

        if (!cancelled) {
          setStats({
            ...EMPTY_STATS,
            ...analytics,
            daily: Array.isArray(analytics.daily) ? analytics.daily : [],
          });
        }
      } catch (error) {
        if (
          cancelled ||
          (error instanceof Error && error.name === 'AbortError')
        ) {
          return;
        }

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
      <div className="mx-auto w-full max-w-5xl p-10 text-center">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-purple-100 border-t-purple-600" />
        <p className="mt-4 text-sm text-slate-500">
          Preparing your business dashboard...
        </p>
      </div>
    );
  }

  if (!merchant) {
    return (
      <div className="mx-auto w-full max-w-5xl rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h2 className="font-bold text-slate-900">
          Your merchant account could not be loaded.
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          Please sign in again or select your store.
        </p>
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
    (Array.isArray(merchant.business_locations) &&
      merchant.business_locations.length > 0)
  );

  const isVerified = !!merchant.is_verified && hasLocation;
  const isOnMarketplace = !!merchant.is_on_marketplace;

  const setupSteps = [
    {
      key: 'products',
      label: 'Add your first product',
      tip: 'Give customers something to buy.',
      href: '/dashboard/products/add',
      cta: 'Add Product',
      done: counts.products > 0,
    },
    {
      key: 'payments',
      label: 'Activate payments',
      tip: 'Start receiving money online.',
      href: '/dashboard/settings/payment',
      cta: 'Activate Payments',
      done: merchant.payment_receiving_status === 'ACTIVE',
    },
    {
      key: 'delivery',
      label: 'Set up delivery zones',
      tip: 'Tell customers where you deliver and the fee.',
      href: '/dashboard/settings/shipping',
      cta: 'Configure Delivery',
      done: !!merchant.shipping_mode,
    },
    {
      key: 'payout',
      label: 'Connect payout method',
      tip: 'Where your sales money goes.',
      href: '/dashboard/settings/payment',
      cta: 'Connect Payout',
      done: hasPayout,
    },
    {
      key: 'pages',
      label: 'Add a trust page',
      tip: 'Refund Policy or About page builds trust.',
      href: '/dashboard/pages',
      cta: 'Create Page',
      done: counts.pages > 0,
    },
    {
      key: 'location',
      label: 'Add business location',
      tip: 'Help customers find you.',
      href: '/dashboard/settings/verification',
      cta: 'Add Location',
      done: hasLocation,
    },
    {
      key: 'verify',
      label: 'Verify your business',
      tip: 'Required for marketplace visibility.',
      href: '/dashboard/settings/verification',
      cta: 'Verify Now',
      done: isVerified,
    },
    {
      key: 'marketplace',
      label: 'Go live on Marketplace',
      tip: 'Make your products discoverable.',
      href: '/dashboard/settings/marketplace',
      cta: 'Enable Marketplace',
      done: isOnMarketplace && isVerified,
    },
  ];

  const doneCount = setupSteps.filter((step) => step.done).length;
  const totalSteps = setupSteps.length;
  const progressPct = Math.round((doneCount / totalSteps) * 100);
  const nextStep = setupSteps.find((step) => !step.done) || null;
  const setupComplete = !nextStep;

  // QUICK ACTIONS
  // Invite & Earn is intentionally replaced here only.
  // The Invite & Earn banner below remains unchanged.
  const quickActions = [
    {
      href: '/dashboard/products/add',
      icon: '📦',
      label: 'Add Product',
      bg: 'bg-violet-100',
      iconBg: 'bg-violet-500',
    },
    {
      href: '/dashboard/orders',
      icon: '🛒',
      label: 'Orders',
      bg: 'bg-orange-50',
      iconBg: 'bg-orange-400',
    },
    {
      href: '/dashboard/settings/shipping',
      icon: '🚚',
      label: 'Delivery',
      bg: 'bg-emerald-50',
      iconBg: 'bg-emerald-500',
    },
    {
      href: '/dashboard/business-agent',
      icon: '🤖',
      label: 'Business AI',
      bg: 'bg-purple-50',
      iconBg: 'bg-purple-600',
    },
    {
      href: '/dashboard/settings/marketplace',
      icon: '🏪',
      label: 'Marketplace',
      bg: 'bg-indigo-50',
      iconBg: 'bg-indigo-500',
    },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 pb-24">
      {/* WELCOME */}
      <section className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-100">
        <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-xl">
          🏪
          <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-green-500 text-[8px] text-white ring-2 ring-white">
            ✓
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="text-xs text-slate-400">Welcome back,</span>
            <h1 className="truncate text-base font-extrabold text-slate-900">
              {(merchant.store_name || 'Your Store').toUpperCase()}
            </h1>
          </div>

          <p className="text-xs text-slate-500">
            <span
              className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${
                merchant.is_active !== false
                  ? 'bg-green-500'
                  : 'bg-slate-400'
              }`}
            />
            {merchant.is_active !== false
              ? 'Your store is active'
              : 'Your store is not fully active'}
          </p>
        </div>

        <Link
          href={storeUrl}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-3 py-2 text-xs font-bold text-purple-700"
        >
          ↗ View Store
        </Link>
      </section>

      {/* SETUP PROGRESS */}
      {!setupGuidesDismissed && !setupComplete && nextStep && (
        <section className="rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-100">
          <div className="mb-2 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500 transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <span className="shrink-0 text-xs font-semibold text-slate-400">
              {doneCount}/{totalSteps}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wide text-purple-600">
                Next step
              </p>
              <p className="text-sm font-bold text-slate-900">
                {nextStep.label}
              </p>
              <p className="text-xs text-slate-500">{nextStep.tip}</p>
            </div>

            <Link
              href={nextStep.href}
              className="shrink-0 rounded-xl bg-purple-600 px-3 py-2 text-xs font-bold text-white shadow-sm active:scale-95"
            >
              {nextStep.cta} →
            </Link>
          </div>
        </section>
      )}

      {!setupGuidesDismissed && setupComplete && (
        <section className="flex items-center gap-2 rounded-2xl bg-green-50 px-4 py-3 ring-1 ring-green-100">
          <span className="text-sm">✅</span>
          <p className="flex-1 text-sm font-semibold text-green-800">
            Store setup complete · {totalSteps}/{totalSteps}
          </p>
        </section>
      )}

      {/* REAL BUSINESS ANALYTICS */}
      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Business Performance
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Your store&apos;s recorded activity
            </p>
          </div>

          <Link
            href="/dashboard/analytics"
            className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-3 py-2 text-xs font-bold text-purple-700 hover:bg-purple-100"
          >
            More Insights →
          </Link>
        </div>

        {analyticsError ? (
          <div className="rounded-xl bg-slate-50 p-5 text-center">
            <p className="text-sm text-slate-500">
              Analytics temporarily unavailable.
            </p>
            <Link
              href="/dashboard/analytics"
              className="mt-2 inline-block text-xs font-semibold text-purple-600"
            >
              Open analytics →
            </Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {/* VISITORS */}
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-base">
                  👥
                </span>

                <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
                  {Number(stats.visitors || 0).toLocaleString()}
                </p>

                <p className="text-xs font-medium text-slate-500">Visitors</p>
              </div>

              {/* ORDERS */}
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-base">
                  🛍️
                </span>

                <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
                  {Number(stats.orders || 0).toLocaleString()}
                </p>

                <p className="text-xs font-medium text-slate-500">Orders</p>
              </div>

              {/* SALES */}
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-base">
                  💰
                </span>

                <p className="mt-2 truncate text-lg font-extrabold tracking-tight text-slate-900">
                  {formatCurrency(Number(stats.revenue || 0), merchant.currency_code || 'NGN')}
                </p>

                <p className="text-xs font-medium text-slate-500">
                  Confirmed Sales
                </p>
              </div>

              {/* CONVERSION */}
              <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-100 text-base">
                  📈
                </span>

                <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
                  {Number(stats.conversion_rate || 0).toFixed(1)}%
                </p>

                <p className="text-xs font-medium text-slate-500">
                  Conversion Rate
                </p>
              </div>
            </div>

            {/* DAILY CHART */}
            <DailySalesChart daily={stats.daily || []} />

            {/* DAILY / WEEK / MONTH SUMMARY */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-xs font-medium text-slate-500">Today</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {Number(stats.today_orders || 0)} orders
                </p>
                <p className="mt-1 text-sm font-semibold text-purple-700">
                  {formatCurrency(Number(stats.today_revenue || 0), merchant.currency_code || 'NGN')}
                </p>
              </div>

              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-xs font-medium text-slate-500">
                  This Week
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {Number(stats.week_orders || 0)} orders
                </p>
                <p className="mt-1 text-sm font-semibold text-purple-700">
                  {formatCurrency(Number(stats.week_revenue || 0), merchant.currency_code || 'NGN')}
                </p>
              </div>

              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-xs font-medium text-slate-500">
                  This Month
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {Number(stats.month_orders || 0)} orders
                </p>
                <p className="mt-1 text-sm font-semibold text-purple-700">
                  {formatCurrency(Number(stats.month_revenue || 0), merchant.currency_code || 'NGN')}
                </p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* QUICK ACTIONS - COMPACT */}
      <section className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-base">⚡</span>
          <h2 className="text-sm font-extrabold text-slate-900">
            Quick Actions
          </h2>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {quickActions.map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg ${action.bg} px-1 py-1.5 text-center transition-transform active:scale-95`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-md ${action.iconBg} text-xs text-white`}
              >
                {action.icon}
              </span>

              <span className="text-[9px] font-bold leading-tight text-slate-700">
                {action.label}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* INVITE & EARN - UNCHANGED */}
      <section className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-violet-100 to-purple-50 px-4 py-3 ring-1 ring-violet-100">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm">
          🎁
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-slate-900">
            Invite & Earn ₦1,500
          </p>
          <p className="text-xs text-slate-500">
            Earn ₦1,500 per activated store.
          </p>
        </div>

        <Link
          href="/invite/join"
          className="shrink-0 rounded-xl bg-purple-600 px-3 py-2 text-xs font-bold text-white"
        >
          Get Link →
        </Link>
      </section>

      <DashboardInviteBanner />
    </div>
  );
}