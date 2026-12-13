/**
 * Pure customer-quote helpers: same FX snapshot for every option, aging shown
 * in days only when CJ's returned value supports it, and strict reconfirmation
 * when a quote expires or changes. Browser-supplied amounts are never trusted.
 */
import type { FreightOption } from '@/lib/dropshipping/freight';
import { isQuoteFresh } from '@/lib/dropshipping/freight';
import { filterPermittedOptions } from '@/lib/dropshipping/shipping-settings';
import { convertUsd, round2, type FxSnapshot } from '@/lib/currency/exchange-rate';

export interface CustomerShippingOption {
  logistic_name: string;
  origin: string;
  aging: string;
  aging_label: string;
  total_usd: number;
  total_store: number;
  price_usd: number;
  taxes_fee_usd: number;
  clearance_fee_usd: number;
  source: string;
}

export function formatAging(aging: unknown): string {
  const raw = String(aging ?? '').trim();
  const range = raw.match(/^(\d+)\s*-\s*(\d+)$/);
  if (range) return `${range[1]}-${range[2]} days`;
  const single = raw.match(/^(\d+)$/);
  if (single) return `${single[1]} days`;
  return raw || 'Delivery estimate unavailable';
}

/** Every option converted with the SAME recorded FX snapshot. Null when FX unavailable. */
export function toCustomerOptions(options: FreightOption[], fx: FxSnapshot | null): CustomerShippingOption[] | null {
  if (!fx) return null;
  const out: CustomerShippingOption[] = [];
  for (const o of options) {
    const total = convertUsd(o.totalUSD, fx);
    if (total == null) return null;
    out.push({
      logistic_name: o.logisticName, origin: o.origin, aging: o.aging,
      aging_label: formatAging(o.aging), total_usd: o.totalUSD, total_store: total,
      price_usd: o.priceUSD, taxes_fee_usd: o.taxesFeeUSD, clearance_fee_usd: o.clearanceFeeUSD, source: o.source,
    });
  }
  return out;
}

export function itemsSignature(items: Array<{ vid: string; quantity: number }>): string {
  return items.map((i) => `${i.vid}:${i.quantity}`).sort().join('|');
}

export type QuoteCheck =
  | { ok: true; selected: FreightOption }
  | { ok: false; code: 'NO_SHIPPING_OPTIONS' | 'SHIPPING_METHOD_UNAVAILABLE' | 'SHIPPING_QUOTE_CHANGED'; reason: string };

export function validateSelectedQuote(input: {
  stored: { expiresAt?: string | null; selected?: any; options?: FreightOption[]; destination?: any; items?: any[] } | null;
  freshOptions: FreightOption[];
  freshItems: Array<{ vid: string; quantity: number }>;
  method: string;
  origin?: string | null;
  destinationCountry: string;
  permitted: string[] | null;
}): QuoteCheck {
  const permittedOptions = filterPermittedOptions(input.freshOptions, input.permitted);
  if (!permittedOptions.length) {
    return { ok: false, code: 'NO_SHIPPING_OPTIONS', reason: 'CJ has no permitted shipping method for this destination and quantity. Delivery is unavailable and payment cannot proceed.' };
  }
  const match = permittedOptions.find(
    (o) => o.logisticName === input.method && (!input.origin || o.origin === input.origin)
  );
  if (!match) {
    return { ok: false, code: 'SHIPPING_METHOD_UNAVAILABLE', reason: 'The shipping method you selected is no longer available. Please choose one of the updated options and confirm again.' };
  }
  const stored = input.stored;
  // The quotation flow persists the offered options but leaves `selected` NULL
  // (the customer chooses afterwards). Recover the saved option from stored.options
  // by exact carrier name + warehouse origin; fall back to an explicit selected row.
  const storedOptions: FreightOption[] = Array.isArray(stored?.options) ? (stored!.options as FreightOption[]) : [];
  const savedOption: any =
    storedOptions.find(
      (o) => o.logisticName === input.method && (!input.origin || o.origin === input.origin)
    ) ?? stored?.selected ?? null;
  const samePrice = !!savedOption &&
    savedOption.logisticName === match.logisticName &&
    savedOption.origin === match.origin &&
    Math.abs(Number(savedOption.totalUSD) - match.totalUSD) < 0.005;
  const sameDestination = stored?.destination?.countryCode === input.destinationCountry;
  const sameItems = Array.isArray(stored?.items) &&
    itemsSignature(stored!.items as any) === itemsSignature(input.freshItems);
  if (!stored || !isQuoteFresh(stored.expiresAt) || !samePrice || !sameDestination || !sameItems) {
    return { ok: false, code: 'SHIPPING_QUOTE_CHANGED', reason: 'Your shipping quote expired or changed. Review the updated options and confirm again — you will not be charged a different amount silently.' };
  }
  return { ok: true, selected: match };
}

