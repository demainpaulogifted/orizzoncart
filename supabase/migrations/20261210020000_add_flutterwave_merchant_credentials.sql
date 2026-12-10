BEGIN;

ALTER TABLE public.merchant_payment_credentials
  DROP CONSTRAINT IF EXISTS merchant_payment_credentials_provider_check;

ALTER TABLE public.merchant_payment_credentials
  ADD CONSTRAINT merchant_payment_credentials_provider_check
  CHECK (provider IN ('paypal', 'paystack', 'flutterwave'));

ALTER TABLE public.merchant_payment_credentials
  ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS
  idx_merchant_payment_credentials_provider
ON public.merchant_payment_credentials (provider);

COMMIT;
