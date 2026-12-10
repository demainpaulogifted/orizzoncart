const PAYPAL_URLS = {
  sandbox: 'https://api-m.sandbox.paypal.com',
  live: 'https://api-m.paypal.com',
} as const;

export type PayPalEnv = keyof typeof PAYPAL_URLS;

export async function getPayPalToken(clientId: string, secret: string, env: PayPalEnv): Promise<string> {
  const res = await fetch(`${PAYPAL_URLS[env]}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error('PayPal rejected the merchant credentials.');
  return data.access_token;
}

export async function createPayPalOrder(token: string, env: PayPalEnv, payload: {
  reference: string; orderId: string; amount: number; currency: string; returnUrl: string; cancelUrl: string;
}): Promise<{ id: string; approvalUrl: string }> {
  const res = await fetch(`${PAYPAL_URLS[env]}/v2/checkout/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{
        reference_id: payload.reference,
        custom_id: payload.orderId,
        invoice_id: payload.reference,
        amount: { currency_code: payload.currency, value: payload.amount.toFixed(2) },
      }],
      application_context: {
        return_url: payload.returnUrl, cancel_url: payload.cancelUrl, user_action: 'PAY_NOW',
      },
    }),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  const approvalUrl = data?.links?.find((l: any) => l.rel === 'approve')?.href;
  if (!res.ok || !data.id || !approvalUrl) throw new Error('PayPal could not create this payment.');
  return { id: data.id, approvalUrl };
}

export async function capturePayPalOrder(token: string, env: PayPalEnv, paypalOrderId: string): Promise<any> {
  const res = await fetch(`${PAYPAL_URLS[env]}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  return res.json().catch(() => ({}));
}

export function isPayPalCaptureValid(
  expected: { reference: string; orderId: string; amount: number; currency: string },
  captured: any
): boolean {
  if (captured?.status !== 'COMPLETED') return false;
  const unit = captured?.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  if (!capture || capture.status !== 'COMPLETED') return false;
  const customOk = String(unit?.custom_id || '') === expected.orderId ||
    String(unit?.invoice_id || '') === expected.reference;
  return customOk &&
    String(capture.amount?.currency_code || '').toUpperCase() === expected.currency.toUpperCase() &&
    Math.abs(Number(capture.amount?.value) - expected.amount) < 0.00001;
}
