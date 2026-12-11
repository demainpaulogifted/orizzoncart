/**
 * Historical profit from IMMUTABLE order snapshots only.
 * Never reads current product costs - history cannot drift.
 */
import { round2 } from '@/lib/currency/exchange-rate';

export interface ProfitResult {
  status: 'verified' | 'estimated' | 'unresolved';
  profit: number | null; revenue: number | null; goodsCost: number | null; freightCost: number | null;
  currency: string; note: string;
}

export function computeOrderProfit(order: any, items: any[]): ProfitResult {
  const currency = String(order?.currency_code || order?.currency || '').toUpperCase();
  const revenue = Number(order?.total_amount);
  const cjItems = (items || []).filter((i) => i.supplier === 'cj' || i.cj_vid);
  const nonCj = (items || []).length - cjItems.length;
  const base = { currency, revenue: Number.isFinite(revenue) ? revenue : null };

  if (!cjItems.length) return { ...base, status: 'unresolved', profit: null, goodsCost: null, freightCost: null, note: 'No CJ items on this order.' };
  if (!Number.isFinite(revenue)) return { ...base, status: 'unresolved', profit: null, goodsCost: null, freightCost: null, note: 'Order revenue is not recorded.' };

  let goods = 0;
  for (const item of cjItems) {
    const lineStore = Number(item.supplier_cost_order_currency);
    if (!Number.isFinite(lineStore) || lineStore <= 0 || String(item.cost_status || '').startsWith('unresolved') || item.cost_status === 'legacy_unverified' || item.cost_status === 'pending_fx') {
      return { ...base, status: 'unresolved', profit: null, goodsCost: null, freightCost: null, note: 'Supplier cost snapshot is missing or unresolved for an item. Final profit is not shown.' };
    }
    goods += lineStore;
  }

  if (order?.supplier_shipping_cost_usd == null || order?.supplier_shipping_cost == null) {
    return { ...base, status: 'unresolved', profit: null, goodsCost: round2(goods), freightCost: null, note: 'Verified freight snapshot is missing. Final profit is not shown.' };
  }
  const freightUsd = Number(order.supplier_shipping_cost_usd);
  const freightStore = Number(order.supplier_shipping_cost);
  if (!Number.isFinite(freightUsd) || freightUsd < 0 || !Number.isFinite(freightStore)) {
    return { ...base, status: 'unresolved', profit: null, goodsCost: round2(goods), freightCost: null, note: 'Verified freight snapshot is missing. Final profit is not shown.' };
  }

  const profit = round2(revenue - goods - freightStore);
  const allVerified = cjItems.every((i) => i.cost_status === 'verified_at_checkout') && !!order?.supplier_fx_snapshot;
  const status: ProfitResult['status'] = nonCj > 0 ? 'estimated' : allVerified ? 'verified' : 'estimated';
  return {
    ...base, status, profit, goodsCost: round2(goods), freightCost: round2(freightStore),
    note: status === 'verified'
      ? 'Verified from immutable checkout snapshots (before payment-processing fees).'
      : 'Estimated - some costs were recorded at fulfilment time or the order mixes own products.',
  };
}
