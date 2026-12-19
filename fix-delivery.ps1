# fix-delivery.ps1 - OrizzonCart delivery-fee fix + Shipping->Delivery label rename
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if (-not (Test-Path 'src/app/api/checkout/initialize/route.ts') -or -not (Test-Path 'supabase/migrations')) {
  throw 'Run this from the orizzoncart repo root (folder containing src/ and supabase/).'
}

$script:files = @{}; $script:hadCRLF = @{}

function Load-File([string]$rel) {
  if (-not $script:files.ContainsKey($rel)) {
    $p = Join-Path (Get-Location) $rel
    if (-not [System.IO.File]::Exists($p)) { throw "Missing file: $rel" }
    $raw = [System.IO.File]::ReadAllText($p)
    $script:hadCRLF[$rel] = $raw.Contains("`r`n")
    $script:files[$rel] = $raw.Replace("`r`n", "`n")
  }
}
function Replace-Once([string]$rel, [string]$old, [string]$new) {
  $old = $old.Replace("`r`n", "`n"); $new = $new.Replace("`r`n", "`n")
  Load-File $rel
  $c = $script:files[$rel]
  $count = ([regex]::Matches($c, [regex]::Escape($old))).Count
  if ($count -lt 1) { throw "Pattern NOT found in $rel :: $old  (aborting, nothing written)" }
  $script:files[$rel] = $c.Replace($old, $new)
  Write-Host ("  [ok] {0} -> {1} replacement(s)" -f $rel, $count)
}
function Insert-BeforeLine([string]$rel, [string]$needle, [string]$block) {
  $needle = $needle.Replace("`r`n", "`n"); $block = $block.Replace("`r`n", "`n")
  Load-File $rel
  $lines = $script:files[$rel].Split("`n")
  $hits = @(); for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i].Contains($needle)) { $hits += $i } }
  if ($hits.Count -ne 1) { throw "Needle '$needle' found $($hits.Count) times in $rel (expected 1). Aborting." }
  $idx = $hits[0]
  $indent = ($lines[$idx] -replace '^(\s*).*$','$1')
  $newLines = $block.Split("`n") | ForEach-Object { if ($_ -eq '') { '' } else { $indent + $_ } }
  $out = New-Object System.Collections.Generic.List[string]
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($i -eq $idx) { $out.AddRange([string[]]$newLines) }
    $out.Add($lines[$i])
  }
  $script:files[$rel] = [string]::Join("`n", $out)
  Write-Host ("  [ok] {0} -> guard inserted" -f $rel)
}

# ---------- 1) Full-file replacements (validated contents) ----------
$newFiles = @{}

$newFiles['src/lib/shipping-utils.ts'] = @'
export type ShippingZone = {
  id: string;
  zone_name: string;
  states: string[] | null;
  flat_fee?: number | string | null;
  fee?: number | string | null;
  free_shipping_threshold?: number | string | null;
  is_default?: boolean;
};

export function normalizeShippingState(value: unknown): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+state$/, "")
    .replace(/\s+/g, " ");

  if (
    normalized === "abuja" ||
    normalized === "federal capital territory"
  ) {
    return "fct";
  }

  return normalized;
}

export function getShippingZoneForState(
  zones: ShippingZone[],
  customerState: string
): ShippingZone | null {
  const state = normalizeShippingState(customerState);

  if (!state) return null;

  const matchingZone = zones.find((zone) =>
    (Array.isArray(zone.states) ? zone.states : []).some(
      (coveredState) =>
        normalizeShippingState(coveredState) === state
    )
  );

  if (matchingZone) return matchingZone;

  // Default zone is the fallback.
  return (
    zones.find((zone) => zone.is_default) ||
    zones.find(
      (zone) =>
        !Array.isArray(zone.states) ||
        zone.states.length === 0
    ) ||
    null
  );
}

// True when the merchant has explicitly saved a fee for this zone.
// Accepts both column names ('flat_fee' and legacy 'fee').
export function hasConfiguredZoneFee(zone: ShippingZone): boolean {
  const raw = zone.flat_fee ?? zone.fee;
  if (raw == null) return false;
  const fee = Number(raw);
  return Number.isFinite(fee) && fee >= 0;
}

