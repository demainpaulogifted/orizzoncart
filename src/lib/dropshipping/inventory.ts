/** Pure inventory-sync helpers (unit-tested). Never reactivates disabled products or touches prices. */
export function mergeVariantInventory(variants: any[], byVid: Map<string, number>): any[] {
  return (variants || []).map((v) => {
    const id = String(v.vid || v.id || '');
    const fresh = byVid.get(id);
    return { ...v, inventory: fresh != null ? Math.max(0, Math.floor(fresh)) : 0 };
  });
}
export function totalStock(variants: any[]): number {
  return (variants || []).reduce((s, v) => s + Math.max(0, Number(v.inventory) || 0), 0);
}
export function shouldSyncDescription(metadata: any): boolean {
  return metadata?.description_merchant_edited !== true;
}

export function variantAvailability(byVid: Map<string, number>, vid: string): number {
  const n = byVid.get(String(vid));
  return n != null ? Math.max(0, Math.floor(n)) : 0;
}
export function hasSufficientStock(byVid: Map<string, number>, vid: string, quantity: number): boolean {
  return variantAvailability(byVid, vid) >= quantity;
}
