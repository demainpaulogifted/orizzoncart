import { createHmac, timingSafeEqual } from 'crypto';

const ZERO_DECIMAL = ['JPY', 'KRW', 'XAF', 'XOF', 'CLP', 'VND'];

export function minorUnits(amount: number, currency: string): number {
  return Math.round(amount * (ZERO_DECIMAL.includes(currency.toUpperCase()) ? 1 : 100));
}

export function amountsMatchMajor(received: unknown, expected: unknown): boolean {
  const a = Number(received); const b = Number(expected);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.00001;
}

export function safeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

export function validPaystackSignature(body: string, signature: string | null, secret: string | null): boolean {
  if (!signature || !secret || !/^[a-fA-F0-9]{128}$/.test(signature)) return false;
  const expected = createHmac('sha512', secret).update(body).digest('hex');
  return safeEqualString(expected, signature.toLowerCase());
}

/** Provider isolation. Null = legacy pre-migration order (Paystack era only). */
export function assertOrderProvider(order: { payment_provider?: string | null }, expected: string): void {
  const actual = String(order.payment_provider || 'paystack').toLowerCase();
  if (actual !== expected) {
    throw new Error(`Provider mismatch: order belongs to '${actual}', not '${expected}'.`);
  }
}