/** Freight is added exactly once: merchant fee (non-CJ items) + CJ freight. */
export function combinedShippingCost(merchantFee: number, cjFreight: number): number {
  return round2(Math.max(0, Number(merchantFee) || 0) + Math.max(0, Number(cjFreight) || 0));
}

// ===== Multi-parcel selections (Phase 1) ===================================
// One customer payment covers N CJ parcels. Every parcel's selection is
// validated against a fresh server quote; silent re-grouping is rejected.

export interface PackageSelection { group_key: string; logistic_name: string; origin: string }
export interface StoredPackage {
  group_key: string; origin: string;
  items: Array<{ vid: string; quantity: number }>;
  options: FreightOption[];
}
export type PackagesCheck =
  | { ok: true; selected: Array<{ group_key: string; origin: string; option: FreightOption }>; totalUSD: number }
  | { ok: false; code: 'NO_SHIPPING_OPTIONS' | 'SHIPPING_METHOD_UNAVAILABLE' | 'SHIPPING_QUOTE_CHANGED' | 'SHIPPING_SELECTION_INVALID'; reason: string };

const RECONFIRM = 'Your shipping quote expired or changed. Review the updated options and confirm again — you will not be charged a different amount silently.';

export function validatePackageSelections(input: {
  stored: { expiresAt?: string | null; packages?: StoredPackage[]; destination?: any } | null;
  freshPackages: StoredPackage[];
  selections: PackageSelection[];
  destinationCountry: string;
  permitted: string[] | null;
}): PackagesCheck {
  const fresh = input.freshPackages || [];
  if (!fresh.length) return { ok: false, code: 'NO_SHIPPING_OPTIONS', reason: 'CJ has no shipping method for this destination and quantity. Delivery is unavailable and payment cannot proceed.' };
  const permittedFresh = fresh.map((p) => ({ ...p, options: filterPermittedOptions(p.options, input.permitted) }));
  const empty = permittedFresh.find((p) => !p.options.length);
  if (empty) return { ok: false, code: 'NO_SHIPPING_OPTIONS', reason: `No permitted CJ shipping method for the parcel from ${empty.origin}. Delivery is unavailable and payment cannot proceed.` };
  // Parcel keys must be authentic (origin + exact items signature).
  for (const p of permittedFresh) {
    if (p.group_key !== `${p.origin}|${itemsSignature(p.items)}`) return { ok: false, code: 'SHIPPING_QUOTE_CHANGED', reason: RECONFIRM };
  }
  const stored = input.stored;
  if (!stored || !isQuoteFresh(stored.expiresAt) || stored.destination?.countryCode !== input.destinationCountry)
    return { ok: false, code: 'SHIPPING_QUOTE_CHANGED', reason: RECONFIRM };
  const storedPkgs: StoredPackage[] = Array.isArray(stored.packages) ? stored.packages : [];
  const keySet = (ps: StoredPackage[]) => ps.map((p) => p.group_key).sort().join('||');
  if (keySet(storedPkgs) !== keySet(permittedFresh))
    return { ok: false, code: 'SHIPPING_QUOTE_CHANGED', reason: 'Your parcels were re-grouped because stock or shipping changed. Review the updated parcels and confirm again.' };
  const sels = input.selections || [];
  if (sels.length !== permittedFresh.length || new Set(sels.map((s) => s.group_key)).size !== sels.length)
    return { ok: false, code: 'SHIPPING_SELECTION_INVALID', reason: 'Please choose one shipping option for each parcel before paying.' };
  const selected: Array<{ group_key: string; origin: string; option: FreightOption }> = [];
  for (const p of permittedFresh) {
    const sel = sels.find((s) => s.group_key === p.group_key);
    if (!sel) return { ok: false, code: 'SHIPPING_SELECTION_INVALID', reason: 'Please choose one shipping option for each parcel before paying.' };
    const match = p.options.find((o) => o.logisticName === sel.logistic_name && o.origin === sel.origin && o.origin === p.origin);
    if (!match) return { ok: false, code: 'SHIPPING_METHOD_UNAVAILABLE', reason: 'The shipping method you selected is no longer available. Please choose one of the updated options and confirm again.' };
    const sp = storedPkgs.find((x) => x.group_key === p.group_key);
    const saved = (sp?.options || []).find((o) => o.logisticName === match.logisticName && o.origin === match.origin);
    if (!saved || Math.abs(Number(saved.totalUSD) - match.totalUSD) >= 0.005)
      return { ok: false, code: 'SHIPPING_QUOTE_CHANGED', reason: RECONFIRM };
    selected.push({ group_key: p.group_key, origin: p.origin, option: match });
  }
  return { ok: true, selected, totalUSD: round2(selected.reduce((s, x) => s + x.option.totalUSD, 0)) };
}
