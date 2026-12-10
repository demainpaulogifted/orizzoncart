export const SUPPORTED_CURRENCIES = [
  'NGN', 'USD', 'GBP', 'CAD', 'MXN',
  'GHS', 'KES', 'ZAR', 'EGP', 'MAD',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export function isSupportedCurrency(code: string | null | undefined): code is SupportedCurrency {
  return typeof code === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(code.toUpperCase());
}

export function formatCurrency(
  amount: number | string | null | undefined,
  currencyCode: string | null | undefined
): string {
  const value = Number(amount || 0);
  const safeValue = Number.isFinite(value) ? value : 0;

  if (!currencyCode || !isSupportedCurrency(currencyCode)) {
    return 'Currency not set';
  }

  const currency = currencyCode.toUpperCase();

  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(safeValue);
  } catch {
    return `${currency} ${safeValue.toLocaleString('en')}`;
  }
}
