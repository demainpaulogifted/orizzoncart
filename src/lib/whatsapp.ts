import { formatCurrency } from "@/lib/format-currency";

/** Same normalization ConfirmWithSeller already uses (0XXXXXXXXXX -> 234...). */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let n = String(raw).replace(/[^\d+]/g, "");
  if (n.startsWith("+")) n = n.slice(1);
  if (n.startsWith("00")) n = n.slice(2);
  if (n.startsWith("0") && n.length === 11) n = "234" + n.slice(1);
  if (n.length < 10) return null;
  return n;
}

export function waLink(phone: string | null | undefined, message: string): string | null {
  const n = normalizeWhatsAppNumber(phone);
  return n ? "https://wa.me/" + n + "?text=" + encodeURIComponent(message) : null;
}

export function buildProductInquiryMessage(opts: {
  productName: string;
  price: number;
  currency: string;
  variantName?: string;
  quantity: number;
  productUrl: string;
}): string {
  const variant = opts.variantName ? " (" + opts.variantName + ")" : "";
  return (
    "Hi, I'm interested in *" + opts.productName + "*" + variant +
    "\nQty: " + opts.quantity +
    "\nPrice: " + formatCurrency(opts.price, opts.currency) + " each" +
    (opts.productUrl ? "\n\nProduct link: " + opts.productUrl : "") +
    "\n\nIs it still available?"
  );
}

export function buildCartOrderMessage(opts: {
  storeName: string;
  storeUrl: string;
  currency: string;
  subtotal: number;
  items: Array<{ name: string; variantName?: string; quantity: number; price: number; lineTotal: number }>;
}): string {
  const lines = opts.items.map((i) => {
    const variant = i.variantName ? " (" + i.variantName + ")" : "";
    return "- " + i.quantity + "x " + i.name + variant + " - " +
      formatCurrency(i.price, opts.currency) + " each = " +
      formatCurrency(i.lineTotal, opts.currency);
  });
  return (
    "Hello " + opts.storeName + ", I'd like to order from my OrizzonCart cart:\n\n" +
    lines.join("\n") +
    "\n\nSubtotal: " + formatCurrency(opts.subtotal, opts.currency) +
    "\nStore: " + opts.storeUrl +
    "\n\nPlease confirm availability, delivery and how to pay. Thank you!"
  );
}
