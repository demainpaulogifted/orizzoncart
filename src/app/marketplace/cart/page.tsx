"use client";
import { ADSENSE_REVIEW_MODE } from "@/lib/review-mode";
import { buildCartOrderMessage } from "@/lib/whatsapp";
import { MarketplaceWhatsAppButton } from "@/components/marketplace/MarketplaceWhatsAppButton";
import { CartSkeleton } from '@/components/ui/Skeletons';
import { formatCurrency } from "@/lib/format-currency";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { SafeImage } from "@/components/ui/SafeImage";
import {
  ArrowLeft,
  ExternalLink,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Store,
  LoaderCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  getSharedCart,
  updateSharedCartItem,
  removeSharedCartItem,
  type SharedCartItem,
} from "@/lib/marketplace-cart-client";

function getImageUrl(raw: unknown): string | null {
  if (!raw) return null;

  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return getImageUrl(parsed);
    } catch {
      return raw.startsWith("http") || raw.startsWith("/")
        ? raw
        : null;
    }
  }

  if (Array.isArray(raw)) {
    return raw.length > 0 ? getImageUrl(raw[0]) : null;
  }

  if (typeof raw === "object") {
    const value = raw as {
      url?: unknown;
      src?: unknown;
    };

    return getImageUrl(value.url ?? value.src);
  }

  return null;
}

function formatNaira(value: number) {
  return formatCurrency(value, "NGN");
}

function getStoreUrl(slug: string) {
  if (!slug) return "/";

  return `https://${slug}.orizzoncart.com.ng`;
}

