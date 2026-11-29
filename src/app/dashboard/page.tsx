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
  business_state?: string | null;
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

function MetricCard({
  label,
  value,
  detail,
  icon,
  accent,
}: {
  label: string;
  value: string | number;
  detail?: string;
  icon: string;
  accent: string;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <span
          className={`flex h-9 w-9 items-center justify-center rounded-xl text-lg ${accent}`}
        >
          {icon}
        </span>
      </div>
      <p className="mt-3 break-words text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
        {value}
      </p>
      {detail && (
        <p className="mt-1 text-xs text-slate-500">{detail}</p>
      )}
    </div>
  );
}

function PerformanceCard({
  title,
  orders,
  sales,
  accent,
}: {
  title: string;
  orders: number;
  sales: number;
  accent: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className={`text-xs font-bold ${accent}`}>{title}</p>
      <p className="mt-2 break-words text-lg font-extrabold text-slate-900">
        {formatCurrency(sales)}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        {orders} {orders === 1 ? 'order' : 'orders'}
      </p>
    </div>
  );
}

export default function DashboardHome() {
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [counts, setCounts] = useState({ products: 0, pages: 0 });

  const [showSteps, setShowSteps] = useState(false);
  const [showMarketplaceSteps, setShowMarketplaceSteps] = useState(false);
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

        const { data: merchants, error: merchantsError } =
          await supabase
            .from('merchants')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: true });

        if (cancelled) return;
        if (merchantsError) throw merchantsError;

        const merchantList = merchants || [];

        const active =
          merchantList.find(
            (item: Merchant) => item.id === cookieId
          ) ||
          merchantList[0] ||
          null;

        if (!active) {
          setLoading(false);
          return;
        }

        setMerchant(active);

        // Persistent dismissal, separately stored for each merchant.
        try {
          const key = `orz_dashboard_guides_dismissed_${active.id}`;
          setSetupGuidesDismissed(localStorage.getItem(key) === '1');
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

        if (!response.ok) {
          throw new Error('Unable to load dashboard analytics');
        }

        const analytics = await response.json();

        if (!cancelled) {
          setStats({
            ...EMPTY_STATS,
            ...analytics,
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

  function dismissGuides() {
    if (!merchant) return;

    setSetupGuidesDismissed(true);

    try {
      localStorage.setItem(
        `orz_dashboard_guides_dismissed_${merchant.id}`,
        '1'
      );
    } catch {}
  }

  function restoreGuides() {
    if (!merchant) return;

    setSetupGuidesDismissed(false);

    try {
      localStorage.removeItem(
        `orz_dashboard_guides_dismissed_${merchant.id}`
      );
    } catch {}
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-10 text-center">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-purple-100 border-t-purple-600" />
        <p className="mt-4 text-sm text-slate-500">
          Preparing your business dashboard...
        </p>
      </div>
    );
  }

  if (!merchant) {
    return (
      <div className="mx-auto max-w-5xl rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <h2 className="font-bold text-slate-900">
          Your merchant account could not be loaded.
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          Please sign in again or select your store.
        </p>
      </div>
    );
  }

  const canDismissSetup = Boolean(merchant.payment_activated_at);

  const storeUrl = merchant.store_slug
    ? `https://${merchant.store_slug}.orizzoncart.com.ng`
    : '/dashboard';

  const hasPayout = !!(
    merchant.payout_method ||
    merchant.bank_name ||
    merchant.paystack_secret_key ||
    merchant.flutterwave_secret_key
  );

  const storeSteps = [
    {
      done: true,
      title: 'Create your store',
      tip: 'Your store has been created.',
      href: storeUrl,
      cta: 'View Store',
    },
    {
      done: counts.products > 0,
      title: 'Add your first product',
      tip: 'Give customers something to discover.',
      href: '/dashboard/products/add',
      cta: 'Add Product',
    },
    {
      done: !!merchant.shipping_mode,
      title: 'Set delivery zones',
      tip: 'Configure how customers receive their orders.',
      href: '/dashboard/settings/shipping',
      cta: 'Set Delivery',
    },
    {
      done: counts.pages > 0,
      title: 'Add a trust page',
      tip: 'A Refund Policy or About page builds trust.',
      href: '/dashboard/pages',
      cta: 'Create Page',
    },
    {
      done: merchant.payment_receiving_status === 'ACTIVE',
      title: 'Activate payments',
      tip: 'Activate your payment receiving account.',
      href: '/dashboard/settings/payment',
      cta: 'Activate',
    },
    {
      done: hasPayout,
      title: 'Connect payout method',
      tip: 'Configure where your business receives money.',
      href: '/dashboard/settings/payment',
      cta: 'Connect',
    },
  ];

  const storeDoneCount = storeSteps.filter((step) => step.done).length;

  const storeProgress = Math.min(
    Math.round((storeDoneCount / storeSteps.length) * 80),
    80
  );

  const storeComplete = storeDoneCount === storeSteps.length;

  const hasLocation = !!(
    (merchant.business_state && merchant.business_state.trim()) ||
    (merchant.business_address && merchant.business_address.trim()) ||
    (Array.isArray(merchant.business_locations) &&
      merchant.business_locations.length > 0)
  );

  const isVerified = !!merchant.is_verified && hasLocation;
  const isOnMarketplace = !!merchant.is_on_marketplace;

  let marketplaceProgress = 0;

  if (hasLocation) marketplaceProgress += 7;
  if (isVerified) marketplaceProgress += 7;
  if (isOnMarketplace && isVerified) marketplaceProgress += 6;

  marketplaceProgress = Math.min(marketplaceProgress, 20);

  const marketplaceDone = marketplaceProgress === 20;

  const pendingSetup = storeSteps.filter((step) => !step.done).length;

  const quickActions = [
    {
      href: '/dashboard/products/add',
      icon: '📦',
      label: 'Add Product',
      tint: 'bg-violet-50',
      border: 'border-violet-100',
    },
    {
      href: '/dashboard/orders',
      icon: '🛒',
      label: 'Manage Orders',
      tint: 'bg-orange-50',
      border: 'border-orange-100',
    },
    {
      href: '/dashboard/settings/shipping',
      icon: '🚚',
      label: 'Delivery Zones',
      tint: 'bg-emerald-50',
      border: 'border-emerald-100',
    },
    {
      href: '/invite/join',
      icon: '🎁',
      label: 'Invite & Earn',
      tint: 'bg-amber-50',
      border: 'border-amber-100',
    },
    {
      href: '/dashboard/settings/marketplace',
      icon: '🏪',
      label: 'Marketplace Setup',
      tint: 'bg-indigo-50',
      border: 'border-indigo-100',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">

      {/* WELCOME */}
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-purple-50 text-3xl">
              🏪
            </div>

            <div className="min-w-0">
              <p className="text-sm text-slate-500">Welcome back,</p>
              <h1 className="mt-1 break-words text-xl font-extrabold text-slate-900 sm:text-2xl">
                {merchant.store_name || 'Your Store'}
              </h1>

              <div className="mt-2 flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    merchant.is_active
                      ? 'bg-green-500'
                      : 'bg-slate-400'
                  }`}
                />
                <p className="text-xs text-slate-500">
                  {merchant.is_active
                    ? 'Store active'
                    : 'Store status'}
                </p>
              </div>
            </div>
          </div>

          <Link
            href={storeUrl}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 text-sm font-bold text-purple-700 transition hover:bg-purple-100"
          >
            ↗ View Store
          </Link>
        </div>
      </section>

      {/* STORE SETUP */}
      {!setupGuidesDismissed && (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="p-5 sm:p-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex shrink-0 flex-col items-center justify-center rounded-2xl bg-purple-50 p-5 sm:w-36">
                <p className="text-3xl font-extrabold text-purple-700">
                  {storeProgress}%
                </p>
                <p className="text-xs font-medium text-slate-500">
                  Setup complete
                </p>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-purple-700">
                      Your business
                    </p>
                    <h2 className="mt-1 text-lg font-extrabold text-slate-900">
                      {storeComplete
                        ? 'Store setup complete'
                        : 'Store setup progress'}
                    </h2>
                  </div>

                  <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
                    {storeDoneCount} of {storeSteps.length}
                  </span>
                </div>

                <p className="mt-2 text-sm text-slate-500">
                  Complete the remaining steps to unlock more opportunities.
                </p>

                <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-purple-600 transition-all duration-500"
                    style={{ width: `${storeProgress}%` }}
                  />
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {storeSteps.map((step, index) => (
                    <span
                      key={step.title}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                        step.done
                          ? 'border-green-100 bg-green-50 text-green-700'
                          : 'border-purple-100 bg-purple-50 text-purple-700'
                      }`}
                    >
                      {step.done ? '✓' : index + 1}
                      {step.title}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="text-xs text-slate-500">
                {storeComplete
                  ? 'Your essential store setup is complete.'
                  : `${pendingSetup} setup ${
                      pendingSetup === 1 ? 'task' : 'tasks'
                    } remaining.`}
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowSteps(!showSteps)}
                  className="rounded-xl border border-purple-200 bg-purple-50 px-4 py-2.5 text-xs font-bold text-purple-700"
                >
                  {showSteps ? 'Hide steps ↑' : 'View steps ↓'}
                </button>

                {canDismissSetup && (
                  <button
                    type="button"
                    onClick={dismissGuides}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-50"
                  >
                    Hide guides
                  </button>
                )}
              </div>
            </div>

            {showSteps && (
              <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
                {storeSteps.map((step, index) => (
                  <div
                    key={step.title}
                    className={`flex items-center gap-3 rounded-2xl border p-3 ${
                      step.done
                        ? 'border-green-100 bg-green-50/50'
                        : 'border-slate-100 bg-slate-50'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                        step.done
                          ? 'bg-green-500 text-white'
                          : 'bg-white text-slate-500 ring-1 ring-slate-200'
                      }`}
                    >
                      {step.done ? '✓' : index + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-800">
                        {step.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {step.done ? 'Completed' : step.tip}
                      </p>
                    </div>

                    <Link
                      href={step.href}
                      className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold ${
                        step.done
                          ? 'border border-green-200 bg-white text-green-700'
                          : 'bg-purple-600 text-white'
                      }`}
                    >
                      {step.done ? 'View' : step.cta}
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          {storeComplete && (
            <div className="border-t border-green-100 bg-green-50/50 px-5 py-3">
              <p className="text-xs font-semibold text-green-700">
                ✓ All essential store setup requirements completed.
              </p>
            </div>
          )}
        </section>
      )}

      {/* RESTORE GUIDES */}
      {setupGuidesDismissed && canDismissSetup && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={restoreGuides}
            className="rounded-xl border border-purple-200 bg-white px-4 py-2 text-xs font-bold text-purple-700 hover:bg-purple-50"
          >
            Show store guides ↑
          </button>
        </div>
      )}

      {/* MARKETPLACE SETUP */}
      {!setupGuidesDismissed && (
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-orange-600">
                Optional growth opportunity
              </p>
              <h2 className="mt-1 text-lg font-extrabold text-slate-900">
                Marketplace visibility
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-500">
                Reach more customers by making your business discoverable on OrizzonCart Marketplace.
              </p>
            </div>

            <div className="shrink-0 rounded-2xl bg-orange-50 px-5 py-4 text-center">
              <p className="text-2xl font-extrabold text-purple-700">
                {marketplaceProgress}%
              </p>
              <p className="text-xs text-slate-500">of 20%</p>
            </div>
          </div>

          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-orange-400 transition-all duration-500"
              style={{
                width: `${(marketplaceProgress / 20) * 100}%`,
              }}
            />
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {marketplaceDone
                ? 'Marketplace requirements completed.'
                : 'Optional. Your own store can operate without completing these steps.'}
            </p>

            <button
              type="button"
              onClick={() => setShowMarketplaceSteps(!showMarketplaceSteps)}
              className="shrink-0 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-xs font-bold text-orange-700"
            >
              {showMarketplaceSteps ? 'Hide ↑' : 'Explore ↓'}
            </button>
          </div>

          {showMarketplaceSteps && (
            <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
              {[
                {
                  done: hasLocation,
                  title: 'Add business location',
                  href: '/dashboard/settings/verification',
                  cta: 'Add location',
                  description: 'Help nearby customers discover your business.',
                },
                {
                  done: isVerified,
                  title: 'Admin verification',
                  href: null,
                  cta: '',
                  description: hasLocation
                    ? 'Your submitted location awaits verification if not yet approved.'
                    : 'Submit your business location first.',
                },
                {
                  done: isOnMarketplace && isVerified,
                  title: 'List and sync products',
                  href: '/dashboard/settings/marketplace',
                  cta: 'Marketplace',
                  description: 'Make eligible products discoverable on Marketplace.',
                },
              ].map((step, index) => (
                <div
                  key={step.title}
                  className={`flex items-center gap-3 rounded-2xl border p-3 ${
                    step.done
                      ? 'border-green-100 bg-green-50/50'
                      : 'border-slate-100 bg-slate-50'
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                      step.done
                        ? 'bg-green-500 text-white'
                        : 'bg-white text-slate-500 ring-1 ring-slate-200'
                    }`}
                  >
                    {step.done ? '✓' : index + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-800">
                      {step.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {step.done ? 'Completed' : step.description}
                    </p>
                  </div>

                  {!step.done && step.href && (
                    <Link
                      href={step.href}
                      className="shrink-0 rounded-xl bg-purple-600 px-3 py-2 text-xs font-bold text-white"
                    >
                      {step.cta}
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}

          {marketplaceDone && (
            <div className="mt-4 rounded-2xl border border-green-100 bg-green-50/50 p-3 text-center text-xs font-bold text-green-700">
              Marketplace setup complete.
            </div>
          )}
        </section>
      )}

      {/* DELIVERY SETUP PROMPT */}
      <Link
        href="/dashboard/settings/shipping"
        className="group flex flex-col gap-4 rounded-3xl border border-orange-100 bg-orange-50/50 p-5 transition hover:border-orange-200 sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm">
            🚚
          </div>
          <div className="min-w-0">
            <h2 className="font-extrabold text-slate-900">
              Delivery Zones
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Configure where you deliver and how much customers pay.
            </p>
          </div>
        </div>

        <span className="inline-flex shrink-0 items-center justify-center rounded-xl bg-purple-600 px-5 py-3 text-sm font-bold text-white transition group-hover:bg-purple-700">
          Configure →
        </span>
      </Link>

      {/* ANALYTICS */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-purple-700">
              Business performance
            </p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              Your Business Analytics
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Performance summary for your store
            </p>
          </div>

          <Link
            href="/dashboard/analytics"
            className="inline-flex items-center justify-center rounded-xl border border-purple-200 bg-purple-50 px-4 py-2.5 text-xs font-bold text-purple-700 hover:bg-purple-100"
          >
            Full analytics →
          </Link>
        </div>

        {analyticsError && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Analytics could not be refreshed. Please reload the dashboard.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label="Visitors"
            value={stats.visitors.toLocaleString()}
            detail="Last 30 days"
            icon="👥"
            accent="bg-violet-50 text-violet-700"
          />

          <MetricCard
            label="Orders"
            value={stats.orders.toLocaleString()}
            detail={`${stats.pending_orders} pending payment`}
            icon="🛍️"
            accent="bg-green-50 text-green-700"
          />

          <MetricCard
            label="Sales"
            value={formatCurrency(stats.revenue)}
            detail="Paid, non-refunded orders"
            icon="₦"
            accent="bg-amber-50 text-amber-700"
          />

          <MetricCard
            label="Conversion"
            value={`${stats.conversion_rate.toFixed(1)}%`}
            detail="Last 30 days"
            icon="↗"
            accent="bg-blue-50 text-blue-700"
          />
        </div>

        {/* SALES PERFORMANCE */}
        <div className="mt-6">
          <div className="mb-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Sales performance
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Revenue and orders across reporting periods
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <PerformanceCard
              title="Today"
              orders={stats.today_orders}
              sales={stats.today_revenue}
              accent="text-blue-700"
            />

            <PerformanceCard
              title="This week"
              orders={stats.week_orders}
              sales={stats.week_revenue}
              accent="text-purple-700"
            />

            <PerformanceCard
              title="This month"
              orders={stats.month_orders}
              sales={stats.month_revenue}
              accent="text-green-700"
            />
          </div>
        </div>

        {/* ORDER OVERVIEW */}
        <div className="mt-6 border-t border-slate-100 pt-5">
          <h3 className="mb-3 text-sm font-extrabold text-slate-900">
            Order overview
          </h3>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              {
                label: 'Paid orders',
                value: stats.paid_orders,
                color: 'text-green-700',
              },
              {
                label: 'Pending payment',
                value: stats.pending_orders,
                color: 'text-amber-700',
              },
              {
                label: 'Delivered',
                value: stats.completed_orders,
                color: 'text-blue-700',
              },
              {
                label: 'Cancelled',
                value: stats.cancelled_orders,
                color: 'text-red-700',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-slate-100 bg-slate-50 p-3"
              >
                <p className="text-xs font-medium text-slate-500">
                  {item.label}
                </p>
                <p className={`mt-2 text-xl font-extrabold ${item.color}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          {stats.refunded_orders > 0 && (
            <p className="mt-3 text-xs text-slate-500">
              Refunded orders: {stats.refunded_orders}
            </p>
          )}

          <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
            Orders include pending payments. Sales only include paid orders
            that have not been cancelled or refunded. Visitor and conversion
            statistics cover the last 30 days.
          </p>
        </div>
      </section>

      {/* QUICK ACTIONS */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Quick Actions
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Shortcuts to manage your business
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {quickActions.map((action) => (
            <Link
              key={action.label}
              href={action.href}
              className={`flex min-h-28 flex-col items-center justify-center gap-3 rounded-2xl border ${action.border} ${action.tint} p-4 text-center transition hover:brightness-[0.98]`}
            >
              <span className="text-2xl">{action.icon}</span>
              <span className="text-xs font-bold leading-relaxed text-slate-800">
                {action.label}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* INVITE EARN */}
      <section className="flex flex-col gap-4 rounded-3xl border border-amber-100 bg-amber-50/70 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-3xl">
            🎁
          </div>

          <div className="min-w-0">
            <h2 className="font-extrabold text-slate-900">
              Invite & Earn ₦1,500
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Refer a friend and earn ₦1,500 for each activated store.
            </p>
          </div>
        </div>

        <Link
          href="/invite/join"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-500 px-5 py-3 text-sm font-extrabold text-white transition hover:bg-amber-600"
        >
          Get Invite Link →
        </Link>
      </section>

      <DashboardInviteBanner />
    </div>
  );
}