export function getShippingZoneFee(
  zone: ShippingZone,
  subtotal: number
): number {
  const threshold = Math.max(
    0,
    Number(zone.free_shipping_threshold ?? 0)
  );

  if (threshold > 0 && subtotal >= threshold) {
    return 0;
  }

  const fee = Number(zone.flat_fee ?? zone.fee ?? 0);

  return Number.isFinite(fee) ? Math.max(0, fee) : 0;
}
'@

$newFiles['src/app/api/products/route.ts'] = @'
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get('slug');

  if (!slug) {
    return NextResponse.json(
      { error: 'slug required' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: merchant } = await admin
    .from('merchants')
    .select(
      'id, country_code, currency_code, is_active, is_verified, is_on_marketplace, cart_status, checkout_status, payment_receiving_status, maintenance_expires_at, shipping_mode, shipping_flat_fee, shipping_pickup_address, shipping_offer_delivery, shipping_offer_pickup, shipping_offer_local, shipping_local_label'
    )
    .eq('store_slug', slug)
    .single();

  if (!merchant) {
    return NextResponse.json(
      { error: 'Store not found' },
      { status: 404 }
    );
  }

  // Load the merchant's delivery zones. Select '*' so this works whether the
  // table stores the amount as 'fee' or 'flat_fee'; both are normalised below.
  const { data: zones, error: zonesError } = await admin
    .from('shipping_zones')
    .select('*')
    .eq('merchant_id', merchant.id)
    .order('created_at', { ascending: true });

  if (zonesError) {
    console.error(
      'Could not load merchant delivery zones:',
      zonesError
    );

    return NextResponse.json(
      { error: 'Could not load store delivery options.' },
      { status: 500 }
    );
  }

  const normalizedZones = (zones || []).map((z: any) => {
    const rawFee = z.flat_fee ?? z.fee ?? null;
    const states = Array.isArray(z.states)
      ? z.states
      : z.state
        ? [z.state]
        : [];
    const fee = rawFee == null ? null : Number(rawFee);
    return {
      id: z.id,
      zone_name: z.zone_name || 'Delivery',
      states,
      flat_fee: fee,
      fee,
      free_shipping_threshold:
        z.free_shipping_threshold == null
          ? null
          : Number(z.free_shipping_threshold),
      is_default: z.is_default === true || states.length === 0,
    };
  });

  const expired =
    merchant.maintenance_expires_at &&
    new Date(merchant.maintenance_expires_at) < new Date();

  const showcase =
    merchant.is_active !== true ||
    merchant.is_verified !== true ||
    merchant.is_on_marketplace !== true ||
    merchant.cart_status !== 'ENABLED' ||
    merchant.checkout_status !== 'ENABLED' ||
    merchant.payment_receiving_status !== 'ACTIVE' ||
    !!expired;

  const { data: products } = await admin
    .from('products')
    .select(
      'id, name, price, description, images, is_digital, category'
    )
    .eq('merchant_id', merchant.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  const countryCode = String(merchant.country_code || 'NG').toUpperCase();
  const currencyCode = String(merchant.currency_code || 'NGN').toUpperCase();
  const legacyFlatFee = merchant.shipping_flat_fee ?? (countryCode === 'NG' ? null : 0);

  return NextResponse.json({
    store: {
      country_code: countryCode,
      currency_code: currencyCode,
    },
    products: products || [],
    showcase,
    shipping: {
      // Legacy fields (old checkout compatibility)
      mode: merchant.shipping_mode || 'FLAT',
      flat_fee: legacyFlatFee,
      pickup_address:
        merchant.shipping_pickup_address || '',

      // Merchant delivery options
      delivery: merchant.shipping_offer_delivery !== false,
      delivery_fee: legacyFlatFee,
      pickup: merchant.shipping_offer_pickup === true,
      local: merchant.shipping_offer_local === true,
      local_label:
        merchant.shipping_local_label ||
        'Neighbourhood - free delivery',

      // Merchant delivery zones (normalised: fee + flat_fee always match)
      zones: normalizedZones,
    },
  });
}
'@

$newFiles['src/app/dashboard/settings/shipping/page.tsx'] = @'
'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { StateMultiSelect, CountryCurrencyBadge } from '@/components/geo/LocationFields';
import { getSubdivisions } from '@/lib/geo/subdivisions';

type Zone = {
  id?: string;
  zone_name: string;
  states: string[];
  fee: number;
  free_shipping_threshold: number | null;
  is_default: boolean;
};

const emptyZone = (): Zone => ({ zone_name: '', states: [], fee: 0, free_shipping_threshold: null, is_default: false });

export default function ShippingSettingsPage() {
  const [merchant, setMerchant] = useState<any>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'flat' | 'zones'>('flat');
  const [flatFee, setFlatFee] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'name' | 'fee'>('name');
  const [undo, setUndo] = useState<{ zone: Zone; index: number } | null>(null);
  const [previewState, setPreviewState] = useState('');
  const [previewSubtotal, setPreviewSubtotal] = useState(100);

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      const { data: merchants } = await supabase.from('merchants').select('*').eq('user_id', user?.id);
      const list = merchants || [];
      const cookieId = document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith('active_merchant_id='))?.split('=')[1];
      const active = list.find((m: any) => m.id === cookieId) || list[0];
      if (active) {
        setMerchant(active);
        setMode(active.shipping_mode === 'zones' ? 'zones' : 'flat');
        setFlatFee(Number(active.shipping_flat_fee || 0));
        const { data, error } = await supabase.from('shipping_zones').select('*').eq('merchant_id', active.id).order('created_at', { ascending: true });
        if (error) toast.error('Could not load delivery zones: ' + error.message);
        setZones((data || []).map((z: any) => ({
          id: z.id,
          zone_name: z.zone_name || '',
          states: Array.isArray(z.states) ? z.states : (z.state ? [z.state] : []),
          fee: Number(z.fee ?? z.flat_fee ?? 0),
          free_shipping_threshold: z.free_shipping_threshold != null ? Number(z.free_shipping_threshold) : null,
          is_default: z.is_default === true,
        })));
      }
      setLoading(false);
    };
    load();
  }, []);

  const country = merchant?.country_code || 'NG';
  const currency = merchant?.currency_code || 'NGN';
  const stateOptions = getSubdivisions(country);

  const visible = useMemo(() => {
    let list = zones.filter((z) =>
      z.zone_name.toLowerCase().includes(query.toLowerCase()) ||
      z.states.some((s) => s.toLowerCase().includes(query.toLowerCase())));
    list = [...list].sort((a, b) => sort === 'name' ? a.zone_name.localeCompare(b.zone_name) : a.fee - b.fee);
    return list;
  }, [zones, query, sort]);

  const updateZone = (idx: number, patch: Partial<Zone>) =>
    setZones((z) => z.map((zone, i) => (i === idx ? { ...zone, ...patch } : zone)));

  const addZone = () => setZones((z) => [...z, emptyZone()]);

  const removeZone = (idx: number) => {
    const zone = zones[idx];
    setUndo({ zone, index: idx });
    setZones((z) => z.filter((_, i) => i !== idx));
  };
  const restoreUndo = () => {
    if (!undo) return;
    setZones((z) => { const copy = [...z]; copy.splice(Math.min(undo.index, copy.length), 0, undo.zone); return copy; });
    setUndo(null);
  };

  const previewFee = useMemo(() => {
    if (mode === 'flat') return flatFee;
    const zone =
      zones.find((z) => z.states.includes(previewState)) ||
      zones.find((z) => z.is_default) ||
      zones.find((z) => z.states.length === 0) ||
      null;
    if (!zone) return null;
    if (zone.free_shipping_threshold != null && previewSubtotal >= zone.free_shipping_threshold) return 0;
    return zone.fee;
  }, [mode, flatFee, zones, previewState, previewSubtotal]);

  const save = async () => {
    if (!merchant) { toast.error('No store found - refresh and try again.'); return; }

    if (mode === 'flat') {
      if (!Number.isFinite(flatFee) || flatFee < 0) {
        toast.error('Enter a valid flat delivery fee (0 or more).');
        return;
      }
    } else {
      if (zones.length === 0) {
        toast.error('Add at least one delivery zone, or switch to Flat fee.');
        return;
      }
      for (const z of zones) {
        if (!z.zone_name.trim()) { toast.error('Every zone needs a name.'); return; }
        if (!z.is_default && z.states.length === 0) {
          toast.error('Every zone needs at least one state, or mark it as the default zone.');
          return;
        }
        if (!Number.isFinite(z.fee) || z.fee < 0) {
          toast.error('Enter a valid fee for zone "' + z.zone_name + '".');
          return;
        }
      }
    }

    setSaving(true);
    const supabase = createClient();

    const { error: mErr } = await supabase.from('merchants').update({
      shipping_mode: mode,
      shipping_flat_fee: mode === 'flat' ? flatFee : null,
    }).eq('id', merchant.id);
    if (mErr) { setSaving(false); toast.error('Could not save: ' + mErr.message); return; }

    const { data: existing, error: exErr } = await supabase.from('shipping_zones').select('id').eq('merchant_id', merchant.id);
    if (exErr) { setSaving(false); toast.error('Could not load existing zones: ' + exErr.message); return; }

    // Flat mode is authoritative: remove old zones so checkout uses the flat fee.
    const keepIds = mode === 'zones' ? zones.filter((z) => z.id).map((z) => z.id) : [];
    const toDelete = (existing || []).map((e: any) => e.id).filter((id: string) => !keepIds.includes(id));
    if (toDelete.length) {
      const { error: delErr } = await supabase.from('shipping_zones').delete().in('id', toDelete);
      if (delErr) { setSaving(false); toast.error('Could not remove old zones: ' + delErr.message); return; }
    }

    if (mode === 'zones') {
      for (const z of zones) {
        // Write both columns: the dashboard historically saved 'fee' while
        // checkout reads 'flat_fee'. A DB trigger also keeps them in sync.
        const payload = {
          merchant_id: merchant.id,
          zone_name: z.zone_name.trim(),
          states: z.states,
          fee: z.fee,
          flat_fee: z.fee,
          free_shipping_threshold: z.free_shipping_threshold,
          is_default: z.is_default,
        };
        const { error: zErr } = z.id
          ? await supabase.from('shipping_zones').update(payload).eq('id', z.id)
          : await supabase.from('shipping_zones').insert(payload);
        if (zErr) {
          setSaving(false);
          toast.error('Zone "' + z.zone_name + '" did not save: ' + zErr.message);
          return;
        }
      }
    } else {
      setZones([]);
    }

    setSaving(false);
    setUndo(null);
    toast.success('Delivery settings saved.');
  };

  if (loading) return <div className="p-10 text-center text-gray-500">Loading delivery settings...</div>;
  if (!merchant) return <div className="p-10 text-center font-bold text-gray-700">No store found.</div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Delivery Settings</h1>
          <p className="mt-1 text-sm text-gray-500">Choose how you charge for delivery in {String(country).toUpperCase()}.</p>
        </div>
        <CountryCurrencyBadge country={country} currency={currency} />
      </div>

      <section className="rounded-2xl border bg-white p-5">
        <div className="grid grid-cols-2 gap-2">
          {(['flat', 'zones'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)}
              className={`rounded-xl border-2 p-4 text-left transition ${mode === m ? 'border-purple-500 bg-purple-50' : 'border-gray-200'}`}>
              <p className="text-sm font-bold text-gray-900">{m === 'flat' ? 'Flat fee' : 'Zone-based'}</p>
              <p className="mt-0.5 text-xs text-gray-500">{m === 'flat' ? 'One delivery fee everywhere.' : 'Different fee per state / region.'}</p>
            </button>
          ))}
        </div>
        {mode === 'flat' && (
          <label className="mt-4 block">
            <span className="mb-1 block text-xs font-bold text-gray-600">Flat delivery fee ({currency})</span>
            <input type="number" min={0} value={flatFee} onChange={(e) => setFlatFee(Number(e.target.value))}
              className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
          </label>
        )}
      </section>

      {mode === 'zones' && (
        <section className="space-y-4 rounded-2xl border bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-gray-900">Delivery zones</h2>
            <button onClick={addZone} className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-700">+ Add zone</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search zones or states..."
              className="flex-1 rounded-xl bg-gray-100 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            <select value={sort} onChange={(e) => setSort(e.target.value as any)}
              className="rounded-xl bg-gray-100 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500">
              <option value="name">Sort: name</option>
              <option value="fee">Sort: fee</option>
            </select>
          </div>

          {visible.length === 0 && <p className="text-sm text-gray-400">No zones yet. Add one to charge per state.</p>}

          {visible.map((zone) => {
            const idx = zones.indexOf(zone);
            return (
              <div key={zone.id || idx} className="space-y-3 rounded-xl border border-gray-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <input value={zone.zone_name} onChange={(e) => updateZone(idx, { zone_name: e.target.value })}
                    placeholder="Zone name (e.g. Lagos Mainland)"
                    className="flex-1 rounded-xl bg-gray-100 px-4 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500" />
                  <button onClick={() => removeZone(idx)} className="text-xs font-bold text-red-600 hover:underline">Delete</button>
                </div>
                <StateMultiSelect country={country} values={zone.states} onChange={(v) => updateZone(idx, { states: v })} />
                <label className="flex items-center gap-2 text-xs font-bold text-gray-600">
                  <input type="checkbox" checked={zone.is_default}
                    onChange={(e) => updateZone(idx, { is_default: e.target.checked })} />
                  Default zone - covers any state not listed in other zones
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-gray-600">Fee ({currency})</span>
                    <input type="number" min={0} value={zone.fee} onChange={(e) => updateZone(idx, { fee: Number(e.target.value) })}
                      className="w-full rounded-xl bg-gray-100 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-gray-600">Free above ({currency})</span>
                    <input type="number" min={0} value={zone.free_shipping_threshold ?? ''}
                      onChange={(e) => updateZone(idx, { free_shipping_threshold: e.target.value === '' ? null : Number(e.target.value) })}
                      placeholder="Optional"
                      className="w-full rounded-xl bg-gray-100 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
                  </label>
                </div>
              </div>
            );
          })}

          <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
            <p className="text-xs font-bold text-purple-900">Live fee preview</p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {stateOptions.length > 0 ? (
                <select value={previewState} onChange={(e) => setPreviewState(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500">
                  <option value="">Pick a state</option>
                  {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              ) : (
                <input value={previewState} onChange={(e) => setPreviewState(e.target.value)} placeholder="State"
                  className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
              )}
              <input type="number" min={0} value={previewSubtotal} onChange={(e) => setPreviewSubtotal(Number(e.target.value))}
                className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            </div>
            <p className="mt-2 text-sm font-extrabold text-purple-700">
              {previewFee == null ? 'No zone covers this state.' : previewFee === 0 ? 'FREE delivery' : currency + ' ' + previewFee.toLocaleString()}
            </p>
          </div>
        </section>
      )}

      {undo && (
        <div className="flex items-center justify-between rounded-xl border border-gray-300 bg-gray-900 px-4 py-3 text-sm text-white">
          <span>Zone "{undo.zone.zone_name || 'Untitled'}" deleted.</span>
          <button onClick={restoreUndo} className="font-bold text-purple-300 hover:underline">Undo</button>
        </div>
      )}

      <button onClick={save} disabled={saving}
        className="w-full rounded-xl bg-gray-900 py-4 font-extrabold text-white hover:bg-gray-800 disabled:opacity-50">
        {saving ? 'Saving...' : 'Save delivery settings'}
      </button>
    </div>
  );
}
'@

$newFiles['supabase/migrations/20261219000000_fix_delivery_fees.sql'] = @'
-- Fix merchant delivery fee configuration (normal merchants) + keep fee columns consistent.
-- Root causes addressed:
--   * Dashboard saved zones into 'fee' while checkout reads 'flat_fee'.
--   * Direct dashboard writes need owner RLS policies on shipping_zones.
--   * Legacy 2500 wipe (20261210130000) left NULL fees; merchants must be able to re-save.
-- IDEMPOTENT: safe to run more than once. Does NOT invent or change any saved amounts.

CREATE TABLE IF NOT EXISTS public.shipping_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  zone_name text NOT NULL DEFAULT 'Delivery',
  states text[] NOT NULL DEFAULT '{}',
  fee numeric,
  flat_fee numeric,
  free_shipping_threshold numeric,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS zone_name text;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS states text[];
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS fee numeric;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS flat_fee numeric;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS free_shipping_threshold numeric;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_mode text DEFAULT 'flat';
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_flat_fee numeric;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_offer_delivery boolean DEFAULT true;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_offer_pickup boolean DEFAULT false;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_offer_local boolean DEFAULT false;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_pickup_address text;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_local_label text;

CREATE INDEX IF NOT EXISTS idx_shipping_zones_merchant ON public.shipping_zones(merchant_id);

-- Backfill legacy single-state column into states[] when present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shipping_zones' AND column_name = 'state'
  ) THEN
    UPDATE public.shipping_zones
    SET states = ARRAY[state]
    WHERE (states IS NULL OR cardinality(states) = 0)
      AND state IS NOT NULL AND btrim(state) <> '';
  END IF;
