/**
 * MASTER SWITCH - AdSense review mode.
 * ON (default): global feed, WhatsApp ordering, gated profiles, ad-free storefronts.
 * REVERSE after AdSense approval: set NEXT_PUBLIC_ADSENSE_REVIEW_MODE="false"
 * in .env.local AND in Vercel env vars, then redeploy. Nothing else to touch.
 */
export const ADSENSE_REVIEW_MODE =
  process.env.NEXT_PUBLIC_ADSENSE_REVIEW_MODE !== "false";

/** Merchant storefront subdomains are ad-free. Set "true" to restore ads there. */
export const ADS_ON_STOREFRONTS =
  process.env.NEXT_PUBLIC_ADS_ON_STOREFRONTS === "true";
