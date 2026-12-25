#!/usr/bin/env node
/**
 * OrizzonCart — instant skeleton loading everywhere (run from repo root):
 *   node scripts/add-skeletons.cjs
 * 1) Adds src/components/ui/Skeletons.tsx  (server-safe Tailwind pulse skeletons)
 * 2) Adds loading.tsx beside every page.tsx (instant skeleton on every navigation)
 * 3) Swaps spinner/"Loading..." states inside client pages for matching skeletons
 * Safe to re-run: existing files are kept, patches are idempotent.
 */
const fs = require('fs');
const path = require('path');

const APP = path.join('src', 'app');
if (!fs.existsSync(APP)) { console.error('ERROR: run from the repo root (src/app not found).'); process.exit(1); }

const SKELETONS = `import { cn } from '@/lib/utils';

type P = { className?: string };

/** Base pulse block — server-safe, works in loading.tsx and client pages. */
export function Sk({ className }: P) {
  return <div aria-hidden className={cn('animate-pulse rounded-lg bg-slate-200/80', className)} />;
}

function Rows({ n = 4 }: { n?: number }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Sk className="h-10 w-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Sk className="h-3.5 w-3/4" />
            <Sk className="h-3 w-1/2" />
          </div>
          <Sk className="h-6 w-16 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <Sk className="h-9 w-64 max-w-full" />
      <Sk className="h-4 w-full max-w-xl" />
      <Sk className="h-56 w-full rounded-2xl" />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Rows n={3} />
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Sk className="h-7 w-56" />
          <Sk className="h-3.5 w-72 max-w-full" />
        </div>
        <Sk className="h-10 w-32 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <Sk className="h-3 w-20" />
            <Sk className="h-7 w-24" />
            <Sk className="h-3 w-16" />
          </div>
        ))}
      </div>
      <Sk className="h-64 w-full rounded-2xl" />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Sk className="mb-4 h-5 w-40" />
        <Rows n={4} />
      </div>
    </div>
  );
}

export function AdminSkeleton() {
  return <DashboardSkeleton />;
}

export function AnalyticsSkeleton() {
  return (
    <div className="space-y-6">
      <Sk className="h-8 w-52" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <Sk className="h-3 w-20" />
            <Sk className="h-7 w-24" />
          </div>
        ))}
      </div>
      <Sk className="h-72 w-full rounded-2xl" />
      <Sk className="h-64 w-full rounded-2xl" />
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-4">
      <Sk className="h-8 w-52" />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-4">
          <Sk className="h-4 w-10" />
          <Sk className="h-4 flex-1" />
          <Sk className="h-4 w-24" />
          <Sk className="h-4 w-16" />
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 py-3.5">
              <Sk className="h-9 w-9 shrink-0 rounded-lg" />
              <Sk className="h-4 flex-1" />
              <Sk className="h-4 w-24" />
              <Sk className="h-6 w-16 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-4">
      <Sk className="h-8 w-52" />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Rows n={rows} />
      </div>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div className="space-y-5">
      <Sk className="h-8 w-64 max-w-full" />
      <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Sk className="h-3 w-24" />
            <Sk className="h-11 w-full rounded-xl" />
          </div>
        ))}
        <Sk className="h-11 w-40 rounded-xl" />
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="space-y-5">
      <Sk className="h-8 w-56" />
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Sk className="h-5 w-44" />
          <div className="flex items-center justify-between gap-4">
            <Sk className="h-3.5 flex-1" />
            <Sk className="h-6 w-11 shrink-0 rounded-full" />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Sk className="h-3.5 flex-1" />
            <Sk className="h-6 w-11 shrink-0 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="space-y-5">
      <Sk className="h-8 w-64 max-w-full" />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <Rows n={5} />
        </div>
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <Sk className="h-5 w-32" />
          <Sk className="h-3.5 w-full" />
          <Sk className="h-3.5 w-5/6" />
          <Sk className="h-3.5 w-2/3" />
          <Sk className="h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function ProductGridSkeleton({
  variant = 'storefront',
  count = 8,
  title = true,
}: {
  variant?: 'storefront' | 'marketplace';
  count?: number;
  title?: boolean;
}) {
  const cols =
    variant === 'marketplace' ? 'grid-cols-2 gap-3 sm:grid-cols-3' : 'grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4';
  return (
    <div className="space-y-4">
      {title && <Sk className="h-6 w-44" />}
      <div className={cn('grid', cols)}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Sk className="aspect-square w-full rounded-xl" />
            <Sk className="h-3.5 w-full" />
            <Sk className="h-3.5 w-2/3" />
            <Sk className="h-5 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

function MpHeader({ search = false }: { search?: boolean }) {
  return (
    <header className="sticky top-0 z-50 bg-gradient-to-r from-purple-700 to-blue-700 shadow-md">
      <div className="mx-auto max-w-3xl space-y-2 px-3 py-2">
        <div className="flex items-center justify-between">
          <Sk className="h-5 w-44 bg-white/25" />
          <Sk className="h-5 w-24 rounded-full bg-white/20" />
        </div>
        {search && <Sk className="h-9 w-full rounded-full bg-white/80" />}
      </div>
    </header>
  );
}

export function MarketplaceSkeleton() {
  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <MpHeader search />
      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-3">
        <Sk className="h-16 w-full rounded-2xl" />
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <Sk key={i} className="h-8 w-20 shrink-0 rounded-full" />
          ))}
        </div>
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex w-16 shrink-0 flex-col items-center gap-2">
              <Sk className="h-14 w-14 rounded-full" />
              <Sk className="h-2.5 w-12" />
            </div>
          ))}
        </div>
        <ProductGridSkeleton variant="marketplace" count={8} title={false} />
      </main>
    </div>
  );
}

export function MarketplaceStoreSkeleton() {
  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="bg-gradient-to-r from-purple-700 to-blue-700">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 py-6">
          <Sk className="h-16 w-16 shrink-0 rounded-2xl bg-white/25" />
          <div className="flex-1 space-y-2">
            <Sk className="h-6 w-48 bg-white/25" />
            <Sk className="h-3.5 w-32 bg-white/20" />
          </div>
        </div>
      </div>
      <main className="mx-auto max-w-3xl px-4 pt-4">
        <ProductGridSkeleton variant="marketplace" count={8} title={false} />
      </main>
    </div>
  );
}

export function MarketplaceListSkeleton() {
  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <MpHeader />
      <main className="mx-auto max-w-3xl px-4 pt-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <Rows n={6} />
        </div>
      </main>
    </div>
  );
}

export function ProductDetailSkeleton() {
  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <MpHeader />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-4">
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <Sk className="aspect-square w-full rounded-none" />
          <div className="space-y-3 p-4">
            <Sk className="h-6 w-3/4" />
            <Sk className="h-4 w-1/2" />
            <Sk className="h-8 w-32" />
            <div className="flex gap-3 pt-1">
              <Sk className="h-12 flex-1 rounded-full" />
              <Sk className="h-12 flex-1 rounded-full" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <Rows n={3} />
        </div>
      </main>
    </div>
  );
}

function StoreHeader() {
  return (
    <header className="border-b border-stone-200/80 bg-white/95 shadow-sm">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
        <Sk className="h-10 w-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Sk className="h-4 w-40" />
          <Sk className="h-3 w-24" />
        </div>
        <Sk className="h-9 w-9 shrink-0 rounded-full" />
        <Sk className="h-9 w-20 shrink-0 rounded-full" />
      </div>
    </header>
  );
}

export function StorefrontSkeleton() {
  return (
    <div className="min-h-screen bg-white pb-16">
      <StoreHeader />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <Sk className="h-44 w-full rounded-2xl sm:h-56" />
        <ProductGridSkeleton title={false} />
      </main>
    </div>
  );
}

export function StorefrontProductSkeleton() {
  return (
    <div className="min-h-screen bg-white pb-16">
      <StoreHeader />
      <main className="mx-auto grid max-w-6xl gap-8 px-4 py-6 md:grid-cols-2">
        <Sk className="aspect-square w-full rounded-2xl" />
        <div className="space-y-4">
          <Sk className="h-7 w-3/4" />
          <Sk className="h-4 w-1/2" />
          <Sk className="h-9 w-36" />
          <Sk className="h-12 w-full rounded-xl" />
          <Sk className="h-12 w-full rounded-xl" />
          <div className="space-y-2 pt-2">
            <Sk className="h-3.5 w-full" />
            <Sk className="h-3.5 w-5/6" />
            <Sk className="h-3.5 w-2/3" />
          </div>
        </div>
      </main>
    </div>
  );
}

export function StoresListSkeleton() {
  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          <Sk className="h-8 w-16 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Sk className="h-6 w-44" />
            <Sk className="h-3 w-56 max-w-full" />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pt-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <Rows n={8} />
        </div>
      </main>
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-6">
      <Sk className="h-8 w-40" />
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <Sk className="h-20 w-20 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Sk className="h-4 w-3/4" />
            <Sk className="h-3 w-1/2" />
            <Sk className="h-5 w-24" />
          </div>
          <Sk className="h-8 w-20 shrink-0 rounded-full" />
        </div>
      ))}
      <Sk className="h-36 w-full rounded-2xl" />
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 pb-24 pt-6">
      <Sk className="h-8 w-44" />
      <div className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <Sk className="h-5 w-32" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Sk key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
      <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <Sk className="h-5 w-36" />
        <Sk className="h-3.5 w-full" />
        <Sk className="h-3.5 w-2/3" />
        <Sk className="h-7 w-28" />
      </div>
      <Sk className="h-12 w-full rounded-xl" />
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <Sk className="mx-auto h-12 w-12 rounded-full" />
        <Sk className="mx-auto h-5 w-40" />
        <Sk className="h-3.5 w-full" />
        <Sk className="h-3.5 w-5/6" />
        <Sk className="h-11 w-full rounded-xl" />
      </div>
    </div>
  );
}
`;

