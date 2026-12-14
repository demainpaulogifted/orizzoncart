-- Protect existing merchant-set prices; new CJ imports are auto-priced.
alter table public.products add column if not exists manual_price boolean not null default true;
alter table public.products add column if not exists pricing_source text not null default 'merchant';
comment on column public.products.manual_price is 'True when a merchant manually set the price; auto-recalculation must never overwrite it.';
comment on column public.products.pricing_source is 'auto (1.58 formula) or merchant (manual).';
