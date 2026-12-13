/**
 * Multi-parcel CJ freight (Phase 1 engine).
 *
 * A cart may need several CJ parcels (different warehouses / different
 * carriers). Group items by verified warehouse stock, quote every parcel
 * with the real CJ freightCalculate, and isolate items CJ genuinely cannot
 * ship to the destination. Never invents shipping. One FX snapshot for the
 * whole quote. The pure planning core (planPackages) is unit-tested with an
 * injected quote function; no network is touched by the planner itself.
 */
import { getCJAccessToken, cjRequest, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import {
  buildFreightCalculateBody,
  normalizeFreightOptions,
  quoteExpiresAt,
  FreightError,
  type FreightOption,
} from '@/lib/dropshipping/freight';
import { getExchangeRateSnapshot, round2, type FxSnapshot } from '@/lib/currency/exchange-rate';

export interface PackageItem { vid: string; quantity: number; product_id?: string }
export interface FreightPackage { group_key: string; origin: string; items: PackageItem[]; options: FreightOption[] }
export interface UnshippableItem extends PackageItem { reason: string }
export interface PlannedQuote { packages: FreightPackage[]; unshippable: UnshippableItem[]; calls: number }

export function packageItemsSignature(items: Array<{ vid: string; quantity: number }>): string {
  return items.map((i) => `${i.vid}:${i.quantity}`).sort().join('|');
}

/** Stable parcel identity: warehouse origin + exact item/quantity signature. */
export function makeGroupKey(origin: string, items: Array<{ vid: string; quantity: number }>): string {
  return `${origin}|${packageItemsSignature(items)}`;
}

/** Greedy: repeatedly pick the verified origin covering the most remaining items. */
export function groupByWarehouse(
  items: PackageItem[],
  stockByVid: Map<string, string[]>,
  preferredOrigins: string[] = [],
): { groups: Array<{ origin: string; items: PackageItem[] }>; unassigned: PackageItem[] } {
  const pref = (o: string) => { const i = preferredOrigins.indexOf(o); return i === -1 ? 99 : i; };
  const remaining = [...items];
  const groups: Array<{ origin: string; items: PackageItem[] }> = [];
  while (remaining.length) {
    const count = new Map<string, number>();
    for (const it of remaining)
      for (const o of stockByVid.get(it.vid) || []) count.set(o, (count.get(o) || 0) + 1);
    if (!count.size) break;
    const origin = [...count.entries()]
      .sort((a, b) => b[1] - a[1] || pref(a[0]) - pref(b[0]) || a[0].localeCompare(b[0]))[0][0];
    const groupItems = remaining.filter((it) => (stockByVid.get(it.vid) || []).includes(origin));
    groups.push({ origin, items: groupItems });
    for (const gi of groupItems) remaining.splice(remaining.indexOf(gi), 1);
  }
  return { groups, unassigned: remaining };
}

/** Cluster items that share at least one real quoted method (intersection kept). */
export function clusterBySharedMethods(
  entries: Array<{ item: PackageItem; options: FreightOption[] }>,
): Array<Array<{ item: PackageItem; options: FreightOption[] }>> {
  const clusters: Array<{ common: Set<string>; members: Array<{ item: PackageItem; options: FreightOption[] }> }> = [];
  for (const e of entries) {
    const names = new Set(e.options.map((o) => o.logisticName));
    const hit = clusters.find((c) => [...c.common].some((m) => names.has(m)));
    if (hit) {
      hit.common = new Set([...hit.common].filter((m) => names.has(m)));
      hit.members.push(e);
    } else {
      clusters.push({ common: names, members: [e] });
    }
  }
  return clusters.map((c) => c.members);
}

/**
 * Deterministic, call-budgeted parcel planner. Real quotes are the only
 * source of truth: whole cart first, then warehouse groups, then per-item
 * isolation + compatible re-clustering. Budget exhaustion is an error,
 * never a fake "unshippable".
 */
export async function planPackages(input: {
  items: PackageItem[];
  stockByVid: Map<string, string[]>;
  quote: (origin: string, items: PackageItem[]) => Promise<FreightOption[]>;
  preferredOrigins?: string[];
  maxCalls?: number;
}): Promise<PlannedQuote> {
  const budget = input.maxCalls ?? 24;
  let calls = 0;
  const q = async (origin: string, items: PackageItem[]): Promise<FreightOption[]> => {
    calls += 1;
    if (calls > budget) throw new FreightError('QUOTE_BUDGET_EXCEEDED', 'Too many CJ quote requests for one cart. Please try again shortly.');
    try { return await input.quote(origin, items); } catch { return []; }
  };
  const pref = (o: string) => { const i = (input.preferredOrigins || []).indexOf(o); return i === -1 ? 99 : i; };
  const unshippable: UnshippableItem[] = [];
  const stocked: PackageItem[] = [];
  for (const it of input.items) {
    const origins = (input.stockByVid.get(it.vid) || []).filter((o) => /^[A-Z]{2}$/.test(o));
    if (origins.length) stocked.push(it); else unshippable.push({ ...it, reason: 'WAREHOUSE_ORIGIN_UNKNOWN' });
  }
  const packages: FreightPackage[] = [];
  const push = (origin: string, items: PackageItem[], options: FreightOption[]) =>
    packages.push({ group_key: makeGroupKey(origin, items), origin, items, options });
  const finish = (): PlannedQuote => {
    packages.sort((a, b) => a.group_key.localeCompare(b.group_key));
    return { packages, unshippable, calls };
  };

  if (!stocked.length) return finish();

  // 1) Fast path: one parcel when a single verified origin can ship everything.
  const common = [...(input.stockByVid.get(stocked[0].vid) || [])]
    .filter((o) => stocked.every((it) => (input.stockByVid.get(it.vid) || []).includes(o)))
    .sort((a, b) => pref(a) - pref(b) || a.localeCompare(b));
  for (const origin of common.slice(0, 3)) {
    const opts = await q(origin, stocked);
    if (opts.length) { push(origin, stocked, opts); return finish(); }
  }

  // 2) Warehouse groups, each quoted with its real contents.
  const { groups, unassigned } = groupByWarehouse(stocked, input.stockByVid, input.preferredOrigins);
  for (const u of unassigned) unshippable.push({ ...u, reason: 'WAREHOUSE_ORIGIN_UNKNOWN' });
  for (const g of groups) {
    const opts = await q(g.origin, g.items);
    if (opts.length) { push(g.origin, g.items, opts); continue; }
    // 3) Group failed: real per-item quotes isolate the exact blocker.
    const ok: Array<{ item: PackageItem; options: FreightOption[] }> = [];
    for (const it of g.items) {
      const io = await q(g.origin, [it]);
      if (io.length) ok.push({ item: it, options: io });
      else unshippable.push({ ...it, reason: 'NO_SHIPPING_OPTIONS' });
    }
    // 4) Re-combine compatible items; if the combined quote fails (e.g. no
    //    multi-PCS rate on the route), keep the real single-item quotes.
    for (const cluster of clusterBySharedMethods(ok)) {
      if (cluster.length === 1) { push(g.origin, [cluster[0].item], cluster[0].options); continue; }
      const items = cluster.map((c) => c.item);
      const co = await q(g.origin, items);
      if (co.length) push(g.origin, items, co);
      else for (const c of cluster) push(g.origin, [c.item], c.options);
    }
  }
  return finish();
}

export interface PackageQuoteResult extends PlannedQuote {
  fx: FxSnapshot | null; quotedAt: string; expiresAt: string; quoteId: string;
  destination: any; origins: string[]; callCount: number;
}

/** Server: authenticated multi-parcel CJ quote for the actual destination. */
export async function quoteCjShippingPackages(admin: any, input: {
  merchantId: string; storeCurrency: string;
  items: PackageItem[];
  destination: { countryCode: string; province?: string; zip?: string; houseNumber?: string };
  preferredOrigins?: string[]; orderId?: string | null;
}): Promise<PackageQuoteResult> {
  const dest = String(input.destination?.countryCode || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(dest)) throw new FreightError('INVALID_DESTINATION', 'A valid destination country code is required.');
  if (!input.items?.length || input.items.some((i) => !i.vid || !Number.isInteger(i.quantity) || i.quantity < 1))
    throw new FreightError('INVALID_ITEMS', 'CJ variant IDs and quantities are required for a freight quote.');

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', input.merchantId).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) throw new FreightError('CJ_NOT_CONNECTED', 'CJ is not connected to this store.');
  const token = await getCJAccessToken(connection, admin);

  // Per-variant verified stock map (fixes the union/short-circuit origin bug).
  const productIds = [...new Set(input.items.map((i) => i.product_id).filter(Boolean))] as string[];
  const { data: products } = productIds.length
    ? await admin.from('products').select('id, supplier_product_id, metadata').in('id', productIds).eq('merchant_id', input.merchantId)
    : { data: [] as any[] };
  const byPid = new Map<string, any>((products || []).map((p: any) => [String(p.id), p]));
  const invCache = new Map<string, any>();
  const stockByVid = new Map<string, string[]>();
  let inventoryCalls = 0;
  for (const item of input.items) {
    const p = item.product_id ? byPid.get(String(item.product_id)) : null;
    const perVid = p?.metadata?.warehouse_origins_by_vid;
    const flat = p?.metadata?.warehouse_origins;
    let origins: string[] = [];
    if (perVid && Array.isArray(perVid[item.vid])) {
      origins = perVid[item.vid].filter((o: unknown) => /^[A-Z]{2}$/.test(String(o)));
    } else if (Array.isArray(flat) && flat.length) {
      origins = flat.filter((o: unknown) => /^[A-Z]{2}$/.test(String(o)));
    } else if (p?.supplier_product_id) {
      const pid = String(p.supplier_product_id);
      if (!invCache.has(pid)) {
        inventoryCalls += 1;
        invCache.set(pid, await fetchCjInventory(pid, token));
      }
      const inv = invCache.get(pid);
      const sum = new Map<string, number>();
      for (const row of inv?.rows || [])
        if (String(row.vid) === item.vid) sum.set(String(row.countryCode), (sum.get(String(row.countryCode)) || 0) + Number(row.inventory || 0));
      origins = [...sum.entries()].filter(([, qty]) => qty >= item.quantity).map(([cc]) => cc);
    }
    stockByVid.set(item.vid, [...new Set(origins)]);
  }

  const quote = async (origin: string, items: PackageItem[]): Promise<FreightOption[]> => {
    const data = await cjRequest('/logistic/freightCalculate', {
      token,
      body: buildFreightCalculateBody({ origin, destination: input.destination, items: items.map((i) => ({ vid: i.vid, quantity: i.quantity })) }),
    });
    return normalizeFreightOptions(data, origin);
  };

  const plan = await planPackages({
    items: input.items, stockByVid, quote,
    preferredOrigins: input.preferredOrigins ?? [dest, 'CN'],
    maxCalls: Math.max(1, 24 - inventoryCalls),
  });

  if (!plan.packages.length) {
    const err = new FreightError('NO_SHIPPING_OPTIONS', 'CJ has no shipping method for these items to this destination. The order cannot be submitted with invented shipping.');
    (err as any).unshippable = plan.unshippable;
    throw err;
  }

  const fx = await getExchangeRateSnapshot(admin, input.storeCurrency);
  const quotedAt = new Date().toISOString();
  const expiresAt = quoteExpiresAt(6);
  const origins = [...new Set(plan.packages.map((p) => p.origin))];
  const freightUsd = round2(plan.packages.reduce((s, p) => s + Math.min(...p.options.map((o) => o.totalUSD)), 0));

  const { data: saved, error: insertError } = await admin.from('dropshipping_shipping_quotes').insert({
    merchant_id: input.merchantId, order_id: input.orderId || null,
    destination: input.destination, origins,
    options: plan.packages.flatMap((p) => p.options),
    packages: plan.packages, unshippable: plan.unshippable,
    items: input.items.map((i) => ({ vid: i.vid, quantity: i.quantity, product_id: i.product_id || null })),
    fx, freight_usd: freightUsd, quoted_at: quotedAt, expires_at: expiresAt,
  }).select('id').single();
  if (insertError || !saved?.id) throw new FreightError('QUOTE_PERSIST_FAILED', 'The shipping quote could not be recorded. Please try again.');

  return { ...plan, fx, quotedAt, expiresAt, quoteId: String(saved.id), destination: input.destination, origins, callCount: inventoryCalls + plan.calls };
}
