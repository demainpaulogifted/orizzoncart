-- Multi-provider settlement layer. Provider check already handled by
-- 20261210020000_add_flutterwave_merchant_credentials.sql (preserved).
begin;
alter table public.merchant_payment_credentials
  add column if not exists webhook_secret_ciphertext text,
  add column if not exists webhook_secret_iv text,
  add column if not exists webhook_secret_auth_tag text;
alter table public.orders
  add column if not exists payment_provider text,
  add column if not exists payment_environment text,
  add column if not exists provider_transaction_id text;
alter table public.orders drop constraint if exists orders_payment_provider_check;
alter table public.orders add constraint orders_payment_provider_check
  check (payment_provider is null or payment_provider in ('paystack','flutterwave','paypal'));
update public.orders set payment_provider = 'paystack' where payment_provider is null;
create index if not exists idx_orders_payment_provider on public.orders (payment_provider);
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('paystack','flutterwave','paypal')),
  event_key text not null,
  order_id uuid references public.orders(id) on delete set null,
  reference text,
  created_at timestamptz not null default now(),
  constraint payment_events_unique unique (provider, event_key)
);
create index if not exists idx_payment_events_order on public.payment_events (order_id);
alter table public.payment_events enable row level security;
commit;
