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
