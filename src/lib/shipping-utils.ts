export type ShippingZone = {
  id: string;
  zone_name: string;
  states: string[] | null;
  flat_fee: number | string;
  free_shipping_threshold?: number | string | null;
  is_default?: boolean;
};

export function normalizeShippingState(value: unknown): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+state$/, "")
    .replace(/\s+/g, " ");

  if (
    normalized === "abuja" ||
    normalized === "federal capital territory"
  ) {
    return "fct";
  }

  return normalized;
}

export function getShippingZoneForState(
  zones: ShippingZone[],
  customerState: string
): ShippingZone | null {
  const state = normalizeShippingState(customerState);

  if (!state) return null;

  const matchingZone = zones.find((zone) =>
    (Array.isArray(zone.states) ? zone.states : []).some(
      (coveredState) =>
        normalizeShippingState(coveredState) === state
    )
  );

  if (matchingZone) return matchingZone;

  // Default zone is the fallback.
  return (
    zones.find((zone) => zone.is_default) ||
    zones.find(
      (zone) =>
        !Array.isArray(zone.states) ||
        zone.states.length === 0
    ) ||
    null
  );
}

export function getShippingZoneFee(
  zone: ShippingZone,
  subtotal: number
): number {
  const threshold = Math.max(
    0,
    Number(zone.free_shipping_threshold ?? 0)
  );

  if (threshold > 0 && subtotal >= threshold) {
    return 0;
  }

  const fee = Number(zone.flat_fee ?? 0);

  return Number.isFinite(fee) ? Math.max(0, fee) : 0;
}