const EDITS = [{"f": "src/app/admin/blog/[id]/edit/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <FormSkeleton />;", "u": ["FormSkeleton"]}, {"f": "src/app/admin/businesses/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <TableSkeleton />;", "u": ["TableSkeleton"]}, {"f": "src/app/admin/digital-catalog/[id]/edit/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <FormSkeleton />;", "u": ["FormSkeleton"]}, {"f": "src/app/admin/verifications/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <TableSkeleton />;", "u": ["TableSkeleton"]}, {"f": "src/app/dashboard/orders/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <TableSkeleton />;", "u": ["TableSkeleton"]}, {"f": "src/app/dashboard/pages/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <TableSkeleton />;", "u": ["TableSkeleton"]}, {"f": "src/app/dashboard/settings/shipping/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <SettingsSkeleton />;", "u": ["SettingsSkeleton"]}, {"f": "src/app/dashboard/settings/verification/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <FormSkeleton />;", "u": ["FormSkeleton"]}, {"f": "src/app/dashboard/source-digital/page.tsx", "p": "if \\(loading\\)\\s*return <div className=\"p-10 text-center text-gray-500\">Loading[^<]*</div>;", "r": "if (loading) return <ProductGridSkeleton />;", "u": ["ProductGridSkeleton"]}, {"f": "src/app/dashboard/products/[id]/edit/page.tsx", "p": "if \\(loading\\) \\{\\s*return <div className=\"p-10 text-center text-gray-500\">Loading product\\.\\.\\.</div>;\\s*\\}", "r": "if (loading) return <FormSkeleton />;", "u": ["FormSkeleton"]}, {"f": "src/app/dashboard/page.tsx", "p": "if \\(loading\\) \\{\\s*return \\(\\s*<div className=\"mx-auto w-full max-w-5xl p-10 text-center\">[\\s\\S]*?</div>\\s*\\);\\s*\\}", "r": "if (loading) return <DashboardSkeleton />;", "u": ["DashboardSkeleton"]}, {"f": "src/app/dashboard/orders/[id]/page.tsx", "p": "if \\(loading\\) \\{\\s*return \\(\\s*<div className=\"p-10 text-center text-gray-500\">\\s*Loading order\\.\\.\\.\\s*</div>\\s*\\);\\s*\\}", "r": "if (loading) return <DetailSkeleton />;", "u": ["DetailSkeleton"]}, {"f": "src/app/dashboard/reviews/page.tsx", "p": "if \\(loading\\) \\{\\s*return \\(\\s*<div className=\"mx-auto max-w-5xl p-6 text-center\">\\s*<p className=\"text-gray-500\">Loading reviews…</p>\\s*</div>\\s*\\);\\s*\\}", "r": "if (loading) return <ListSkeleton />;", "u": ["ListSkeleton"]}, {"f": "src/app/admin/settings/billing/page.tsx", "p": "if \\(loading\\) \\{\\s*return \\(\\s*<div className=\"max-w-4xl space-y-4\">[\\s\\S]*?Loading billing settings\\.\\.\\.[\\s\\S]*?</div>\\s*\\);\\s*\\}", "r": "if (loading) return <SettingsSkeleton />;", "u": ["SettingsSkeleton"]}, {"f": "src/app/invite/dashboard/page.tsx", "p": "if \\(loading\\) \\{\\s*return \\(\\s*<div className=\"p-10 text-center text-gray-500\">\\s*Loading your partner dashboard\\.\\.\\.\\s*</div>\\s*\\);\\s*\\}", "r": "if (loading) return <ListSkeleton />;", "u": ["ListSkeleton"]}, {"f": "src/app/dashboard/analytics/page.tsx", "p": "if \\(!data && !error\\) \\{\\s*return \\(\\s*<div className=\"p-10 text-center text-gray-500\">\\s*Loading analytics\\.\\.\\.\\s*</div>\\s*\\);\\s*\\}", "r": "if (!data && !error) return <AnalyticsSkeleton />;", "u": ["AnalyticsSkeleton"]}, {"f": "src/app/dashboard/settings/page.tsx", "p": "if \\(!merchant\\) return <div className=\"p-10 text-center text-gray-500\">Loading\\.\\.\\.</div>;", "r": "if (!merchant) return <SettingsSkeleton />;", "u": ["SettingsSkeleton"]}, {"f": "src/app/dashboard/settings/payment/page.tsx", "p": "if \\(!merchant\\) return <div className=\"p-10 text-center text-gray-500\">Loading\\.\\.\\.</div>;", "r": "if (!merchant) return <SettingsSkeleton />;", "u": ["SettingsSkeleton"]}, {"f": "src/app/dashboard/settings/theme/page.tsx", "p": "if \\(!merchant\\) return <div className=\"p-10 text-center text-gray-500\">Loading themes\\.\\.\\.</div>;", "r": "if (!merchant) return <SettingsSkeleton />;", "u": ["SettingsSkeleton"]}, {"f": "src/app/dashboard/orders/dropshipping/page.tsx", "p": "\\{loading \\? <div className=\"text-center py-12 text-gray-500\">Loading\\.\\.\\.</div>", "r": "{loading ? <ListSkeleton />", "u": ["ListSkeleton"]}, {"f": "src/app/marketplace/cart/page.tsx", "p": "loading \\? \\(\\s*<div className=\"flex flex-col items-center justify-center py-20 text-gray-500\">[\\s\\S]*?</div>\\s*\\)", "r": "loading ? (\n          <CartSkeleton />\n        )", "u": ["CartSkeleton"]}, {"f": "src/app/checkout/[store_slug]/page.tsx", "p": "loading \\? \\(\\s*<div className=\"rounded-2xl border bg-white p-10 text-center text-gray-500\">\\s*Loading your cart…\\s*</div>\\s*\\)", "r": "loading ? (\n          <CheckoutSkeleton />\n        )", "u": ["CheckoutSkeleton"]}, {"f": "src/app/checkout/success/page.tsx", "p": "fallback=\\{\\s*<div className=\"min-h-screen flex items-center justify-center\">[\\s\\S]*?</div>\\s*\\}", "r": "fallback={\n        <div className=\"flex min-h-screen items-center justify-center p-6\">\n          <CardSkeleton />\n        </div>\n      }", "u": ["CardSkeleton"]}, {"f": "src/app/dashboard/business-agent/page.tsx", "p": "\\{!historyLoaded && \\(\\s*<div className=\"py-10 text-center text-sm text-slate-400\">\\s*Loading saved conversation\\.\\.\\.\\s*</div>\\s*\\)\\}", "r": "{!historyLoaded && (\n            <ListSkeleton rows={3} />\n          )}", "u": ["ListSkeleton"]}];

