"use client";
import { formatCurrency } from "@/lib/format-currency";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { SafeImage } from "@/components/ui/SafeImage";
import {
  getSharedCart,
  updateSharedCartItem,
  removeSharedCartItem,
  type SharedCartItem,
} from "@/lib/marketplace-cart-client";
import {
  getShippingZoneForState,
  getShippingZoneFee,
  type ShippingZone,
} from "@/lib/shipping-utils";
import { getSubdivisions, getPostalInfo, isPostalValid } from "@/lib/geo/subdivisions";

type ShippingMethod = "DELIVERY" | "PICKUP" | "LOCAL";

type CheckoutForm = {
  name: string;
  email: string;
  phone: string;
  address_line1: string;
  city: string;
  state: string;
  postal_code: string;
};

type CjShippingOption = {
  logistic_name: string;
  origin: string;
  aging: string;
  aging_label: string;
  total_usd: number;
  total_store: number;
};

type CjPackage = {
  group_key: string;
  origin: string;
  items: Array<{ product_id: string; vid: string; quantity: number; product_name?: string }>;
  options: CjShippingOption[];
};
type CjUnshippable = { product_id?: string; vid: string; quantity: number; product_name?: string; reason: string };
type CjQuote = {
  has_cj_items: boolean;
  options?: CjShippingOption[];
  packages?: CjPackage[];
  unshippable?: CjUnshippable[];
  shipping_quote_id?: string;
  shipping_quote_expires_at?: string;
  merchant_delivery_fee?: number | null;
  merchant_delivery_label?: string;
  currency?: string;
};

type ShippingOptions = {
  delivery?: boolean;
  delivery_fee?: number | string;
  pickup?: boolean;
  pickup_address?: string;
  local?: boolean;
  local_label?: string;
  zones?: ShippingZone[];
};

type DeliveryOption = {
  id: ShippingMethod;
  icon: string;
  title: string;
  desc: string;
};

function getImageUrl(raw: unknown): string | null {
  if (!raw) return null;

  if (typeof raw === "string") {
    try {
      return getImageUrl(JSON.parse(raw));
    } catch {
      return raw.startsWith("http://") ||
        raw.startsWith("https://") ||
        raw.startsWith("/")
        ? raw
        : null;
    }
  }

  if (Array.isArray(raw)) {
    return raw.length > 0 ? getImageUrl(raw[0]) : null;
  }

  if (typeof raw === "object") {
    const image = raw as { url?: unknown; src?: unknown };
    return getImageUrl(image.url ?? image.src);
  }

  return null;
}

function money(value: number, currencyCode: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode || "NGN",
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  } catch {
    return `${currencyCode || "NGN"} ${Number(value || 0).toLocaleString()}`;
  }
}

