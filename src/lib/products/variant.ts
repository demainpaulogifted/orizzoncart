/** Pure customer-facing variant helpers (unit-tested). */
export function variantId(v: any): string { return String(v?.id || v?.vid || ''); }
export function isVariantAvailable(v: any, trackInventory: boolean): boolean {
  if (!v) return false;
  if (!trackInventory) return true;
  const n = Number(v?.inventory);
  return Number.isFinite(n) ? n > 0 : true;
}
export function resolveVariantPrice(v: any, fallback: number): number {
  const p = Number(v?.sellingPrice);
  return Number.isFinite(p) && p > 0 ? p : Number(fallback || 0);
}
export function resolveVariantImage(v: any, images: any): string | null {
  const cand = v?.image || (Array.isArray(images) ? images[0] : images);
  const url = typeof cand === 'string' ? cand : cand?.url || cand?.src;
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
}
