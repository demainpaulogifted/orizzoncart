import { cn } from '@/lib/utils';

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
