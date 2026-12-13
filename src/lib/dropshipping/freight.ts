/**
 * Verified CJ freight quotations (API 2.0 freightCalculate, Tip fallback).
 * Never invents shipping. Origins come from CJ verified warehouse inventory.
 * Quote persistence is now RELIABLE: a failed insert is an error, not a null id.
 */
import { getCJAccessToken, cjRequest, fetchCjInventory } from '@/lib/dropshipping/cj/server';
import { getExchangeRateSnapshot, convertUsd, round2, type FxSnapshot } from '@/lib/currency/exchange-rate';

export interface FreightOption {
  logisticName: string; origin: string; currency: 'USD';
  priceUSD: number; taxesFeeUSD: number; clearanceFeeUSD: number; totalUSD: number;
  aging: string; source: 'freightCalculate' | 'freightCalculateTip';
}

export function buildFreightCalculateBody(input: { origin: string; destination: { countryCode: string; zip?: string; houseNumber?: string }; items: Array<{ vid: string; quantity: number }> }) {
  const body: any = {
    startCountryCode: input.origin,
    endCountryCode: input.destination.countryCode,
    products: input.items.map((i) => ({ vid: i.vid, quantity: i.quantity })),
  };
  if (input.destination.zip) body.zip = input.destination.zip;
  if (input.destination.houseNumber) body.houseNumber = input.destination.houseNumber;
  return body;
}

export function normalizeFreightOptions(data: any, origin: string): FreightOption[] {
  const list = Array.isArray(data) ? data : [];
  return list.map((o: any): FreightOption | null => {
    const price = Number(o.logisticPrice);
    if (!o.logisticName || !Number.isFinite(price) || price < 0) return null;
    const taxes = Number(o.taxesFee) || 0;
    const clearance = Number(o.clearanceOperationFee) || 0;
    const total = Number.isFinite(Number(o.totalPostageFee)) && Number(o.totalPostageFee) > 0
      ? Number(o.totalPostageFee) : round2(price + taxes + clearance);
    return { logisticName: String(o.logisticName), origin, currency: 'USD', priceUSD: round2(price), taxesFeeUSD: round2(taxes), clearanceFeeUSD: round2(clearance), totalUSD: round2(total), aging: String(o.logisticAging || ''), source: 'freightCalculate' };
  }).filter((o): o is FreightOption => !!o).sort((a, b) => a.totalUSD - b.totalUSD);
}

export function normalizeTipOptions(data: any, origin: string): FreightOption[] {
  const list = Array.isArray(data) ? data : [];
  return list.map((o: any): FreightOption | null => {
    const name = String(o?.option?.enName || o?.channel?.enName || '');
    const base = Number(o.discountFee ?? o.wrapPostage ?? o.postage);
    if (!name || !Number.isFinite(base) || base < 0 || o.error || o.errorEn) return null;
    const taxes = Number(o.taxesFee) || 0, clearance = Number(o.clearanceOperationFee) || 0, tariff = Number(o.tariff) || 0;
    const total = Number.isFinite(Number(o.totalPostageFee)) && Number(o.totalPostageFee) > 0 ? Number(o.totalPostageFee) : round2(base + taxes + clearance + tariff);
    return { logisticName: name, origin, currency: 'USD', priceUSD: round2(base), taxesFeeUSD: round2(taxes + tariff), clearanceFeeUSD: round2(clearance), totalUSD: round2(total), aging: String(o.arrivalTime || o?.option?.arrivalTime || ''), source: 'freightCalculateTip' };
  }).filter((o): o is FreightOption => !!o).sort((a, b) => a.totalUSD - b.totalUSD);
}

/** Kept for legacy fulfilment fallback ONLY. Customer checkout must never auto-select. */
export function selectShippingOption(options: FreightOption[], preferredMethod?: string | null, preferredOrigin?: string | null): FreightOption | null {
  if (!options?.length) return null;
  if (preferredMethod) {
    const match = options.find((o) => o.logisticName === preferredMethod && (!preferredOrigin || o.origin === preferredOrigin));
    if (match) return match;
  }
  return options[0];
}

export function quoteExpiresAt(hours = 6): string { return new Date(Date.now() + hours * 3600_000).toISOString(); }
export function isQuoteFresh(expiresAt: string | null | undefined, now = Date.now()): boolean {
  return !!expiresAt && Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) > now;
}

export class FreightError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }

