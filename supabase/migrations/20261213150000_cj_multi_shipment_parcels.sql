-- CJ multi-shipment checkout (Phase 1): parcel-aware quotes + per-shipment
-- supplier records. Legacy singular orders.supplier_* columns stay for
-- single-parcel orders; multi-parcel truth lives in order_supplier_shipments.
begin;

alter table public.dropshipping_shipping_quotes
  add column if not exists packages jsonb not null default '[]'::jsonb,
  add column if not exists unshippable jsonb not null default '[]'::jsonb;

create table if not exists public.order_supplier_shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id),
  group_key text not null,
  origin_country_code text not null,
  logistic_name text,
  items jsonb not null default '[]'::jsonb,
  order_item_ids jsonb not null default '[]'::jsonb,
  quoted_cost_usd numeric,
  shipping_cost_usd numeric,
  shipping_cost_store numeric,
  actual_cost_usd numeric,
  fx_snapshot jsonb,
  supplier_order_id text,
  supplier_shipment_order_id text,
  supplier_payment_status text not null default 'unpaid',
  supplier_paid_at timestamptz,
  tracking_number text,
  tracking_carrier text,
  fulfillment_status text not null default 'pending',
  fulfillment_error text,
  submission_claimed_at timestamptz,
  create_response jsonb,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, group_key)
);

create index if not exists idx_shipments_order on public.order_supplier_shipments (order_id);
create index if not exists idx_shipments_supplier_order on public.order_supplier_shipments (supplier_order_id) where supplier_order_id is not null;
create index if not exists idx_shipments_sync_due on public.order_supplier_shipments (fulfillment_status, synced_at);

alter table public.order_supplier_shipments enable row level security;
-- Service-role access only for now; merchant/customer read policies land with
-- the Phase 2 dashboards so no half-defined policy ships here.

comment on table public.order_supplier_shipments is
  'One row per CJ parcel of a customer order. Per-parcel atomic submission claim, payment state, quoted vs actual freight, and tracking. Aggregate order status is derived from all rows.';

commit;
