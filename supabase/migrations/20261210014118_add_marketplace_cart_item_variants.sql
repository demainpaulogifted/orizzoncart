-- Preserve existing cart rows while allowing separate product variants.
ALTER TABLE public.marketplace_cart_items
  ADD COLUMN IF NOT EXISTS variant_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS variant_name text NOT NULL DEFAULT '';

ALTER TABLE public.marketplace_cart_items
  DROP CONSTRAINT IF EXISTS marketplace_cart_items_unique;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'marketplace_cart_items_variant_unique'
      AND conrelid = 'public.marketplace_cart_items'::regclass
  ) THEN
    ALTER TABLE public.marketplace_cart_items
      ADD CONSTRAINT marketplace_cart_items_variant_unique
      UNIQUE (cart_id, merchant_id, product_id, variant_id);
  END IF;
END $$;
