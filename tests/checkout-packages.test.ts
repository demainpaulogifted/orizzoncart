import { describe, it, expect } from 'vitest';
import {
  planPackages, groupByWarehouse, clusterBySharedMethods, makeGroupKey,
  type PackageItem,
} from '@/lib/dropshipping/freight-packages';
import type { FreightOption } from '@/lib/dropshipping/freight';
import { validatePackageSelections, type StoredPackage } from '@/lib/dropshipping/checkout-quote';

const opt = (name: string, origin: string, usd: number): FreightOption => ({
  logisticName: name, origin, currency: 'USD', priceUSD: usd,
  taxesFeeUSD: 0, clearanceFeeUSD: 0, totalUSD: usd, aging: '7-15', source: 'freightCalculate',
});
const stock = (m: Record<string, string[]>) => new Map(Object.entries(m));
const METHODS: Record<string, string[]> = { A: ['CJPacket', 'USPS+'], B: ['USPS+', 'DHL'], C: ['DHL'], D: ['USPS+'] };
const fakeQuote = (methods: Record<string, string[]>, multiFails = false) =>
  async (origin: string, items: PackageItem[]): Promise<FreightOption[]> => {
    if (items.length > 1 && multiFails) return [];
    const sets = items.map((i) => new Set(methods[i.vid] || []));
    const common = [...(sets[0] || [])].filter((m) => sets.every((s) => s.has(m)));
    return common.sort().map((m) => opt(m, origin, 4 * items.length));
  };
const items = (...vids: string[]): PackageItem[] => vids.map((vid) => ({ vid, quantity: 1 }));
const future = new Date(Date.now() + 3600_000).toISOString();
const past = new Date(Date.now() - 1000).toISOString();
const pkg = (origin: string, its: PackageItem[], options: FreightOption[]): StoredPackage =>
  ({ group_key: makeGroupKey(origin, its), origin, items: its, options });

describe('groupByWarehouse', () => {
  it('splits mixed-warehouse carts and keeps dual-stocked items with the largest group', () => {
    const r = groupByWarehouse(items('A', 'B', 'C', 'D'), stock({ A: ['CN'], B: ['CN', 'US'], C: ['CN'], D: ['US'] }));
    expect(r.groups).toHaveLength(2);
    expect(r.groups[0].origin).toBe('CN');
    expect(r.groups[0].items.map((i) => i.vid)).toEqual(['A', 'B', 'C']);
    expect(r.groups[1].items.map((i) => i.vid)).toEqual(['D']);
    expect(r.unassigned).toHaveLength(0);
  });
  it('reports items with no verified stock as unassigned', () => {
    const r = groupByWarehouse(items('A', 'Z'), stock({ A: ['CN'] }));
    expect(r.unassigned.map((i) => i.vid)).toEqual(['Z']);
  });
});

describe('clusterBySharedMethods', () => {
  it('clusters A+B via shared USPS+ and keeps DHL-only C separate', () => {
    const e = items('A', 'B', 'C').map((i) => ({ item: i, options: METHODS[i.vid].map((m) => opt(m, 'CN', 4)) }));
    const clusters = clusterBySharedMethods(e);
    expect(clusters.map((c) => c.map((x) => x.item.vid))).toEqual([['A', 'B'], ['C']]);
  });
});

