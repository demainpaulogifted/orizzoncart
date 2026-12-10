export type PaymentProvider = 'paystack' | 'flutterwave' | 'paypal';

const CAPABILITIES: Record<PaymentProvider, Record<string, string[]>> = {
  paystack: { NG: ['NGN', 'USD'], GH: ['GHS', 'USD'], ZA: ['ZAR'], KE: ['KES', 'USD'] },
  flutterwave: {
    NG: ['NGN', 'USD', 'GBP', 'EUR'], GH: ['GHS', 'USD'], KE: ['KES', 'USD'],
    ZA: ['ZAR', 'USD'], EG: ['EGP', 'USD'], US: ['USD'], GB: ['GBP', 'USD', 'EUR'],
  },
  paypal: { US: ['USD'], GB: ['GBP', 'USD', 'EUR'], CA: ['CAD', 'USD'], MX: ['MXN', 'USD'] },
};

export function supportedCountries(provider: PaymentProvider): string[] {
  return Object.keys(CAPABILITIES[provider]);
}

export function supportedCurrencies(provider: PaymentProvider, country: string): string[] {
  return CAPABILITIES[provider]?.[country.toUpperCase()] ?? [];
}

export function validateProviderSupport(
  provider: PaymentProvider,
  countryCode: string | null | undefined,
  currencyCode: string | null | undefined
): { ok: boolean; reason?: string } {
  const country = String(countryCode || '').toUpperCase();
  const currency = String(currencyCode || '').toUpperCase();
  if (!country || !currency) return { ok: false, reason: 'Store country and currency must be configured.' };
  const currencies = CAPABILITIES[provider]?.[country];
  if (!currencies) return { ok: false, reason: `${provider} does not support merchant accounts in ${country}.` };
  if (!currencies.includes(currency)) return { ok: false, reason: `${provider} does not support ${currency} for a ${country} merchant account.` };
  return { ok: true };
}

export function resolveMerchantProvider(input: {
  preferred_gateway?: string | null;
  payout_method?: string | null;
  country_code: string;
  currency_code: string;
  hasPaystackCredentials: boolean;
  hasFlutterwaveCredentials: boolean;
  hasPaypalCredentials: boolean;
  hasBank: boolean;
  platformPaystackAvailable: boolean;
}): { provider: PaymentProvider; arrangement: 'own_keys' | 'orizzonpay' } | { error: string } {
  const { preferred_gateway, payout_method, country_code, currency_code } = input;
  const has: Record<PaymentProvider, boolean> = {
    paystack: input.hasPaystackCredentials,
    flutterwave: input.hasFlutterwaveCredentials,
    paypal: input.hasPaypalCredentials,
  };
  if (payout_method === 'orizzonpay') {
    if (country_code === 'NG' && currency_code === 'NGN' && input.hasBank && input.platformPaystackAvailable) {
      return { provider: 'paystack', arrangement: 'orizzonpay' };
    }
    return { error: 'OrizzonPay is only available for Nigerian NGN stores with a bank account.' };
  }
  const preferred = String(preferred_gateway || '').toLowerCase() as PaymentProvider;
  const candidates: PaymentProvider[] = preferred && has[preferred] !== undefined
    ? [preferred, 'paystack', 'flutterwave', 'paypal']
    : ['paystack', 'flutterwave', 'paypal'];
  for (const provider of candidates) {
    if (!has[provider]) continue;
    if (validateProviderSupport(provider, country_code, currency_code).ok) {
      return { provider, arrangement: 'own_keys' };
    }
  }
  if (country_code === 'NG' && currency_code === 'NGN' && input.hasBank && input.platformPaystackAvailable) {
    return { provider: 'paystack', arrangement: 'orizzonpay' };
  }
  return { error: 'No supported payment provider is configured for this store country and currency.' };
}