function pick(rel) {
  if (!rel) return 'PageSkeleton';
  if (rel === 'admin') return 'AdminSkeleton';
  if (rel.startsWith('admin/')) {
    if (rel.includes('settings')) return 'SettingsSkeleton';
    if (rel.includes('merchants/[')) return 'DetailSkeleton';
    if (rel.includes('/new') || rel.includes('/edit')) return 'FormSkeleton';
    return 'TableSkeleton';
  }
  if (rel === 'dashboard') return 'DashboardSkeleton';
  if (rel.startsWith('dashboard/')) {
    if (rel.includes('analytics')) return 'AnalyticsSkeleton';
    if (rel.includes('orders')) return rel.includes('[id]') ? 'DetailSkeleton' : rel.includes('dropshipping') ? 'ListSkeleton' : 'TableSkeleton';
    if (rel.includes('products')) return rel.includes('add') || rel.includes('edit') || rel.includes('description') ? 'FormSkeleton' : 'TableSkeleton';
    if (rel.includes('reviews')) return 'ListSkeleton';
    if (rel.includes('settings') || rel.includes('marketing')) return 'SettingsSkeleton';
    if (rel.includes('source-digital')) return 'ProductGridSkeleton';
    if (rel.includes('business-agent') || rel.includes('support')) return 'ListSkeleton';
    if (rel.endsWith('/pages')) return 'TableSkeleton';
    return 'PageSkeleton';
  }
  if (rel === 'marketplace') return 'MarketplaceSkeleton';
  if (rel.startsWith('marketplace/')) {
    if (rel.includes('/p/')) return 'ProductDetailSkeleton';
    if (rel.includes('/store/')) return 'MarketplaceStoreSkeleton';
    if (rel.endsWith('/stores')) return 'StoresListSkeleton';
    if (rel.includes('cart')) return 'CartSkeleton';
    if (rel.includes('orders') || rel.includes('profile')) return 'MarketplaceListSkeleton';
    if (rel.includes('login') || rel.includes('signup')) return 'CardSkeleton';
    if (rel.includes('return-policy')) return 'PageSkeleton';
    return 'MarketplaceSkeleton';
  }
  if (rel.startsWith('store/')) {
    if (rel.includes('/p/')) return 'StorefrontProductSkeleton';
    if (rel.includes('/info/')) return 'PageSkeleton';
    return 'StorefrontSkeleton';
  }
  if (rel.startsWith('checkout')) return rel.includes('success') ? 'CardSkeleton' : 'CheckoutSkeleton';
  if (rel === 'blog') return 'ListSkeleton';
  if (rel.startsWith('blog/')) return 'PageSkeleton';
  if (rel.startsWith('invite')) return rel.includes('dashboard') ? 'ListSkeleton' : 'CardSkeleton';
  if (/^(login|signup|forgot-password|reset-password|onboarding|payment|track-order|d\/)/.test(rel)) return 'CardSkeleton';
  return 'PageSkeleton';
}

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === 'page.tsx') out.push(p);
  }
  return out;
}