export default function MarketplaceCartPage() {
  const [items, setItems] = useState<SharedCartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyItems, setBusyItems] = useState<string[]>([]);

  const loadCart = useCallback(async () => {
    try {
      const data = await getSharedCart();
      setItems(data);
    } catch (error) {
      console.error("Could not load shared cart:", error);
      toast.error("Could not load your cart. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCart();

    const handleCartUpdated = async () => {
      try {
        const response = await fetch("/api/marketplace-cart", {
          credentials: "include",
          cache: "no-store",
        });

        if (!response.ok) return;

        const result = await response.json();
        setItems(Array.isArray(result.items) ? result.items : []);
      } catch (error) {
        console.error("Could not refresh shared cart:", error);
      }
    };

    window.addEventListener("cart-updated", handleCartUpdated);

    return () => {
      window.removeEventListener("cart-updated", handleCartUpdated);
    };
  }, [loadCart]);

  const markBusy = (key: string, busy: boolean) => {
    setBusyItems((current) =>
      busy
        ? [...current.filter((item) => item !== key), key]
        : current.filter((item) => item !== key)
    );
  };

  const changeQuantity = async (
    item: SharedCartItem,
    quantity: number
  ) => {
    const key = `${item.merchant_id}:${item.product_id}:${item.variant_id || ""}`;

    if (busyItems.includes(key)) return;

    markBusy(key, true);

    try {
      const updatedItems = await updateSharedCartItem(
        item.merchant_id,
        item.product_id,
        quantity,
        item.variant_id || ""
      );

      setItems(updatedItems);
    } catch (error) {
      console.error("Could not update cart quantity:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update the quantity."
      );
    } finally {
      markBusy(key, false);
    }
  };

  const removeItem = async (item: SharedCartItem) => {
    const key = `${item.merchant_id}:${item.product_id}:${item.variant_id || ""}`;

    if (busyItems.includes(key)) return;

    markBusy(key, true);

    try {
      const updatedItems = await removeSharedCartItem(
        item.merchant_id,
        item.product_id,
        item.variant_id || ""
      );

      setItems(updatedItems);
      toast.success("Item removed from your cart.");
    } catch (error) {
      console.error("Could not remove cart item:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not remove this item."
      );
    } finally {
      markBusy(key, false);
    }
  };

  const groupedCarts = Object.values(
    items.reduce<
      Record<
        string,
        {
          merchant_id: string;
          merchant_name: string;
          merchant_slug: string;
          merchant_whatsapp: string | null;
          storefront_active: boolean;
          items: SharedCartItem[];
        }
      >
    >((groups, item) => {
      const key = item.merchant_id;

      if (!groups[key]) {
        groups[key] = {
          merchant_id: item.merchant_id,
          merchant_name: item.merchant_name,
          merchant_slug: item.merchant_slug,
          merchant_whatsapp: item.merchant_whatsapp || null,
          storefront_active: item.storefront_active !== false,
          items: [],
        };
      }

      groups[key].items.push(item);
      return groups;
    }, {})
  );

  const totalItems = items.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          <Link
            href="/"
            className="-ml-2 rounded-full p-2 text-gray-600 hover:bg-gray-100"
            aria-label="Back to marketplace"
          >
            <ArrowLeft size={20} />
          </Link>

          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900">
              Your Carts
            </h1>
            <p className="text-sm text-gray-500">
              {totalItems} {totalItems === 1 ? "item" : "items"} across{" "}
              {groupedCarts.length}{" "}
              {groupedCarts.length === 1 ? "store" : "stores"}
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6">
        {/* Track Past Orders */}
        <div className="mb-4 rounded-2xl border border-gray-100 bg-white px-4 py-4 shadow-sm">
          <div className="flex flex-col items-center gap-2 text-center sm:flex-row sm:justify-between sm:text-left">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">
                Already purchased something?
              </h3>
              <p className="mt-0.5 text-xs text-gray-500">
                Find your previous orders and tracking information.
              </p>
            </div>
            <Link
              href="/marketplace/orders"
              className="inline-flex items-center gap-2 rounded-full bg-purple-50 px-4 py-2 text-sm font-semibold text-purple-700 transition hover:bg-purple-100"
            >
              📦 Track Past Orders
            </Link>
          </div>
        </div>

        {/* Returns, Refunds and Exchanges Policy */}
        <div className="mb-6 rounded-2xl border border-purple-200 bg-purple-50 p-4">
          <h2 className="text-sm font-bold text-purple-900">
            ↩️ Returns, Refunds & Exchanges
          </h2>
          <p className="mt-1 text-xs text-gray-600">
            Learn how product returns and refunds are handled on OrizzonCart.
          </p>
          <Link
            href="/return-policy"
            className="mt-2 inline-block text-sm font-bold text-purple-700 hover:text-purple-900"
          >
            Read our Returns & Refunds Policy →
          </Link>
        </div>

        {loading ? (
          <CartSkeleton />
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-gray-100 bg-white px-5 py-16 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
              <ShoppingBag size={32} className="text-gray-400" />
            </div>

            <h2 className="mb-2 text-lg font-semibold text-gray-900">
              Your cart is empty
            </h2>

            <p className="mb-6 text-sm text-gray-500">
              Browse OrizzonCart and add products from your favourite stores.
            </p>

            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-full bg-purple-600 px-6 py-3 font-semibold text-white transition hover:bg-purple-700"
            >
              Start Shopping
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedCarts.map((merchantCart) => {
              const storeSubtotal = merchantCart.items.reduce(
                (sum, item) => sum + item.line_total,
                0
              );

              const storeItemCount = merchantCart.items.reduce(
                (sum, item) => sum + item.quantity,
                0
              );

              return (
                <section
                  key={merchantCart.merchant_id}
                  className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-purple-700">
                        <Store size={17} />
                      </div>

                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-bold text-gray-900">
                          {merchantCart.merchant_name}
                        </h2>
                        <p className="text-xs text-gray-500">
                          {storeItemCount}{" "}
                          {storeItemCount === 1 ? "item" : "items"}
                        </p>
                      </div>
                    </div>

                    {(!ADSENSE_REVIEW_MODE || merchantCart.storefront_active) && (
                      <Link
                        href={getStoreUrl(merchantCart.merchant_slug)}
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-purple-600 hover:text-purple-800"
                      >
                        View store & checkout
                        <ExternalLink size={13} />
                      </Link>
                    )}
                  </div>

                  <div className="divide-y divide-gray-100">
                    {merchantCart.items.map((item) => {
                      const key = `${item.merchant_id}:${item.product_id}:${item.variant_id || ""}`;
                      const isBusy = busyItems.includes(key);
                      const imageUrl = getImageUrl(item.image);

                      return (
                        <div
                          key={key}
                          className="flex gap-2 p-2.5 sm:gap-3"
                        >
                          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-gray-100 bg-gray-50 sm:h-16 sm:w-16">
                            {imageUrl ? (
                              <SafeImage src={imageUrl} alt={item.name} fill className="object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-3xl">
                                {item.is_digital ? "📄" : "🛍️"}
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <h3 className="line-clamp-2 text-xs font-semibold text-gray-900 sm:text-sm">
                              {item.name}
                            </h3>

                            {item.variant_name && (
                              <p className="mt-0.5 text-xs text-gray-500">
                                Variant: {item.variant_name}
                              </p>
                            )}

                            <p className="mt-0.5 text-sm font-bold text-purple-700">
                              {formatCurrency(item.price, item.currency_code)}
                            </p>

                            <div className="mt-2 flex flex-wrap items-center gap-1">
                              <div className="inline-flex items-center overflow-hidden rounded-lg border border-gray-200">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void changeQuantity(
                                      item,
                                      item.quantity - 1
                                    )
                                  }
                                  disabled={isBusy}
                                  className="p-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                                  aria-label={`Decrease quantity of ${item.name}`}
                                >
                                  <Minus size={14} />
                                </button>

                                <span className="min-w-7 text-center text-xs font-semibold">
                                  {item.quantity}
                                </span>

                                <button
                                  type="button"
                                  onClick={() =>
                                    void changeQuantity(
                                      item,
                                      item.quantity + 1
                                    )
                                  }
                                  disabled={isBusy || item.quantity >= 99}
                                  className="p-2 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                                  aria-label={`Increase quantity of ${item.name}`}
                                >
                                  <Plus size={14} />
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => void removeItem(item)}
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <LoaderCircle
                                    size={14}
                                    className="animate-spin"
                                  />
                                ) : (
                                  <Trash2 size={14} />
                                )}
                                Remove
                              </button>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <p className="text-xs font-bold text-gray-900">
                              {formatCurrency(item.line_total, item.currency_code)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50 px-3 py-2">
                    <span className="text-sm text-gray-600">
                      Store subtotal
                    </span>
                    <span className="font-bold text-gray-900">
                      {formatCurrency(storeSubtotal, merchantCart.items[0]?.currency_code)}
                    </span>
                  </div>

                  {ADSENSE_REVIEW_MODE && (
                    <div className="border-t border-gray-100 bg-white px-3 py-2.5">
                      <MarketplaceWhatsAppButton
                        phone={merchantCart.merchant_whatsapp}
                        message={buildCartOrderMessage({
                          storeName: merchantCart.merchant_name,
                          storeUrl: getStoreUrl(merchantCart.merchant_slug),
                          currency: merchantCart.items[0]?.currency_code || "NGN",
                          subtotal: storeSubtotal,
                          items: merchantCart.items.map((i) => ({
                            name: i.name,
                            variantName: i.variant_name,
                            quantity: i.quantity,
                            price: i.price,
                            lineTotal: i.line_total,
                          })),
                        })}
                        label="Send this order on WhatsApp"
                        fullWidth
                      />
                    </div>
                  )}
                </section>
              );
            })}

            <div className="rounded-xl border border-purple-100 bg-purple-50 p-3">
              <h2 className="text-sm font-bold text-purple-900">
                {ADSENSE_REVIEW_MODE
                  ? "Order via WhatsApp - checkout lives in each store"
                  : "Checkout separately with each store"}
              </h2>
              <p className="mt-1 text-xs leading-5 text-gray-700">
                {ADSENSE_REVIEW_MODE
                  ? "There is no checkout on the marketplace. Send your cart to the seller on WhatsApp, or open their store to check out there. Prices stay in each seller's posted currency."
                  : "Select 'View store & checkout' above to see the store information, delivery details and payment options, then complete your order directly in that store. There is no combined checkout for different stores."}
              </p>
            </div>

            <Link
              href="/"
              className="flex w-full items-center justify-center rounded-xl border border-purple-200 bg-white px-5 py-3 text-sm font-semibold text-purple-700"
            >
              Continue Shopping
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}