END $$;

-- Reconcile fee <-> flat_fee. NULL stays NULL so the checkout
-- 'not configured' guard keeps protecting merchants who never set a fee.
UPDATE public.shipping_zones SET flat_fee = fee WHERE flat_fee IS NULL AND fee IS NOT NULL;
UPDATE public.shipping_zones SET fee = flat_fee WHERE fee IS NULL AND flat_fee IS NOT NULL;

-- Keep both columns identical forever, no matter which one the app writes.
CREATE OR REPLACE FUNCTION public.sync_delivery_zone_fee()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.flat_fee := COALESCE(NEW.flat_fee, NEW.fee);
    NEW.fee := COALESCE(NEW.fee, NEW.flat_fee);
  ELSIF NEW.fee IS DISTINCT FROM OLD.fee THEN
    NEW.flat_fee := NEW.fee;
  ELSIF NEW.flat_fee IS DISTINCT FROM OLD.flat_fee THEN
    NEW.fee := NEW.flat_fee;
  ELSE
    NEW.flat_fee := COALESCE(NEW.flat_fee, NEW.fee);
    NEW.fee := COALESCE(NEW.fee, NEW.flat_fee);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_delivery_zone_fee ON public.shipping_zones;
CREATE TRIGGER trg_sync_delivery_zone_fee
BEFORE INSERT OR UPDATE ON public.shipping_zones
FOR EACH ROW EXECUTE FUNCTION public.sync_delivery_zone_fee();

