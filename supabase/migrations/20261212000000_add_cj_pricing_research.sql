-- Merchant-specific pricing rules per market
CREATE TABLE IF NOT EXISTS public.merchant_pricing_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  country_code text NOT NULL,
  currency_code text NOT NULL,
  target_gross_margin numeric NOT NULL DEFAULT 0.45,
  min_gross_margin numeric NOT NULL DEFAULT 0.20,
  fixed_markup numeric DEFAULT 0,
  min_profit_amount numeric DEFAULT 2.00,
  price_ending_rule text DEFAULT '.99',
  market_positioning text DEFAULT 'competitive', -- 'budget', 'competitive', 'premium'
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(merchant_id, country_code, currency_code)
);

-- Cache to reduce external API costs
CREATE TABLE IF NOT EXISTS public.retail_research_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_title text NOT NULL,
  keywords text,
  destination_country text NOT NULL,
  currency_code text NOT NULL,
  min_price numeric,
  max_price numeric,
  avg_price numeric,
  sources jsonb DEFAULT '[]'::jsonb,
  confidence text,
  researched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(product_title, destination_country, currency_code)
);

-- Auditable pricing trail for every imported variant
CREATE TABLE IF NOT EXISTS public.product_pricing_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  cj_product_id text NOT NULL,
  cj_variant_id text,
  cj_cost_usd numeric,
  landed_cost numeric,
  destination_country text,
  currency_code text,
  research_price_range jsonb,
  research_sources jsonb,
  research_timestamp timestamptz,
  target_margin numeric,
  min_profitable_price numeric,
  recommended_selling_price numeric,
  merchant_approved_selling_price numeric,
  pricing_calculation_version text DEFAULT 'v1',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Row Level Security
ALTER TABLE public.merchant_pricing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_research_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_pricing_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Merchants manage own pricing settings" ON public.merchant_pricing_settings FOR ALL USING (merchant_id = auth.uid());
CREATE POLICY "Anyone can read research cache" ON public.retail_research_cache FOR SELECT USING (true);
CREATE POLICY "Merchants read own pricing audit" ON public.product_pricing_audit FOR SELECT USING (product_id IN (SELECT id FROM public.products WHERE merchant_id = auth.uid()));