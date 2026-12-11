-- CJ preview-to-production: professional descriptions, immutable cost snapshots,
-- verified freight quotes, exchange-rate snapshots. Idempotent; preserves existing data.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS description_html text,
  ADD COLUMN IF NOT EXISTS description_original text,
  ADD COLUMN IF NOT EXISTS description_format text NOT NULL DEFAULT 'text';

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS variant_id text,
  ADD COLUMN IF NOT EXISTS variant_name text,
  ADD COLUMN IF NOT EXISTS cj_vid text,
  ADD COLUMN IF NOT EXISTS supplier_unit_cost_usd numeric,
  ADD COLUMN IF NOT EXISTS supplier_currency text,
  ADD COLUMN IF NOT EXISTS supplier_cost_order_currency numeric,
  ADD COLUMN IF NOT EXISTS exchange_rate numeric,
  ADD COLUMN IF NOT EXISTS exchange_rate_provider text,
  ADD COLUMN IF NOT EXISTS exchange_rate_fetched_at timestamptz,
  ADD COLUMN IF NOT EXISTS supplier_cost_recorded_at timestamptz,
  ADD COLUMN IF NOT EXISTS cost_status text;
COMMENT ON COLUMN public.order_items.supplier_cost_order_currency IS
  'Immutable converted supplier cost for the LINE (unit USD cost x quantity x recorded FX rate). Never recomputed from current product costs.';

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS supplier_shipping_cost_usd numeric,
  ADD COLUMN IF NOT EXISTS supplier_shipping_method text,
  ADD COLUMN IF NOT EXISTS supplier_shipping_quote jsonb,
  ADD COLUMN IF NOT EXISTS supplier_fx_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS shipping_country_code text,
  ADD COLUMN IF NOT EXISTS supplier_fulfillment_error text,
  ADD COLUMN IF NOT EXISTS supplier_payment_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS supplier_payment_approved_by uuid,
  ADD COLUMN IF NOT EXISTS supplier_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS supplier_sandbox boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.exchange_rate_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  base text NOT NULL DEFAULT 'USD',
  target text NOT NULL,
  rate numeric NOT NULL CHECK (rate > 0),
  provider text NOT NULL,
  provider_timestamp timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  reference text
);
CREATE INDEX IF NOT EXISTS idx_fx_snapshots_lookup
  ON public.exchange_rate_snapshots (base, target, fetched_at DESC);

CREATE TABLE IF NOT EXISTS public.dropshipping_shipping_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL,
  order_id uuid,
  product_id uuid,
  destination jsonb NOT NULL,
  origins jsonb NOT NULL DEFAULT '[]'::jsonb,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  selected jsonb,
  fx jsonb,
  freight_usd numeric,
  quoted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shipping_quotes_merchant ON public.dropshipping_shipping_quotes (merchant_id, quoted_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipping_quotes_order ON public.dropshipping_shipping_quotes (order_id);

ALTER TABLE public.exchange_rate_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dropshipping_shipping_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exchange_rate_snapshots FROM anon, authenticated;
REVOKE ALL ON public.dropshipping_shipping_quotes FROM anon, authenticated;
