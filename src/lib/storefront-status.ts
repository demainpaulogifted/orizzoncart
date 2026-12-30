/**
 * Single source of truth for "storefront activated".
 * Mirrors the storefront isShowcaseMode check and the cart API order block.
 * Change the requirement HERE only.
 */
export function isStorefrontActivated(merchant: any): boolean {
  if (!merchant) return false;
  const expired =
    merchant.maintenance_expires_at &&
    new Date(merchant.maintenance_expires_at) < new Date();
  return (
    merchant.is_active === true &&
    merchant.is_verified === true &&
    merchant.is_on_marketplace === true &&
    merchant.payment_receiving_status === "ACTIVE" &&
    merchant.cart_status === "ENABLED" &&
    merchant.checkout_status === "ENABLED" &&
    !expired
  );
}