describe('planPackages — real quotes are the only source of truth', () => {
  it('keeps ONE parcel when a single origin covers the whole cart (fast path, 1 call)', async () => {
    const r = await planPackages({ items: items('A', 'B'), stockByVid: stock({ A: ['CN'], B: ['CN'] }), quote: fakeQuote({ A: ['USPS+'], B: ['USPS+'] }) });
    expect(r.packages).toHaveLength(1);
    expect(r.calls).toBe(1);
    expect(r.unshippable).toHaveLength(0);
  });

  it('A/B/C with no common carrier become A+B (USPS+) and C (DHL) — not a blocked checkout', async () => {
    const r = await planPackages({ items: items('A', 'B', 'C'), stockByVid: stock({ A: ['CN'], B: ['CN'], C: ['CN'] }), quote: fakeQuote(METHODS) });
    expect(r.unshippable).toHaveLength(0);
    expect(r.packages).toHaveLength(2);
    const ab = r.packages.find((p) => p.items.some((i) => i.vid === 'A'))!;
    expect(ab.items.map((i) => i.vid).sort()).toEqual(['A', 'B']);
    expect(ab.options[0].logisticName).toBe('USPS+');
    const c = r.packages.find((p) => p.items.some((i) => i.vid === 'C'))!;
    expect(c.options[0].logisticName).toBe('DHL');
  });

  it('mixed warehouses: CN items A,B,C plus US-only D produce three real parcels', async () => {
    const r = await planPackages({ items: items('A', 'B', 'C', 'D'), stockByVid: stock({ A: ['CN'], B: ['CN'], C: ['CN'], D: ['US'] }), quote: fakeQuote(METHODS) });
    expect(r.packages).toHaveLength(3);
    expect(r.packages.find((p) => p.origin === 'US')!.items.map((i) => i.vid)).toEqual(['D']);
    expect(r.unshippable).toHaveLength(0);
  });

  it('route with no multi-PCS quote: group fails but every item quotes -> real single-item parcels', async () => {
    const r = await planPackages({ items: items('A', 'B'), stockByVid: stock({ A: ['CN'], B: ['CN'] }), quote: fakeQuote({ A: ['USPS+'], B: ['USPS+'] }, true) });
    expect(r.packages).toHaveLength(2);
    expect(r.packages.every((p) => p.items.length === 1 && p.options.length > 0)).toBe(true);
    expect(r.unshippable).toHaveLength(0);
  });

  it('names the genuinely unshippable item and still quotes the rest', async () => {
    const r = await planPackages({ items: items('A', 'X'), stockByVid: stock({ A: ['CN'], X: ['CN'] }), quote: fakeQuote({ A: ['USPS+'] }) });
    expect(r.packages).toHaveLength(1);
    expect(r.unshippable).toEqual([{ vid: 'X', quantity: 1, reason: 'NO_SHIPPING_OPTIONS' }]);
  });

  it('item with no verified stock is unshippable without wasting a quote call', async () => {
    const r = await planPackages({ items: items('A', 'Z'), stockByVid: stock({ A: ['CN'] }), quote: fakeQuote({ A: ['USPS+'] }) });
    expect(r.calls).toBe(1);
    expect(r.unshippable).toEqual([{ vid: 'Z', quantity: 1, reason: 'WAREHOUSE_ORIGIN_UNKNOWN' }]);
  });

  it('budget exhaustion is an error, never a fake unshippable', async () => {
    await expect(planPackages({ items: items('A', 'B', 'C'), stockByVid: stock({ A: ['CN'], B: ['CN'], C: ['CN'] }), quote: fakeQuote(METHODS), maxCalls: 2 }))
      .rejects.toMatchObject({ code: 'QUOTE_BUDGET_EXCEEDED' });
  });

  it('preferred origins are tried first (local warehouse before CN)', async () => {
    const r = await planPackages({ items: items('A'), stockByVid: stock({ A: ['CN', 'US'] }), quote: fakeQuote({ A: ['USPS+'] }), preferredOrigins: ['US', 'CN'] });
    expect(r.packages[0].origin).toBe('US');
    expect(r.calls).toBe(1);
  });

  it('group keys are order-independent and bind origin + exact quantities', () => {
    expect(makeGroupKey('CN', [{ vid: 'A', quantity: 1 }, { vid: 'B', quantity: 2 }]))
      .toBe(makeGroupKey('CN', [{ vid: 'B', quantity: 2 }, { vid: 'A', quantity: 1 }]));
    expect(makeGroupKey('CN', [{ vid: 'A', quantity: 1 }])).not.toBe(makeGroupKey('CN', [{ vid: 'A', quantity: 2 }]));
  });
});

describe('validatePackageSelections — one payment, N validated parcels', () => {
  const p1 = pkg('CN', [{ vid: 'A', quantity: 1 }, { vid: 'B', quantity: 2 }], [opt('USPS+', 'CN', 6), opt('DHL', 'CN', 9)]);
  const p2 = pkg('US', [{ vid: 'C', quantity: 1 }], [opt('USPS+', 'US', 5)]);
  const stored = { expiresAt: future, packages: [p1, p2], destination: { countryCode: 'NG' } };
  const selections = [
    { group_key: p1.group_key, logistic_name: 'USPS+', origin: 'CN' },
    { group_key: p2.group_key, logistic_name: 'USPS+', origin: 'US' },
  ];
  const base = { stored, freshPackages: [p1, p2], selections, destinationCountry: 'NG', permitted: null as string[] | null };

  it('valid selections sum freight exactly once across parcels', () => {
    const r = validatePackageSelections(base);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.selected).toHaveLength(2); expect(r.totalUSD).toBe(11); }
  });
  it('missing parcel selection blocks payment', () => {
    const r = validatePackageSelections({ ...base, selections: [selections[0]] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_SELECTION_INVALID');
  });
  it('duplicate parcel selections block payment', () => {
    const r = validatePackageSelections({ ...base, selections: [selections[0], selections[0]] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_SELECTION_INVALID');
  });
  it('carrier no longer quoted on that parcel is unavailable', () => {
    const r = validatePackageSelections({ ...base, selections: [{ ...selections[0], logistic_name: 'FedEx' }, selections[1]] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_METHOD_UNAVAILABLE');
  });
  it('price drift on any parcel requires reconfirmation', () => {
    const drifted = { ...p1, options: [opt('USPS+', 'CN', 6.5), p1.options[1]] };
    const r = validatePackageSelections({ ...base, freshPackages: [drifted, p2] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });
  it('silent re-grouping between quote and pay is rejected', () => {
    const regrouped = pkg('CN', [{ vid: 'A', quantity: 1 }, { vid: 'B', quantity: 2 }, { vid: 'C', quantity: 1 }], [opt('USPS+', 'CN', 11)]);
    const r = validatePackageSelections({ ...base, freshPackages: [regrouped], selections: [{ group_key: regrouped.group_key, logistic_name: 'USPS+', origin: 'CN' }] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });
  it('tampered group keys are rejected', () => {
    const tampered = { ...p1, group_key: 'CN|forged' };
    const r = validatePackageSelections({ ...base, freshPackages: [tampered, p2] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });
  it('expired quote requires reconfirmation', () => {
    const r = validatePackageSelections({ ...base, stored: { ...stored, expiresAt: past } });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });
  it('destination change requires reconfirmation', () => {
    const r = validatePackageSelections({ ...base, destinationCountry: 'US' });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('SHIPPING_QUOTE_CHANGED');
  });
  it('merchant-permitted methods emptying any parcel blocks payment', () => {
    const r = validatePackageSelections({ ...base, permitted: ['DHL'] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('NO_SHIPPING_OPTIONS');
  });
  it('no fresh parcels at all blocks payment', () => {
    const r = validatePackageSelections({ ...base, freshPackages: [] });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe('NO_SHIPPING_OPTIONS');
  });
});