/** Server: real authenticated CJ quote for the actual destination + quantities. */
export async function quoteCjShipping(admin: any, input: {
  merchantId: string; storeCurrency: string;
  items: Array<{ vid: string; quantity: number; product_id?: string }>;
  destination: { countryCode: string; province?: string; zip?: string; houseNumber?: string };
  origins?: string[]; orderId?: string | null;
}): Promise<{ options: FreightOption[]; fx: FxSnapshot | null; quotedAt: string; expiresAt: string; quoteId: string; destination: any; origins: string[] }> {
  if (!/^[A-Z]{2}$/.test(String(input.destination?.countryCode || '').toUpperCase())) throw new FreightError('INVALID_DESTINATION', 'A valid destination country code is required.');
  if (!input.items?.length || input.items.some((i) => !i.vid || !Number.isInteger(i.quantity) || i.quantity < 1)) throw new FreightError('INVALID_ITEMS', 'CJ variant IDs and quantities are required for a freight quote.');

  const { data: connection } = await admin.from('dropshipping_connections')
    .select('id, merchant_id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', input.merchantId).eq('supplier', 'cj').eq('status', 'connected').maybeSingle();
  if (!connection?.api_key) throw new FreightError('CJ_NOT_CONNECTED', 'CJ is not connected to this store.');
  const token = await getCJAccessToken(connection, admin);

  let origins = (input.origins || []).filter((o) => /^[A-Z]{2}$/.test(o));
  if (!origins.length) {
    const productIds = [...new Set(input.items.map((i) => i.product_id).filter(Boolean))];
    if (productIds.length) {
      const { data: products } = await admin.from('products')
        .select('id, supplier_product_id, metadata').in('id', productIds).eq('merchant_id', input.merchantId);
      for (const p of products || []) {
        for (const o of p?.metadata?.warehouse_origins || []) if (/^[A-Z]{2}$/.test(o)) origins.push(o);
        if (!origins.length && p?.supplier_product_id) {
          const inv = await fetchCjInventory(p.supplier_product_id, token);
          origins.push(...(inv?.origins || []));
        }
      }
    }
    origins = [...new Set(origins)];
  }
  if (!origins.length) throw new FreightError('WAREHOUSE_ORIGIN_UNKNOWN', 'CJ did not report a verified warehouse origin for these items. China is NOT assumed.');

  let options: FreightOption[] = [];
  for (const origin of origins.slice(0, 3)) {
    try {
      const data = await cjRequest('/logistic/freightCalculate', { token, body: buildFreightCalculateBody({ origin, destination: input.destination, items: input.items }) });
      options.push(...normalizeFreightOptions(data, origin));
    } catch { /* try next origin */ }
  }

  if (!options.length) {
    try {
      const productIds = [...new Set(input.items.map((i) => i.product_id).filter(Boolean))];
      const { data: products } = productIds.length ? await admin.from('products').select('id, variants, metadata').in('id', productIds).eq('merchant_id', input.merchantId) : { data: [] as any[] };
      const variantMap = new Map<string, any>();
      for (const p of products || []) for (const v of p?.variants || []) variantMap.set(String(v.vid || v.id), v);
      const weight = input.items.reduce((s, i) => s + Number(variantMap.get(i.vid)?.weight || 0) * i.quantity, 0);
      const skus = input.items.map((i) => variantMap.get(i.vid)?.sku).filter(Boolean);
      if (weight > 0 && skus.length) {
        const props = (products || [])[0]?.metadata?.supplier_product_properties;
        const data = await cjRequest('/logistic/freightCalculateTip', { token, body: { reqDTOS: [{
          srcAreaCode: origins[0], destAreaCode: input.destination.countryCode,
          zip: input.destination.zip || undefined, province: input.destination.province || undefined,
          weight: Math.ceil(weight), wrapWeight: Math.ceil(weight), volume: 1,
          productProp: Array.isArray(props) && props.length ? props : ['COMMON'],
          skuList: skus, freightTrialSkuList: input.items.map((i) => ({ sku: variantMap.get(i.vid)?.sku, vid: i.vid, skuQuantity: i.quantity })),
        }] } });
        options = normalizeTipOptions(data, origins[0]);
      }
    } catch { /* no fallback available */ }
  }

  if (!options.length) throw new FreightError('NO_SHIPPING_OPTIONS', 'CJ has no shipping method for this destination and quantity. The order cannot be submitted with invented shipping.');

  const fx = await getExchangeRateSnapshot(admin, input.storeCurrency);
  const quotedAt = new Date().toISOString();
  const expiresAt = quoteExpiresAt(6);

  // Reliable persistence: a quote that cannot be saved must not be presented as quotable.
  const { data: saved, error: insertError } = await admin.from('dropshipping_shipping_quotes').insert({
    merchant_id: input.merchantId, order_id: input.orderId || null,
    destination: input.destination, origins, options,
    items: input.items.map((i) => ({ vid: i.vid, quantity: i.quantity, product_id: i.product_id || null })),
    fx, freight_usd: options[0].totalUSD, quoted_at: quotedAt, expires_at: expiresAt,
  }).select('id').single();
  if (insertError || !saved?.id) {
    throw new FreightError('QUOTE_PERSIST_FAILED', 'The shipping quote could not be recorded. Please try again.');
  }

  return { options, fx, quotedAt, expiresAt, quoteId: String(saved.id), destination: input.destination, origins };
}

