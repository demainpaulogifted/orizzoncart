import { amountsMatchMajor } from './security';

const FW_BASE = 'https://api.flutterwave.com/v3';

export function flutterwaveEnvironment(secretKey: string): 'live' | 'sandbox' | null {
  if (/^FLWSECK-[A-Za-z0-9]+-X$/.test(secretKey)) return 'live';
  if (/^FLWSECK_TEST-[A-Za-z0-9]+-X$/i.test(secretKey)) return 'sandbox';
  return null;
}

export async function verifyFlutterwaveSecret(secretKey: string): Promise<boolean> {
  const res = await fetch(`${FW_BASE}/balances`, {
    headers: { Authorization: `Bearer ${secretKey}` }, cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  return res.ok && data?.status === 'success';
}

export async function initializeFlutterwavePayment(secretKey: string, payload: {
  tx_ref: string; amount: number; currency: string; redirect_url: string;
  customer: { email: string; name?: string };
  meta: Record<string, unknown>;
}): Promise<{ link: string }> {
  const res = await fetch(`${FW_BASE}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      customizations: { title: 'OrizzonCart Order', description: `Order ${payload.tx_ref}` },
    }),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  const link = data?.data?.link;
  if (!res.ok || data?.status !== 'success' || typeof link !== 'string' || !link.startsWith('https://')) {
    throw new Error(data?.message || 'Flutterwave could not initialize this payment.');
  }
  return { link };
}

export function isFlutterwavePaymentValid(
  expected: { reference: string; amount: number; currency: string; transactionId?: string },
  tx: any
): boolean {
  return (
    tx?.status === 'successful' &&
    String(tx?.tx_ref || '') === expected.reference &&
    (!expected.transactionId || String(tx?.id || '') === String(expected.transactionId)) &&
    String(tx?.currency || '').toUpperCase() === expected.currency.toUpperCase() &&
    amountsMatchMajor(tx?.amount, expected.amount)
  );
}

export async function verifyFlutterwaveTransaction(secretKey: string, transactionId: string): Promise<any> {
  if (!/^\d+$/.test(String(transactionId))) throw new Error('Invalid Flutterwave transaction id.');
  const res = await fetch(`${FW_BASE}/transactions/${encodeURIComponent(transactionId)}/verify`, {
    headers: { Authorization: `Bearer ${secretKey}` }, cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.status !== 'success') return null;
  return data.data;
}
