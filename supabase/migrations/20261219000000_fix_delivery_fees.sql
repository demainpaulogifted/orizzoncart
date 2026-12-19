-- Fix merchant delivery fee configuration (normal merchants) + keep fee columns consistent.
-- Root causes addressed:
--   * Dashboard saved zones into 'fee' while checkout reads 'flat_fee'.
--   * Direct dashboard writes need owner RLS policies on shipping_zones.
--   * Legacy 2500 wipe (20261210130000) left NULL fees; merchants must be able to re-save.
-- IDEMPOTENT: safe to run more than once. Does NOT invent or change any saved amounts.

CREATE TABLE IF NOT EXISTS public.shipping_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  zone_name text NOT NULL DEFAULT 'Delivery',
  states text[] NOT NULL DEFAULT '{}',
  fee numeric,
  flat_fee numeric,
  free_shipping_threshold numeric,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS zone_name text;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS states text[];
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS fee numeric;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS flat_fee numeric;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS free_shipping_threshold numeric;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
ALTER TABLE public.shipping_zones ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_mode text DEFAULT 'flat';
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_flat_fee numeric;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_offer_delivery boolean DEFAULT true;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_offer_pickup boolean DEFAULT false;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_offer_local boolean DEFAULT false;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_pickup_address text;
ALTER TABLE public.merchants ADD COLUMN IF NOT EXISTS shipping_local_label text;

CREATE INDEX IF NOT EXISTS idx_shipping_zones_merchant ON public.shipping_zones(merchant_id);

-- Backfill legacy single-state column into states[] when present.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shipping_zones' AND column_name = 'state'
  ) THEN
    UPDATE public.shipping_zones
    SET states = ARRAY[state]
    WHERE (states IS NULL OR cardinality(states) = 0)
      AND state IS NOT NULL AND btrim(state) <> '';
  END IF;
END $$;

-- Reconcile fee <-> flat_fee. NULL stays NULL so the checkout
-- 'not configured' guard keeps protecting merchants who never set a fee.
UPDATE public.shipping_zones SET flat_fee = fee WHERE flat_fee IS NULL AND fee IS NOT NULL;
UPDATE public.shipping_zones SET fee = flat_fee WHERE fee IS NULL AND flat_fee IS NOT NULL;

-- Keep both columns identical forever, no matter which one the app writes.
CREATE OR REPLACE FUNCTION public.sync_delivery_zone_fee()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.flat_fee := COALESCE(NEW.flat_fee, NEW.fee);
    NEW.fee := COALESCE(NEW.fee, NEW.flat_fee);
  ELSIF NEW.fee IS DISTINCT FROM OLD.fee THEN
    NEW.flat_fee := NEW.fee;
  ELSIF NEW.flat_fee IS DISTINCT FROM OLD.flat_fee THEN
    NEW.fee := NEW.flat_fee;
  ELSE
    NEW.flat_fee := COALESCE(NEW.flat_fee, NEW.fee);
    NEW.fee := COALESCE(NEW.fee, NEW.flat_fee);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_delivery_zone_fee ON public.shipping_zones;
CREATE TRIGGER trg_sync_delivery_zone_fee
BEFORE INSERT OR UPDATE ON public.shipping_zones
FOR EACH ROW EXECUTE FUNCTION public.sync_delivery_zone_fee();

-- Owner access so the merchant dashboard can save zones with its own session.
ALTER TABLE public.shipping_zones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Merchants read own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants read own delivery zones" ON public.shipping_zones
  FOR SELECT TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Merchants insert own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants insert own delivery zones" ON public.shipping_zones
  FOR INSERT TO authenticated
  WITH CHECK (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Merchants update own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants update own delivery zones" ON public.shipping_zones
  FOR UPDATE TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()))
  WITH CHECK (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Merchants delete own delivery zones" ON public.shipping_zones;
CREATE POLICY "Merchants delete own delivery zones" ON public.shipping_zones
  FOR DELETE TO authenticated
  USING (merchant_id IN (SELECT id FROM public.merchants WHERE user_id = auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.shipping_zones TO authenticated;