export function convertedFreight(option: FreightOption, fx: FxSnapshot | null): number | null {
  return convertUsd(option.totalUSD, fx);
}

/**
 * Per-variant freight for PRICING (real CJ quotes, quantity 1, store destination).
 * Reuses the same CJ freightCalculate / Tip endpoints as checkout quotes.
 * <=10 variants: individual quotes. >10 variants: one combined quote allocated
 * by weight (or equally when weights are unknown). Never invents a price:
 * variants without a quote are reported in `unavailable`.
 * These are pricing estimates; checkout/fulfilment quotes are unchanged.
 */
export interface PricingFreightQuote {
  byVid: Record<string, FreightOption>;
  unavailable: Record<string, string>;
  method: 'per_variant' | 'allocated_by_weight' | 'allocated_equal' | 'unavailable';
  origins: string[];
}

export async function quotePricingFreightUSD(token: string, input: {
  variants: Array<{ vid: string; sku: string; weight: number }>;
  destinationCountry: string; origins: string[]; productProps?: string[];
}): Promise<PricingFreightQuote> {
  const dest = String(input.destinationCountry || '').toUpperCase();
  const origins = [...new Set((input.origins || []).filter((o) => /^[A-Z]{2}$/.test(o)))];
  const variants = (input.variants || []).filter((v) => v.vid);
  const byVid: Record<string, FreightOption> = {};
  const unavailable: Record<string, string> = {};

  if (!/^[A-Z]{2}$/.test(dest) || !variants.length || !origins.length) {
    for (const v of variants) unavailable[v.vid] = !origins.length ? 'WAREHOUSE_ORIGIN_UNKNOWN' : 'INVALID_DESTINATION';
    return { byVid, unavailable, method: 'unavailable', origins };
  }

  async function tryOrigins(items: Array<{ vid: string; quantity: number }>): Promise<FreightOption[]> {
    for (const origin of origins.slice(0, 2)) {
      try {
        const data = await cjRequest('/logistic/freightCalculate', { token, body: buildFreightCalculateBody({ origin, destination: { countryCode: dest }, items }) });
        const opts = normalizeFreightOptions(data, origin);
        if (opts.length) return opts;
      } catch { /* try next origin */ }
    }
    return [];
  }

  if (variants.length <= 10) {
    for (const v of variants) {
      const opts = await tryOrigins([{ vid: v.vid, quantity: 1 }]);
      if (opts.length) { byVid[v.vid] = opts[0]; continue; }
      if (v.weight > 0 && v.sku) {
        try {
          const data = await cjRequest('/logistic/freightCalculateTip', { token, body: { reqDTOS: [{
            srcAreaCode: origins[0], destAreaCode: dest,
            weight: Math.ceil(v.weight), wrapWeight: Math.ceil(v.weight), volume: 1,
            productProp: input.productProps?.length ? input.productProps : ['COMMON'],
            skuList: [v.sku], freightTrialSkuList: [{ sku: v.sku, vid: v.vid, skuQuantity: 1 }],
          }] } });
          const tip = normalizeTipOptions(data, origins[0]);
          if (tip.length) { byVid[v.vid] = tip[0]; continue; }
        } catch { /* unavailable */ }
      }
      unavailable[v.vid] = 'NO_SHIPPING_OPTIONS';
    }
    return { byVid, unavailable, method: 'per_variant', origins };
  }

  const quotable = variants.slice(0, 50);
  for (const v of variants.slice(50)) unavailable[v.vid] = 'QUOTE_LIMIT';
  const opts = await tryOrigins(quotable.map((v) => ({ vid: v.vid, quantity: 1 })));
  if (!opts.length) {
    for (const v of quotable) unavailable[v.vid] = 'NO_SHIPPING_OPTIONS';
    return { byVid, unavailable, method: 'unavailable', origins };
  }
  const chosen = opts[0];
  const totalWeight = quotable.reduce((s, v) => s + (v.weight > 0 ? v.weight : 0), 0);
  const byWeight = totalWeight > 0 && quotable.every((v) => v.weight > 0);
  for (const v of quotable) {
    const share = byWeight ? v.weight / totalWeight : 1 / quotable.length;
    const amount = round2(chosen.totalUSD * share);
    if (amount <= 0) { unavailable[v.vid] = 'ALLOCATION_TOO_SMALL'; continue; }
    byVid[v.vid] = { ...chosen, priceUSD: amount, taxesFeeUSD: 0, clearanceFeeUSD: 0, totalUSD: amount, logisticName: `${chosen.logisticName} (allocated)` };
  }
  return { byVid, unavailable, method: byWeight ? 'allocated_by_weight' : 'allocated_equal', origins };
}
