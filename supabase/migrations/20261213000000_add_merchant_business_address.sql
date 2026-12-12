alter table public.merchants
  add column if not exists business_address     text,
  add column if not exists business_state       text,
  add column if not exists business_lga         text,   -- or business_city for US
  add column if not exists business_postal_code text,
  add column if not exists verification_status  text not null default 'unverified',
  add column if not exists verified_at          timestamptz;