/**
 * Merchant-controlled CJ connection settings (stored in dropshipping_connections.meta.settings).
 * Backward compatible: unset auto-pay => OFF; unset allowed methods => ALL CJ-quoted methods.
 * Never exposes credentials.
 */
export interface CjConnectionSettings {
  autoPayEnabled: boolean;
  /** null = unset = every method CJ quotes is permitted. [] = merchant disabled all. */
  allowedShippingMethods: string[] | null;
}

export function readCjSettings(connection: any): CjConnectionSettings {
  const s = connection?.meta?.settings || {};
  const allowed = s.allowed_shipping_methods;
  return {
    autoPayEnabled: s.auto_pay_enabled === true,
    allowedShippingMethods: Array.isArray(allowed)
      ? [...new Set(allowed.map((v: unknown) => String(v).trim()).filter(Boolean))]
      : null,
  };
}

/** Only safe, non-secret fields for API responses. */
export function safeConnectionSettings(connection: any): CjConnectionSettings {
  return readCjSettings(connection);
}

export function filterPermittedOptions<T extends { logisticName: string }>(
  options: T[], allowed: string[] | null | undefined
): T[] {
  if (allowed === null || allowed === undefined) return options;
  const set = new Set(allowed.map((m) => m.trim().toLowerCase()).filter(Boolean));
  return options.filter((o) => set.has(String(o.logisticName).trim().toLowerCase()));
}

export function parseSettingsPatch(body: any):
  | { error: string }
  | { autoPayEnabled?: boolean; allowedShippingMethods?: string[] | null } {
  const out: { autoPayEnabled?: boolean; allowedShippingMethods?: string[] | null } = {};
  if (body && 'autoPayEnabled' in body) {
    if (typeof body.autoPayEnabled !== 'boolean') return { error: 'autoPayEnabled must be a boolean.' };
    out.autoPayEnabled = body.autoPayEnabled;
  }
  if (body && 'allowedShippingMethods' in body) {
    const v = body.allowedShippingMethods;
    if (v !== null && !Array.isArray(v)) {
      return { error: 'allowedShippingMethods must be an array of CJ logisticName strings, or null to allow all.' };
    }
    out.allowedShippingMethods = v === null
      ? null
      : [...new Set(v.map((x: unknown) => String(x).trim()).filter(Boolean))];
  }
  if (!Object.keys(out).length) return { error: 'No settings provided.' };
  return out;
}