-- Owner access so the merchant dashboard can save zones with its own session.
ALTER TABLE public.shipping_zones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Merchants read own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants read own delivery zones" ON public.shipping_zones
  FOR SELECT TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Merchants insert own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants insert own delivery zones" ON public.shipping_zones
  FOR INSERT TO authenticated
  WITH CHECK (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Merchants update own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants update own delivery zones" ON public.shipping_zones
  FOR UPDATE TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()))
  WITH CHECK (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Merchants delete own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants delete own delivery zones" ON public.shipping_zones
  FOR DELETE TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.shipping_zones TO authenticated;
'@

function Add-ImportHelper([string]$rel) {
  Load-File $rel
  $c = $script:files[$rel]
  $m = [regex]::Match($c, "import\s*\{([^}]*)\}\s*from\s*'@/lib/shipping-utils';")
  if (-not $m.Success) { throw "No shipping-utils import found in $rel - paste its first 30 lines to me." }
  if ($m.Groups[1].Value -match 'hasConfiguredZoneFee') { Write-Host "  [ok] $rel -> helper already imported"; return }
  $names = $m.Groups[1].Value.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' }
  $names += 'hasConfiguredZoneFee'
  $rep = "import { " + ($names -join ', ') + " } from '@/lib/shipping-utils';"
  $script:files[$rel] = $c.Substring(0, $m.Index) + $rep + $c.Substring($m.Index + $m.Length)
  Write-Host "  [ok] $rel -> import updated (format-tolerant)"
}

# ---------- 2) Targeted edits (each verified before anything is written) ----------
$init = 'src/app/api/checkout/initialize/route.ts'
$sopt = 'src/app/api/checkout/shipping-options/route.ts'
$chk  = 'src/app/checkout/[store_slug]/page.tsx'
$hub  = 'src/app/dashboard/settings/page.tsx'
$ord  = 'src/app/dashboard/orders/[id]/page.tsx'

# initialize: import the new guard helper
$oldImport = @'
import {
  getShippingZoneForState,
  getShippingZoneFee,
} from '@/lib/shipping-utils';
'@
$newImport = @'
import {
  getShippingZoneForState,
  getShippingZoneFee,
  hasConfiguredZoneFee,
} from '@/lib/shipping-utils';
'@
Add-ImportHelper $init

# initialize: customer-facing wording Shipping -> Delivery
Replace-Once $init "'Please choose one of the available CJ shipping options before paying.'" "'Please choose one of the available CJ delivery options before paying.'"
Replace-Once $init "'Please choose one shipping option for each parcel before paying.'" "'Please choose one delivery option for each parcel before paying.'"
Replace-Once $init "'Verified supplier shipping is unavailable for this destination.'" "'Verified supplier delivery is unavailable for this destination.'"
Replace-Once $init "'Exchange rate unavailable - supplier shipping cannot be priced in your store currency yet. Please try again shortly.'" "'Exchange rate unavailable - supplier delivery cannot be priced in your store currency yet. Please try again shortly.'"
Replace-Once $init "'Merchant shipping not configured. Please contact store.'" "'Merchant delivery not configured. Please contact store.'"

# initialize: never charge 0 for a zone whose fee was wiped (NULL)
$initGuard = @'
if (!hasConfiguredZoneFee(selectedShippingZone)) {
  return NextResponse.json(
    { error: 'Merchant delivery not configured. Please contact store.' },
    { status: 400 }
  );
}

'@
Insert-BeforeLine $init 'finalShippingCost = getShippingZoneFee(' $initGuard

# shipping-options: helper import + guard + wording
Add-ImportHelper $sopt
$soptGuard = "if (!hasConfiguredZoneFee(zone)) return NextResponse.json({ error: 'Merchant delivery not configured. Please contact store.', has_cj_items: true }, { status: 400 });"
Insert-BeforeLine $sopt 'merchantFee = getShippingZoneFee(zone, nonCjPhysicalSubtotal);' $soptGuard
Replace-Once $sopt "No CJ shipping method is available" "No CJ delivery method is available"
Replace-Once $sopt "'Verified supplier shipping is unavailable for this destination.'" "'Verified supplier delivery is unavailable for this destination.'"
Replace-Once $sopt "'Exchange rate unavailable - supplier shipping cannot be priced in your store currency yet. Please try again shortly.'" "'Exchange rate unavailable - supplier delivery cannot be priced in your store currency yet. Please try again shortly.'"
Replace-Once $sopt "'Merchant shipping not configured. Please contact store.'" "'Merchant delivery not configured. Please contact store.'"
Replace-Once $sopt "'Could not quote shipping.'" "'Could not quote delivery.'"

# checkout page: labels only (identifiers/API paths untouched)
Replace-Once $chk "Supplier Shipping (CJ)" "Supplier Delivery (CJ)"
Replace-Once $chk "Getting live shipping options for your address" "Getting live delivery options for your address"
Replace-Once $chk "Could not load shipping options. Please try again." "Could not load delivery options. Please try again."
Replace-Once $chk "Please select a shipping option for every parcel before paying." "Please select a delivery option for every parcel before paying."
Replace-Once $chk "Shipping options changed. Please select again and confirm." "Delivery options changed. Please select again and confirm."
Replace-Once $chk "Select one shipping option for each parcel to continue. Nothing is pre-selected." "Select one delivery option for each parcel to continue. Nothing is pre-selected."
Replace-Once $chk "Supplier shipping{cjPackages.length" "Supplier delivery{cjPackages.length"
$oldDesc = @'
: `Delivery fee: ${money(Number(shipping?.delivery_fee || 0), store.currency_code)}`;
'@
$newDesc = @'
: shipping?.delivery_fee == null
        ? "Merchant has not set a delivery fee yet - contact the store"
        : `Delivery fee: ${money(Number(shipping?.delivery_fee || 0), store.currency_code)}`;
'@
Replace-Once $chk $oldDesc $newDesc

# settings hub card
Replace-Once $hub "title: 'Shipping'" "title: 'Delivery'"

# order detail labels
Replace-Once $ord "Shipping / Delivery Fee" "Delivery Fee"
Replace-Once $ord "Supplier Shipping Cost" "Supplier Delivery Cost"
$oldTotal = @'
                Shipping
              </span>

              <span className="font-bold">
                {formatCurrency(order.shipping_cost, currency)}
'@
$newTotal = @'
                Delivery
              </span>

              <span className="font-bold">
                {formatCurrency(order.shipping_cost, currency)}
'@
Replace-Once $ord $oldTotal $newTotal

# ---------- 3) All checks passed -> backup, then write ----------
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path (Get-Location) (".backup-delivery-fix/" + $stamp)
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$utf8 = [System.Text.UTF8Encoding]::new($false)

foreach ($rel in $script:files.Keys) {
  $src = Join-Path (Get-Location) $rel
  $bak = Join-Path $backupDir $rel
  [System.IO.Directory]::CreateDirectory((Split-Path $bak)) | Out-Null
  [System.IO.File]::Copy($src, $bak, $true)
  $content = $script:files[$rel]
  if ($script:hadCRLF[$rel]) { $content = $content.Replace("`n", "`r`n") }
  [System.IO.File]::WriteAllText($src, $content, $utf8)
  Write-Host ("  [written] {0}" -f $rel)
}
foreach ($rel in $newFiles.Keys) {
  $dst = Join-Path (Get-Location) $rel
  if ([System.IO.File]::Exists($dst)) {
    $bak = Join-Path $backupDir $rel
    [System.IO.Directory]::CreateDirectory((Split-Path $bak)) | Out-Null
    [System.IO.File]::Copy($dst, $bak, $true)
  }
  [System.IO.Directory]::CreateDirectory((Split-Path $dst)) | Out-Null
  [System.IO.File]::WriteAllText($dst, $newFiles[$rel].Replace("`r`n", "`n"), $utf8)
  Write-Host ("  [written] {0}" -f $rel)
}

# Best-effort git branch (never fails the script)
$ErrorActionPreference = 'Continue'
try { git rev-parse --is-inside-work-tree 2>$null | Out-Null; if ($LASTEXITCODE -eq 0) { git checkout -b fix/delivery-fees 2>$null | Out-Null } } catch {}
$ErrorActionPreference = 'Stop'

Write-Host ""
Write-Host "DONE. Backups: $backupDir"
Write-Host ""
Write-Host "NEXT STEPS:"
Write-Host "  1) Apply supabase/migrations/20261219000000_fix_delivery_fees.sql to your LIVE database:"
Write-Host "     - Supabase Dashboard -> SQL Editor -> paste the file contents -> Run,  OR"
Write-Host "     - npx supabase db push   (if your CLI is linked; the SQL is idempotent)"
Write-Host "  2) npm run build"
Write-Host "  3) Merchant dashboard -> Settings -> Delivery -> set fee -> Save (must show success)."
Write-Host "  4) Customer checkout: fee shows correctly and payment initializes."
Write-Host ""
Write-Host "Remaining capital-S 'Shipping' labels elsewhere (identifiers filtered out) - review only:"
Get-ChildItem -Path src -Recurse -Include *.ts,*.tsx |
  Select-String -Pattern 'Shipping' -CaseSensitive |
  Where-Object { $_.Line -notmatch 'ShippingZone|ShippingMethod|ShippingOptions|CjShipping|getShipping|shipping-utils|ShippingData|type Shipping|import ' } |
  ForEach-Object { "  {0}:{1}: {2}" -f $_.Path, $_.LineNumber, $_.Line.Trim() }