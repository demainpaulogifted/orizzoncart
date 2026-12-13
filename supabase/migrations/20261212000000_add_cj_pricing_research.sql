-- CJ pricing research schema. IDEMPOTENT: safe whether or not objects already exist.
-- Ownership model: merchant_id = public.merchants.id (merchants.user_id = auth.uid()).
-- Existing tables/records are preserved; the 20261213120000 reconciliation migration
-- repairs installs that ran the earlier version of this file.

CREATE TABLE IF NOT EXISTS public.merchant_pricing_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  country_code text NOT NULL,
  currency_code text NOT NULL,
  target_gross_margin numeric NOT NULL DEFAULT 0.45,
  min_gross_margin numeric NOT NULL DEFAULT 0.20,
  fixed_markup numeric DEFAULT 0,
  min_profit_amount numeric DEFAULT 2.00,
  price_ending_rule text DEFAULT '.99',
  market_positioning text DEFAULT 'competitive',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(merchant_id, country_code, currency_code)
);

CREATE TABLE IF NOT EXISTS public.retail_research_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_title text NOT NULL,
  keywords text,
  cj_product_id text,
  destination_country text NOT NULL,
  currency_code text NOT NULL,
  min_price numeric,
  max_price numeric,
  avg_price numeric,
  sources jsonb DEFAULT '[]'::jsonb,
  confidence text,
  status text,
  comparable_count integer,
  researched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(product_title, destination_country, currency_code)
);

CREATE TABLE IF NOT EXISTS public.product_pricing_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  merchant_id uuid REFERENCES public.merchants(id) ON DELETE SET NULL,
  cj_product_id text NOT NULL,
  cj_variant_id text,
  cj_variant_sku text,
  cj_cost_usd numeric,
  shipping_cost_usd numeric,
  shipping_status text,
  landed_cost numeric,
  landed_cost_usd numeric,
  fx_rate numeric,
  fx_provider text,
  destination_country text,
  currency_code text,
  research_price_range jsonb,
  research_sources jsonb,
  research_timestamp timestamptz,
  research_status text,
  target_margin numeric,
  min_gross_margin numeric,
  min_profit_amount numeric,
  min_profitable_price numeric,
  recommended_selling_price numeric,
  merchant_approved_selling_price numeric,
  pricing_calculation_version text DEFAULT 'v1',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.merchant_pricing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_research_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_pricing_audit ENABLE ROW LEVEL SECURITY;

-- Merchants: only their own settings (merchants.id owned by auth.uid()).
DROP POLICY IF EXISTS "Merchants manage own pricing settings" ON public.merchant_pricing_settings;
CREATE POLICY "Merchants manage own pricing settings" ON public.merchant_pricing_settings
  FOR ALL TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()))
  WITH CHECK (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

-- Cache: shared market data, no merchant-private columns. Authenticated read only;
-- writes happen server-side via the service role.
DROP POLICY IF EXISTS "Anyone can read research cache" ON public.retail_research_cache;
DROP POLICY IF EXISTS "Authenticated read research cache" ON public.retail_research_cache;
CREATE POLICY "Authenticated read research cache" ON public.retail_research_cache
  FOR SELECT TO authenticated USING (true);

-- Audit: merchants read only rows for their own stores. Writes: service role only.
DROP POLICY IF EXISTS "Merchants read own pricing audit" ON public.product_pricing_audit;
CREATE POLICY "Merchants read own pricing audit" ON public.product_pricing_audit
  FOR SELECT TO authenticated
  USING (
    merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid())
    OR product_id IN (
      SELECT p.id FROM public.products p
      JOIN public.merchants m ON p.merchant_id = m.id
      WHERE m.user_id = auth.uid()
    )
  );

REVOKE ALL ON public.merchant_pricing_settings FROM anon;
REVOKE ALL ON public.retail_research_cache FROM anon;
REVOKE ALL ON public.product_pricing_audit FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.retail_research_cache FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.product_pricing_audit FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.merchant_pricing_settings TO authenticated;
GRANT SELECT ON public.retail_research_cache TO authenticated;
GRANT SELECT ON public.product_pricing_audit TO authenticated;
