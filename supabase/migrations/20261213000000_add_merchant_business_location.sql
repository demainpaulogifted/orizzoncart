-- Adds every column the verification page and admin APIs already use.
alter table public.merchants
  add column if not exists business_state       text,
  add column if not exists business_lga         text,
  add column if not exists business_address     text,
  add column if not exists business_postal_code text,
  add column if not exists business_locations   jsonb   not null default '[]'::jsonb,
  add column if not exists is_verified          boolean not null default false,
  add column if not exists cac_number           text;

-- Make PostgREST see the new columns immediately (fixes the red toast).
notify pgrst, 'reload schema';