const skFile = path.join('src', 'components', 'ui', 'Skeletons.tsx');
if (fs.existsSync(skFile)) console.log('exists  ' + skFile);
else {
  fs.mkdirSync(path.dirname(skFile), { recursive: true });
  fs.writeFileSync(skFile, SKELETONS);
  console.log('created ' + skFile);
}

let created = 0, existed = 0;
for (const page of walk(APP, [])) {
  const dir = path.dirname(page);
  const rel = path.relative(APP, dir).split(path.sep).join('/');
  const target = path.join(dir, 'loading.tsx');
  if (fs.existsSync(target)) { existed++; continue; }
  const C = pick(rel);
  fs.writeFileSync(target, "import { " + C + " } from '@/components/ui/Skeletons';\n\nexport default function Loading() {\n  return <" + C + " />;\n}\n");
  created++;
}
const rootLoading = path.join(APP, 'loading.tsx');
if (!fs.existsSync(rootLoading)) {
  fs.writeFileSync(rootLoading, "import { PageSkeleton } from '@/components/ui/Skeletons';\n\nexport default function Loading() {\n  return <PageSkeleton />;\n}\n");
  created++;
} else existed++;

let patched = 0;
const missed = [];
for (const e of EDITS) {
  if (!fs.existsSync(e.f)) { missed.push(e.f + ' (file missing)'); continue; }
  const src = fs.readFileSync(e.f, 'utf8');
  if (src.includes('@/components/ui/Skeletons')) { console.log('already patched ' + e.f); continue; }
  const next = src.replace(new RegExp(e.p), e.r);
  if (next === src) { missed.push(e.f + ' (pattern not found)'); continue; }
  const lines = next.split('\n');
  lines.splice(1, 0, "import { " + e.u.join(', ') + " } from '@/components/ui/Skeletons';");
  fs.writeFileSync(e.f, lines.join('\n'));
  patched++;
  console.log('patched ' + e.f);
}

console.log('\nSummary: ' + created + ' loading.tsx created, ' + existed + ' already existed, ' + patched + '/' + EDITS.length + ' client pages upgraded.');
if (missed.length) console.log('Skipped (safe, no changes made to these): ' + JSON.stringify(missed));
console.log('Done. Review changes with: git status');