export default function CheckoutPage() {
  const params = useParams();
  const rawParams = params as Record<string, string | string[] | undefined>;
  const slugValue = rawParams.store_slug ?? rawParams.slug;
  const slug = Array.isArray(slugValue) ? slugValue[0] : slugValue || "";

  const [cart, setCart] = useState<SharedCartItem[]>([]);
  const [shipping, setShipping] = useState<ShippingOptions | null>(null);
  const [store, setStore] = useState({
    country_code: "NG",
    currency_code: "NGN",
  });
  const [loading, setLoading] = useState(true);
  const [busyItems, setBusyItems] = useState<string[]>([]);
  const [method, setMethod] = useState<ShippingMethod>("DELIVERY");
  const [form, setForm] = useState<CheckoutForm>({
    name: "",
    email: "",
    phone: "",
    address_line1: "",
    city: "",
    state: "",
    postal_code: "",
  });
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const [cjQuote, setCjQuote] = useState<CjQuote | null>(null);
  const [cjLoading, setCjLoading] = useState(false);
  const [cjError, setCjError] = useState("");
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, CjShippingOption>>({});

  const loadCart = useCallback(async () => {
    if (!slug) {
      setCart([]);
      setLoading(false);
      return;
    }

    try {
      const items = await getSharedCart();
      setCart(items.filter((item) => item.merchant_slug === slug));
      setError("");
    } catch (e) {
      console.error("Checkout cart load failed:", e);
      setError("Could not load your cart. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadCart();
    const onCartUpdated = () => void loadCart();
    window.addEventListener("cart-updated", onCartUpdated);
    return () => window.removeEventListener("cart-updated", onCartUpdated);
  }, [loadCart]);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    async function loadShipping() {
      try {
        const response = await fetch(
          `/api/products?slug=${encodeURIComponent(slug)}`,
          { cache: "no-store" }
        );
        const data = await response.json();

        if (cancelled) return;
        if (!response.ok) {
          throw new Error(data.error || "Could not load store delivery options.");
        }

        const countryCode = String(data.store?.country_code || "NG").toUpperCase();
        const currencyCode = String(data.store?.currency_code || "NGN").toUpperCase();

        setStore({
          country_code: countryCode,
          currency_code: currencyCode,
        });

        const shippingOptions: ShippingOptions | null = data.shipping || null;
        setShipping(shippingOptions);

        if (shippingOptions?.delivery) setMethod("DELIVERY");
        else if (shippingOptions?.local) setMethod("LOCAL");
        else if (shippingOptions?.pickup) setMethod("PICKUP");
      } catch (e) {
        if (!cancelled) {
          console.error("Could not load shipping options:", e);
          setShipping(null);
        }
      }
    }

    void loadShipping();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Customer CJ quotation: country comes from the existing marketplace/store rules.
  useEffect(() => {
    if (!slug || method !== "DELIVERY" || cart.length === 0) {
      setCjQuote(null);
      setSelectedByGroup({});
      setCjError("");
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setCjLoading(true);
      setCjError("");
      try {
        const res = await fetch("/api/checkout/shipping-options", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            store_slug: slug,
            items: cart.map((i) => ({ product_id: i.product_id, variant_id: i.variant_id || "", quantity: i.quantity })),
            destination: { state: form.state, zip: form.postal_code, city: form.city },
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setCjQuote(data?.has_cj_items === true ? { has_cj_items: true } : null);
          setSelectedByGroup({});
          setCjError(data.error || "Delivery is unavailable for this destination.");
          return;
        }
        setCjQuote(data);
        setSelectedByGroup({});
      } catch {
        if (!cancelled) setCjError("Could not load delivery options. Please try again.");
      } finally {
        if (!cancelled) setCjLoading(false);
      }
    }, 600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [slug, method, cart, form.state, form.postal_code, form.city]);

  const changeQuantity = async (item: SharedCartItem, quantity: number) => {
    const key = `${item.merchant_id}:${item.product_id}:${item.variant_id || ""}`;
    if (busyItems.includes(key)) return;

    setBusyItems((current) => [...current, key]);
    setError("");

    try {
      const updated = quantity <= 0
        ? await removeSharedCartItem(item.merchant_id, item.product_id, item.variant_id || "")
        : await updateSharedCartItem(item.merchant_id, item.product_id, Math.min(99, quantity), item.variant_id || "");
      setCart(updated.filter((row) => row.merchant_slug === slug));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not update your cart.";
      setError(message);
      toast.error(message);
    } finally {
      setBusyItems((current) => current.filter((value) => value !== key));
    }
  };

  const subtotal = cart.reduce(
    (sum, item) => sum + Number(item.price || 0) * item.quantity,
    0
  );

  const zones = shipping?.zones || [];
  const matchedZone = useMemo(
    () => getShippingZoneForState(zones, form.state),
    [zones, form.state]
  );
  const hasZones = zones.length > 0;
  const zoneFee = matchedZone ? getShippingZoneFee(matchedZone, subtotal) : 0;

  // Selectable state list + postal rules for the store's country.
  const stateOptions = useMemo(() => getSubdivisions(store.country_code), [store.country_code]);
  const hasStateList = stateOptions.length > 0;
  const postalInfo = useMemo(() => getPostalInfo(store.country_code), [store.country_code]);
  const postalValid = isPostalValid(store.country_code, form.postal_code);
  const stateValid = !hasStateList || form.state.trim() !== "";
  const addressComplete =
    method === "PICKUP" ||
    (form.address_line1.trim() !== "" && stateValid && postalValid);

  const hasCjItems =
    cart.some((item) => String(item.supplier || "").toLowerCase() === "cj") ||
    cjQuote?.has_cj_items === true;

  const hasNonCjPhysicalItems = cart.some(
    (item) => String(item.supplier || "").toLowerCase() !== "cj" && !item.is_digital
  );

  const cjPackages = cjQuote?.packages || [];
  const allParcelsSelected = cjPackages.length > 0 && cjPackages.every((p) => !!selectedByGroup[p.group_key]);
  const cjFreight = hasCjItems
    ? cjPackages.reduce((s, p) => s + Number(selectedByGroup[p.group_key]?.total_store || 0), 0)
    : 0;
  const merchantFee = hasCjItems
    ? Number(cjQuote?.merchant_delivery_fee || 0)
    : method === "DELIVERY"
      ? hasZones ? zoneFee : Number(shipping?.delivery_fee || 0)
      : 0;
  const shippingCost = method === "DELIVERY" ? merchantFee + cjFreight : 0;
  const total = subtotal + shippingCost;

  const needsMerchantZone =
    method === "DELIVERY" &&
    hasZones &&
    (!hasCjItems ||
      (cjQuote?.has_cj_items
        ? cjQuote?.merchant_delivery_fee == null || Number(cjQuote?.merchant_delivery_fee) > 0
        : hasNonCjPhysicalItems));

  const deliveryDescription = hasCjItems
    ? "Supplier shipping options are calculated for your address below"
    : hasZones
      ? matchedZone
        ? `${matchedZone.zone_name} delivery fee: ${merchantFee === 0 ? "FREE" : money(merchantFee, store.currency_code)}`
        : "Enter your state to see the delivery zone and fee"
      : shipping?.delivery_fee == null
        ? "Merchant has not set a delivery fee yet - contact the store"
        : `Delivery fee: ${money(Number(shipping?.delivery_fee || 0), store.currency_code)}`;

  const options: DeliveryOption[] = [
    ...(shipping?.delivery
      ? [{
          id: "DELIVERY" as const,
          icon: "🚚",
          title: "Door Delivery",
          desc: deliveryDescription,
        }]
      : []),
    ...(shipping?.pickup
      ? [{
          id: "PICKUP" as const,
          icon: "🏪",
          title: "Pickup",
          desc: shipping.pickup_address || "Collect from the seller",
        }]
      : []),
    ...(shipping?.local
      ? [{
          id: "LOCAL" as const,
          icon: "🏘️",
          title: shipping.local_label || "Neighbourhood delivery",
          desc: "Free delivery within the seller's area",
        }]
      : []),
  ];

  const pay = async () => {
    setError("");

    if (cart.length === 0) {
      setError("There are no items from this store in your cart.");
      return;
    }

    if (!form.name.trim() || !form.email.trim() || !form.phone.trim()) {
      setError("Please enter your name, email address, and phone number.");
      return;
    }

    if (method !== "PICKUP" && !form.address_line1.trim()) {
      setError("Please enter your delivery address.");
      return;
    }

    if (method !== "PICKUP" && hasStateList && !form.state.trim()) {
      setError(`Please select your ${store.country_code === "US" ? "state" : "state / province"}.`);
      return;
    }

    if (method !== "PICKUP" && !postalValid) {
      setError(
        postalInfo.required
          ? `Enter a valid postal code for ${store.country_code} (e.g. ${postalInfo.example}).`
          : "Enter your postal code."
      );
      return;
    }

    if (needsMerchantZone && !matchedZone) {
      setError("Please enter a valid state so we can determine your delivery zone.");
      return;
    }

    if (hasCjItems && method !== "DELIVERY") {
      setError("CJ supplier products require standard delivery. Please choose Door Delivery.");
      return;
    }

    if (method === "DELIVERY" && hasCjItems && (cjQuote?.unshippable?.length || 0) > 0) {
      setError("Some items cannot be shipped to your address. Remove them from your cart to continue.");
      return;
    }
    if (method === "DELIVERY" && hasCjItems && !allParcelsSelected) {
      setError("Please select a delivery option for every parcel before paying.");
      return;
    }

    if (method === "DELIVERY" && cjError) {
      setError("Delivery is unavailable for this destination. Payment cannot proceed.");
      return;
    }

    if (options.length === 0) {
      setError("This store has no delivery or pickup method configured. Please contact the seller.");
      return;
    }

    if (!options.some((option) => option.id === method)) {
      setError("Please select an available delivery method for this store.");
      return;
    }

    setPaying(true);

    try {
      const response = await fetch("/api/checkout/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_slug: slug,
          items: cart.map((item) => ({
            product_id: item.product_id,
            variant_id: item.variant_id || "",
            quantity: item.quantity,
          })),
          customer: { ...form, country: store.country_code, zip: form.postal_code, postal_code: form.postal_code },
          shipping_mode: method,
          shipping_cost: shippingCost,
          shipping_zone_id: method === "DELIVERY" ? matchedZone?.id || null : null,
          shipping_zone_name: method === "DELIVERY" ? matchedZone?.zone_name || null : null,
          shipping_quote_id: hasCjItems ? cjQuote?.shipping_quote_id || null : null,
          supplier_shipping_selections: hasCjItems
            ? cjPackages.map((p) => ({
                group_key: p.group_key,
                logistic_name: selectedByGroup[p.group_key]?.logistic_name || "",
                origin: selectedByGroup[p.group_key]?.origin || p.origin,
              }))
            : null,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409 && Array.isArray(data.shipping_packages)) {
          setCjQuote({
            has_cj_items: true,
            packages: data.shipping_packages,
            shipping_quote_id: data.shipping_quote_id,
            shipping_quote_expires_at: data.shipping_quote_expires_at,
            merchant_delivery_fee: cjQuote?.merchant_delivery_fee ?? 0,
            merchant_delivery_label: cjQuote?.merchant_delivery_label,
          });
          setSelectedByGroup({});
          setError(data.error || "Delivery options changed. Please select again and confirm.");
          setPaying(false);
          return;
        }
        throw new Error(data.error || "Could not initialize checkout.");
      }
      if (!data.authorization_url) {
        throw new Error("The payment provider did not return a payment link.");
      }

      window.location.assign(data.authorization_url);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Checkout failed.";
      setError(message);
      setPaying(false);
    }
  };

  if (!slug) {
    return <div className="p-10 text-center text-gray-500">Store not found.</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Checkout</h1>
          <p className="mt-1 text-sm text-gray-500">
            Your order from this store will be processed separately from purchases at other stores.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">
            ⚠️ {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border bg-white p-10 text-center text-gray-500">
            Loading your cart…
          </div>
        ) : (
          <>
            <section className="space-y-3 rounded-2xl border bg-white p-5">
              <h2 className="font-bold text-gray-900">Your Details</h2>
              <input
                required autoComplete="name" value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Full name"
                className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
              />
              <input
                required type="email" autoComplete="email" value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="Email address"
                className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
              />
              <input
                required type="tel" autoComplete="tel" value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="Phone number"
                className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
              />

              {method !== "PICKUP" && (
                <>
                  <input
                    value={form.address_line1}
                    onChange={(e) => setForm({ ...form, address_line1: e.target.value })}
                    placeholder="Delivery address"
                    className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      placeholder="City"
                      className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    {hasStateList ? (
                      <select
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
                      >
                        <option value="">Select state / province</option>
                        {stateOptions.map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                        placeholder="State / Province"
                        className="w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    )}
                  </div>
                  <div>
                    <input
                      value={form.postal_code}
                      onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                      placeholder={postalInfo.placeholder}
                      autoComplete="postal-code"
                      className={`w-full rounded-xl bg-gray-100 px-4 py-3 outline-none focus:ring-2 ${
                        form.postal_code.trim() && !postalValid
                          ? "ring-2 ring-red-300 focus:ring-red-400"
                          : "focus:ring-purple-500"
                      }`}
                    />
                    {postalInfo.required && (
                      <p className={`mt-1 text-xs ${form.postal_code.trim() && !postalValid ? "text-red-600 font-bold" : "text-gray-400"}`}>
                        {form.postal_code.trim() && !postalValid
                          ? `Invalid postal code for ${store.country_code}. Example: ${postalInfo.example}`
                          : `Required for ${store.country_code}. Example: ${postalInfo.example}`}
                      </p>
                    )}
                  </div>
                  {method === "DELIVERY" && hasZones && form.state.trim() && (!hasCjItems || hasNonCjPhysicalItems) && (
                    <div className="rounded-xl border border-purple-200 bg-purple-50 p-3 text-sm">
                      {matchedZone ? (
                        <>
                          <p className="font-bold text-purple-900">Delivery zone: {matchedZone.zone_name}</p>
                          <p className="text-purple-700">
                            Delivery fee: {merchantFee === 0 ? "FREE" : money(merchantFee, store.currency_code)}
                          </p>
                        </>
                      ) : (
                        <p className="font-medium text-red-700">
                          No delivery zone covers this state. Please contact the merchant.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {method === "PICKUP" && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
                  <strong>Pickup address:</strong> {shipping?.pickup_address || "The seller will share the pickup location with you."}
                </div>
              )}
            </section>

            {options.length > 0 && (
              <section className="space-y-3 rounded-2xl border bg-white p-5">
                <h2 className="font-bold text-gray-900">Delivery Method</h2>
                {options.map((option) => (
                  <button
                    type="button" key={option.id} onClick={() => setMethod(option.id)}
                    className={`w-full rounded-xl border-2 p-4 text-left transition-colors ${
                      method === option.id ? "border-purple-500 bg-purple-50" : "border-gray-200"
                    }`}
                  >
                    <p className="text-sm font-bold text-gray-900">{option.icon} {option.title}</p>
                    <p className="mt-0.5 text-xs text-gray-500">{option.desc}</p>
                  </button>
                ))}
              </section>
            )}

            {hasCjItems && method !== "DELIVERY" && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-800">
                CJ supplier products require standard delivery. Please select Door Delivery to see shipping options and pay.
              </div>
            )}

            {method === "DELIVERY" && (cjLoading || cjError || hasCjItems) && (
              <section className="space-y-3 rounded-2xl border bg-white p-5">
                <h2 className="font-bold text-gray-900">Supplier Delivery (CJ)</h2>
                {cjLoading && <p className="text-sm text-gray-500">Getting live delivery options for your address…</p>}
                {cjError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700">
                    {cjError} Payment is disabled until a shipping option is available and selected.
                  </div>
                )}
                {hasCjItems && !cjLoading && (cjQuote?.unshippable?.length || 0) > 0 && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700">
                    These items cannot be shipped to your address: {(cjQuote?.unshippable || []).map((u) => u.product_name || u.vid).join(", ")}. Remove them from your cart to continue.
                  </div>
                )}
                {hasCjItems && !cjLoading && cjPackages.map((p, pi) => (
                  <div key={p.group_key} className="space-y-2 rounded-xl border border-gray-200 p-3">
                    <p className="text-xs font-bold text-gray-700">
                      Parcel {pi + 1} · ships from {p.origin} · {(p.items || []).map((i) => `${i.product_name || i.vid} ×${i.quantity}`).join(", ")}
                    </p>
                    {(p.options || []).map((opt) => {
                      const sel = selectedByGroup[p.group_key];
                      const active = sel && `${sel.logistic_name}|${sel.origin}` === `${opt.logistic_name}|${opt.origin}`;
                      return (
                        <button
                          type="button" key={`${p.group_key}|${opt.logistic_name}|${opt.origin}`}
                          onClick={() => setSelectedByGroup((cur) => ({ ...cur, [p.group_key]: opt }))}
                          className={`w-full rounded-xl border-2 p-3 text-left transition-colors ${active ? "border-purple-500 bg-purple-50" : "border-gray-200"}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-gray-900">🚚 {opt.logistic_name}</p>
                            <p className="text-sm font-extrabold text-purple-700">{money(opt.total_store, store.currency_code)}</p>
                          </div>
                          <p className="mt-0.5 text-xs text-gray-500">Estimated delivery: {opt.aging_label}</p>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {hasCjItems && !cjLoading && !allParcelsSelected && !cjError && (
                  <p className="text-xs font-bold text-amber-700">Select one delivery option for each parcel to continue. Nothing is pre-selected.</p>
                )}
                {hasCjItems && Number(cjQuote?.merchant_delivery_fee || 0) > 0 && (
                  <p className="text-xs text-gray-500">
                    Plus {cjQuote?.merchant_delivery_label || "store delivery"}: {money(Number(cjQuote?.merchant_delivery_fee || 0), store.currency_code)} for the non-supplier items.
                  </p>
                )}
              </section>
            )}

            <section className="space-y-4 rounded-2xl border bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-gray-900">Order Summary</h2>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-700">
                  {store.currency_code}
                </span>
              </div>
              {cart.length === 0 ? (
                <div className="py-6 text-center">
                  <p className="text-sm text-gray-500">No products from this store are in your cart.</p>
                  <a href="/marketplace/cart" className="mt-3 inline-block font-bold text-purple-700 hover:underline">
                    Return to marketplace cart
                  </a>
                </div>
              ) : (
                cart.map((item) => {
                  const key = `${item.merchant_id}:${item.product_id}:${item.variant_id || ""}`;
                  const imageUrl = getImageUrl(item.image);
                  const busy = busyItems.includes(key);
                  return (
                    <div key={key} className="flex items-center gap-3 border-b border-gray-100 pb-3">
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                        {imageUrl && <SafeImage src={imageUrl} alt={item.name} fill className="object-cover" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-gray-900">{item.name}</p>
                        <p className="text-xs text-gray-500">{money(Number(item.price || 0), store.currency_code)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button" disabled={busy}
                          onClick={() => void changeQuantity(item, item.quantity - 1)}
                          className="h-7 w-7 rounded-full bg-gray-100 font-bold disabled:opacity-50"
                          aria-label={`Decrease ${item.name} quantity`}
                        >−</button>
                        <span className="w-5 text-center text-sm font-bold">{item.quantity}</span>
                        <button
                          type="button" disabled={busy || item.quantity >= 99}
                          onClick={() => void changeQuantity(item, item.quantity + 1)}
                          className="h-7 w-7 rounded-full bg-gray-100 font-bold disabled:opacity-50"
                          aria-label={`Increase ${item.name} quantity`}
                        >+</button>
                      </div>
                      <span className="text-sm font-bold">{money(Number(item.price || 0) * item.quantity, store.currency_code)}</span>
                    </div>
                  );
                })
              )}

              <div className="space-y-2 border-t pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-500">Subtotal</span>
                  <span className="font-bold">{money(subtotal, store.currency_code)}</span>
                </div>
                {method === "DELIVERY" && hasCjItems ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-gray-500">
                        Supplier delivery{cjPackages.length > 1 ? ` (${cjPackages.length} parcels)` : ""}
                      </span>
                      <span className="font-bold">
                        {cjError ? "Unavailable" : allParcelsSelected ? money(cjFreight, store.currency_code) : "Select options"}
                      </span>
                    </div>
                    {Number(cjQuote?.merchant_delivery_fee || 0) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">{cjQuote?.merchant_delivery_label || "Store delivery"}</span>
                        <span className="font-bold">{money(Number(cjQuote?.merchant_delivery_fee || 0), store.currency_code)}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-gray-500">
                      {method === "DELIVERY" ? "Delivery" : method === "PICKUP" ? "Pickup" : "Neighbourhood delivery"}
                      {method === "DELIVERY" && matchedZone && hasZones ? ` (${matchedZone.zone_name})` : ""}
                    </span>
                    <span className="font-bold">{shippingCost === 0 ? "FREE" : money(shippingCost, store.currency_code)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t pt-2 text-base font-extrabold">
                  <span>Total</span>
                  <span className="text-purple-700">{money(total, store.currency_code)}</span>
                </div>
              </div>

              <button
                type="button" onClick={() => void pay()}
                disabled={
                  paying || loading || cart.length === 0 ||
                  (method !== "PICKUP" && !addressComplete) ||
                  (hasCjItems && method !== "DELIVERY") ||
                  (method === "DELIVERY" && (cjLoading || !!cjError || (hasCjItems && (!allParcelsSelected || (cjQuote?.unshippable?.length || 0) > 0))))
                }
                className="w-full rounded-xl bg-green-600 py-4 font-extrabold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {paying ? "Redirecting to payment…" : `Pay ${money(total, store.currency_code)} securely`}
              </button>
              <p className="text-center text-xs text-gray-400">🔒 Payment is handled by your configured payment provider.</p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}