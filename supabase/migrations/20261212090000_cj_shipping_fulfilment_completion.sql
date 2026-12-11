-- CJ shipping/fulfilment completion: atomic supplier-submission claim,
-- payment-authorization audit, order-sync tracking, reliable quote items.
begin;

alter table public.orders
  add column if not exists supplier_shipment_order_id text,
  add column if not exists supplier_submission_claimed_at timestamptz,
  add column if not exists supplier_payment_authorization_source text,
  add column if not exists supplier_tracking_carrier text,
  add column if not exists supplier_order_synced_at timestamptz;

alter table public.orders drop constraint if exists orders_supplier_payment_auth_source_check;
alter table public.orders add constraint orders_supplier_payment_auth_source_check
  check (supplier_payment_authorization_source is null
         or supplier_payment_authorization_source in ('one_time_approval','connection_auto_pay'));

comment on column public.orders.supplier_submission_claimed_at is
  'Atomic claim timestamp: only one request may create the CJ supplier order. Stale claims (>10 min) are reconciled by store orderNumber before any re-creation.';

alter table public.dropshipping_shipping_quotes
  add column if not exists items jsonb not null default '[]'::jsonb;

create index if not exists idx_orders_supplier_submission_pending
  on public.orders (payment_status, supplier_fulfillment_status)
  where supplier_order_id is null and has_dropship_products = true;

create index if not exists idx_orders_supplier_sync_due
  on public.orders (supplier_order_synced_at)
  where supplier_order_id is not null;

commit;