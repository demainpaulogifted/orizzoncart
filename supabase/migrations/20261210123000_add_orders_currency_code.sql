-- Handover §5: orders must record the currency they were priced in.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS currency_code TEXT;
COMMENT ON COLUMN public.orders.currency_code IS
  'Selling currency set from merchant.currency_code at order creation. NULL means unrecorded; never assume NGN.';
UPDATE orders o SET currency_code = m.currency_code
FROM merchants m WHERE o.merchant_id = m.id
  AND o.currency_code IS NULL AND m.currency_code IS NOT NULL;
