/** Pure pricing/variant logic - fully unit-tested. */
import { isValidCurrencyCode, round2 } from '@/lib/currency/exchange-rate';

export interface NormalizedVariant {
  id: string; vid: string; pid: string; sku: string; name: string; variantKey: string;
  priceUSD: number; costIsRange: boolean; costMinUSD: number | null;
  sellingPrice?: number; inventory: number; image: string | null; weight: number;
  countryCode: string | null;
}

/** Handles numeric CJ prices AND "12.50-14.20" ranges (conservative upper bound). */
export function parseCjPrice(value: unknown): { costUSD: number; isRange: boolean; minUSD: number | null } | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return { costUSD: round2(value), isRange: false, minUSD: null };
  const s = String(value ?? '').trim();
  if (!s) return null;
  const range = s.match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/);
  if (range) {
    const a = Number(range[1]), b = Number(range[2]);
    if (a > 0 && b > 0) return { costUSD: round2(Math.max(a, b)), isRange: true, minUSD: round2(Math.min(a, b)) };
    return null;
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? { costUSD: round2(n), isRange: false, minUSD: null } : null;
}

export function normalizeCjVariants(detail: any, specs?: any, inventoryByVid?: Map<string, number>): NormalizedVariant[] {
  const source: any[] = Array.isArray(detail?.stanProducts) ? detail.stanProducts
    : Array.isArray(detail?.variants) ? detail.variants
    : Array.isArray(specs?.variants) ? specs.variants : [];
  const pid = String(detail?.id || detail?.pid || specs?.pid || '');
  return source.slice(0, 200).map((v: any) => {
    const vid = String(v.id || v.vid || '');
    const price = parseCjPrice(v.sellprice ?? v.variantSellPrice ?? v.sellPrice);
    const inv = inventoryByVid?.get(vid)
      ?? Number(v.totalInventory ?? v.inventory ?? (Array.isArray(v.inventories) ? v.inventories.reduce((s: number, i: any) => s + Number(i.totalInventory || 0), 0) : 0));
    const img = String(v.img || v.variantImage || '');
    return {
      id: vid, vid, pid: String(v.pid || pid),
      sku: String(v.sku || v.variantSku || ''),
      name: String(v.nameen || v.variantNameEn || v.name || ''),
      variantKey: String(v.variantkey || v.variantKey || ''),
      priceUSD: price?.costUSD ?? 0,
      costIsRange: price?.isRange ?? false,
      costMinUSD: price?.minUSD ?? null,
      inventory: Number.isFinite(inv) ? Math.max(0, Math.floor(inv)) : 0,
      image: /^https?:\/\//i.test(img) ? img : null,
      weight: Number(v.weight ?? v.variantWeight ?? 0) || 0,
      countryCode: String(v.countryCode || v.inventories?.[0]?.countryCode || '').toUpperCase() || null,
    };
  }).filter((v: NormalizedVariant) => v.vid);
}

export function resolveVariantPricing(variants: NormalizedVariant[], pricing: any): { variants: NormalizedVariant[] } | { error: string } {
  const mode = pricing?.mode === 'per-variant' ? 'per-variant' : 'uniform';
  if (mode === 'uniform') {
    const p = Number(pricing?.uniformPrice);
    if (!Number.isFinite(p) || p <= 0) return { error: 'Enter a valid uniform selling price greater than zero.' };
    return { variants: variants.map((v) => ({ ...v, sellingPrice: round2(p) })) };
  }
  const map = pricing?.variantPrices || {};
  const missing: string[] = [];
  const out = variants.map((v) => {
    const p = Number(map[v.vid]);
    if (!Number.isFinite(p) || p <= 0) { missing.push(v.variantKey || v.sku || v.vid); return v; }
    return { ...v, sellingPrice: round2(p) };
  });
  if (missing.length) return { error: `Set a valid selling price for: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '...' : ''}` };
  return { variants: out };
}

export function computeVariantMargin(sellingPrice: number | undefined, costUSD: number, fxRate: number | null):
  { status: 'ok' | 'loss' | 'unknown' | 'unpriced'; costStore: number | null; margin: number | null; marginPct: number | null } {
  if (!Number.isFinite(Number(sellingPrice)) || Number(sellingPrice) <= 0) return { status: 'unpriced', costStore: null, margin: null, marginPct: null };
  if (fxRate == null || !Number.isFinite(fxRate) || !Number.isFinite(costUSD) || costUSD <= 0) return { status: 'unknown', costStore: null, margin: null, marginPct: null };
  const costStore = round2(costUSD * fxRate);
  const margin = round2(Number(sellingPrice) - costStore);
  return { status: margin <= 0 ? 'loss' : 'ok', costStore, margin, marginPct: round2((margin / Number(sellingPrice)) * 100) };
}

export function validateStoreLocale(merchant: any): { currency: string; country: string } | { error: string } {
  const currency = String(merchant?.currency_code || '').toUpperCase();
  const country = String(merchant?.country_code || '').toUpperCase();
  if (!isValidCurrencyCode(currency)) return { error: 'Your store currency is missing or invalid. Set it in store settings before importing (no default currency is assumed).' };
  if (!/^[A-Z]{2}$/.test(country)) return { error: 'Your store country is missing or invalid. Set it in store settings before importing.' };
  return { currency, country };
}

/** Checkout variant resolution - CJ items must map to a real CJ VID. */
export function resolveCheckoutVariant(product: any, item: any): { variant: any | null; error?: string } {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  if (!variants.length) return { variant: null };
  const requested = String(item?.variant_id || item?.variantId || item?.variant?.id || '');
  let variant = variants.find((v: any) => String(v.id || v.vid || '') === requested) || null;
  if (!variant && variants.length === 1) variant = variants[0];
  if (!variant && product?.supplier === 'cj') return { variant: null, error: 'Please re-select the product option in your cart before checkout.' };
  return { variant };
}

export function computeItemCostSnapshot(unitCostUSD: number | null, quantity: number, fxRate: number | null):
  { lineCostUSD: number | null; lineCostStore: number | null } {
  if (unitCostUSD == null || !Number.isFinite(unitCostUSD) || unitCostUSD <= 0) return { lineCostUSD: null, lineCostStore: null };
  const lineCostUSD = round2(unitCostUSD * quantity);
  return { lineCostUSD, lineCostStore: fxRate != null && Number.isFinite(fxRate) ? round2(lineCostUSD * fxRate) : null };
}
