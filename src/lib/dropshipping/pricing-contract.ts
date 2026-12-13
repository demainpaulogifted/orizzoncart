/** Pure request builders shared by CjImportModal and covered by contract tests. */
export interface ApprovedVariantPrice { variantId: string; variantSku: string; price: number; }

export function buildResearchRequest(productId: string): { productId: string } {
  return { productId: String(productId || '').trim() };
}

export function buildImportPayload(input: {
  supplier: string; productId: string; approved: ApprovedVariantPrice[]; publish: boolean;
}) {
  const variantPrices: Record<string, number> = {};
  const variantSkus: Record<string, string> = {};
  for (const a of input.approved) {
    variantPrices[a.variantId] = a.price;
    variantSkus[a.variantId] = a.variantSku;
  }
  return {
    supplier: input.supplier,
    productId: input.productId,
    pricing: { mode: 'per-variant' as const, variantPrices, variantSkus },
    publish: input.publish,
  };
}
