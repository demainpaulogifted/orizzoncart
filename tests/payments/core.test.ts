import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { validateProviderSupport, resolveMerchantProvider } from '../../src/lib/payments/provider-capabilities';
import { minorUnits, amountsMatchMajor, safeEqualString, validPaystackSignature, assertOrderProvider } from '../../src/lib/payments/security';
import { isFlutterwavePaymentValid, flutterwaveEnvironment } from '../../src/lib/payments/flutterwave-engine';
import { isPayPalCaptureValid } from '../../src/lib/payments/paypal-engine';

test('provider/country/currency combinations', () => {
  assert.equal(validateProviderSupport('paystack', 'NG', 'NGN').ok, true);
  assert.equal(validateProviderSupport('paystack', 'US', 'USD').ok, false);
  assert.equal(validateProviderSupport('flutterwave', 'GB', 'GBP').ok, true);
  assert.equal(validateProviderSupport('flutterwave', 'CA', 'CAD').ok, false);
  assert.equal(validateProviderSupport('paypal', 'CA', 'CAD').ok, true);
  assert.equal(validateProviderSupport('paypal', 'NG', 'NGN').ok, false);
  assert.equal(validateProviderSupport('paypal', 'MX', 'NGN').ok, false);
  assert.equal(validateProviderSupport('paystack', '', '').ok, false);
});

test('no Nigeria default when country/currency missing', () => {
  const r = resolveMerchantProvider({ country_code: '', currency_code: '', hasPaystackCredentials: true,
    hasFlutterwaveCredentials: false, hasPaypalCredentials: false, hasBank: true, platformPaystackAvailable: true });
  assert.ok('error' in r);
});

test('preferred provider honored', () => {
  const r = resolveMerchantProvider({ preferred_gateway: 'paypal', payout_method: 'own_keys', country_code: 'US', currency_code: 'USD',
    hasPaystackCredentials: false, hasFlutterwaveCredentials: false, hasPaypalCredentials: true, hasBank: false, platformPaystackAvailable: false });
  assert.deepEqual(r, { provider: 'paypal', arrangement: 'own_keys' });
});

test('NG OrizzonPay arrangement preserved', () => {
  const r = resolveMerchantProvider({ payout_method: 'orizzonpay', country_code: 'NG', currency_code: 'NGN',
    hasPaystackCredentials: false, hasFlutterwaveCredentials: false, hasPaypalCredentials: false, hasBank: true, platformPaystackAvailable: true });
  assert.deepEqual(r, { provider: 'paystack', arrangement: 'orizzonpay' });
});

test('minor units and major-unit matching', () => {
  assert.equal(minorUnits(5000, 'NGN'), 500000);
  assert.equal(minorUnits(12.34, 'USD'), 1234);
  assert.equal(minorUnits(1000, 'JPY'), 1000);
  assert.equal(amountsMatchMajor('12.34', 12.34), true);
  assert.equal(amountsMatchMajor(12.35, 12.34), false);
  assert.equal(amountsMatchMajor('abc', 12.34), false);
});

test('cross-provider settlement rejected', () => {
  assert.throws(() => assertOrderProvider({ payment_provider: 'flutterwave' }, 'paystack'));
  assert.throws(() => assertOrderProvider({ payment_provider: 'paystack' }, 'flutterwave'));
  assert.throws(() => assertOrderProvider({ payment_provider: null }, 'flutterwave'));
  assert.doesNotThrow(() => assertOrderProvider({ payment_provider: 'paystack' }, 'paystack'));
  assert.doesNotThrow(() => assertOrderProvider({ payment_provider: null }, 'paystack'));
});

test('paystack signature validation', () => {
  const body = '{"event":"charge.success"}';
  const secret = 'sk_test_abc';
  const sig = createHmac('sha512', secret).update(body).digest('hex');
  assert.equal(validPaystackSignature(body, sig, secret), true);
  assert.equal(validPaystackSignature(body + 'x', sig, secret), false);
  assert.equal(validPaystackSignature(body, 'deadbeef', secret), false);
  assert.equal(validPaystackSignature(body, null, secret), false);
  assert.equal(safeEqualString('hash-a', 'hash-a'), true);
  assert.equal(safeEqualString('hash-a', 'hash-b'), false);
});

test('flutterwave verification rules', () => {
  const expected = { reference: 'ORD-abc-1', amount: 100.5, currency: 'USD', transactionId: '999' };
  const good = { status: 'successful', tx_ref: 'ORD-abc-1', id: 999, currency: 'USD', amount: 100.5 };
  assert.equal(isFlutterwavePaymentValid(expected, good), true);
  assert.equal(isFlutterwavePaymentValid(expected, { ...good, status: 'failed' }), false);
  assert.equal(isFlutterwavePaymentValid(expected, { ...good, tx_ref: 'OTHER' }), false);
  assert.equal(isFlutterwavePaymentValid(expected, { ...good, currency: 'NGN' }), false);
  assert.equal(isFlutterwavePaymentValid(expected, { ...good, amount: 1 }), false);
  assert.equal(isFlutterwavePaymentValid(expected, { ...good, id: 111 }), false);
  assert.equal(flutterwaveEnvironment('FLWSECK-abc123-X'), 'live');
  assert.equal(flutterwaveEnvironment('FLWSECK_TEST-abc123-X'), 'sandbox');
  assert.equal(flutterwaveEnvironment('sk_live_wrong'), null);
});

test('paypal capture validation', () => {
  const expected = { reference: 'ORD-abc-1', orderId: 'uuid-1', amount: 25, currency: 'USD' };
  const good = { status: 'COMPLETED', purchase_units: [{ custom_id: 'uuid-1',
    payments: { captures: [{ status: 'COMPLETED', amount: { value: '25.00', currency_code: 'USD' } }] } }] };
  assert.equal(isPayPalCaptureValid(expected, good), true);
  assert.equal(isPayPalCaptureValid(expected, { ...good, status: 'APPROVED' }), false);
  const wrongAmount = JSON.parse(JSON.stringify(good));
  wrongAmount.purchase_units[0].payments.captures[0].amount.value = '1.00';
  assert.equal(isPayPalCaptureValid(expected, wrongAmount), false);
  const wrongOwner = JSON.parse(JSON.stringify(good));
  wrongOwner.purchase_units[0].custom_id = 'uuid-2';
  assert.equal(isPayPalCaptureValid(expected, wrongOwner), false);
});
