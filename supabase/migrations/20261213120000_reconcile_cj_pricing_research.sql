-- Reconciles installs that already ran the ORIGINAL 20261212000000 migration.
-- Idempotent. Never drops tables or deletes records.
begin;

-- 1) Add columns introduced by the corrected schema (no-ops if present).
alter table public.retail_research_cache
  add column if not exists cj_product_id text,
  add column if not exists status text,
  add column if not exists comparable_count integer;

alter table public.product_pricing_audit
  add column if not exists merchant_id uuid,
  add column if not exists cj_variant_sku text,
  add column if not exists shipping_cost_usd numeric,
  add column if not exists shipping_status text,
  add column if not exists landed_cost_usd numeric,
  add column if not exists fx_rate numeric,
  add column if not exists fx_provider text,
  add column if not exists research_status text,
  add column if not exists min_gross_margin numeric,
  add column if not exists min_profit_amount numeric;

create index if not exists idx_retail_cache_product
  on public.retail_research_cache (cj_product_id, destination_country, currency_code);
create index if not exists idx_pricing_audit_merchant
  on public.product_pricing_audit (merchant_id, created_at desc);

-- 2) Repair merchant_pricing_settings FK if it points at auth.users instead of merchants.
--    Only repoints when EVERY existing row already matches a merchants.id (no data loss).
do $$
declare fk_target text; orphans bigint;
begin
  select ccu.table_name into fk_target
  from information_schema.table_constraints tc
  join information_schema.constraint_column_usage ccu
    on tc.constraint_name = ccu.constraint_name and tc.table_schema = ccu.table_schema
  where tc.table_schema = 'public' and tc.table_name = 'merchant_pricing_settings'
    and tc.constraint_type = 'FOREIGN KEY' and ccu.column_name = 'id'
    and tc.constraint_name like '%merchant_id%';

  if fk_target = 'users' then
    select count(*) into orphans from public.merchant_pricing_settings s
    where not exists (select 1 from public.merchants m where m.id = s.merchant_id);
    if orphans = 0 then
      alter table public.merchant_pricing_settings
        drop constraint if exists merchant_pricing_settings_merchant_id_fkey;
      alter table public.merchant_pricing_settings
        add constraint merchant_pricing_settings_merchant_id_fkey
        foreign key (merchant_id) references public.merchants(id) on delete cascade;
      raise notice 'merchant_pricing_settings FK repointed to public.merchants(id).';
    else
      raise notice 'merchant_pricing_settings has % row(s) whose merchant_id is not a merchants.id; FK left unchanged for manual review.', orphans;
    end if;
  end if;
end $$;

-- 3) Audit merchant ownership FK + backfill from products (updates only, no deletes).
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where table_schema='public' and table_name='product_pricing_audit'
      and constraint_name='product_pricing_audit_merchant_id_fkey'
  ) then
    alter table public.product_pricing_audit
      add constraint product_pricing_audit_merchant_id_fkey
      foreign key (merchant_id) references public.merchants(id) on delete set null;
  end if;
end $$;

update public.product_pricing_audit a
set merchant_id = p.merchant_id
from public.products p
where a.product_id = p.id and a.merchant_id is null;

-- 4) Correct RLS (drop/recreate is idempotent; policies hold no data).
alter table public.merchant_pricing_settings enable row level security;
alter table public.retail_research_cache enable row level security;
alter table public.product_pricing_audit enable row level security;

drop policy if exists "Merchants manage own pricing settings" on public.merchant_pricing_settings;
create policy "Merchants manage own pricing settings" on public.merchant_pricing_settings
  for all to authenticated
  using (merchant_id in (select id from public.merchants where user_id = auth.uid()))
  with check (merchant_id in (select id from public.merchants where user_id = auth.uid()));

drop policy if exists "Anyone can read research cache" on public.retail_research_cache;
drop policy if exists "Authenticated read research cache" on public.retail_research_cache;
create policy "Authenticated read research cache" on public.retail_research_cache
  for select to authenticated using (true);

drop policy if exists "Merchants read own pricing audit" on public.product_pricing_audit;
create policy "Merchants read own pricing audit" on public.product_pricing_audit
  for select to authenticated
  using (
    merchant_id in (select id from public.merchants where user_id = auth.uid())
    or product_id in (
      select p.id from public.products p
      join public.merchants m on p.merchant_id = m.id
      where m.user_id = auth.uid()
    )
  );

revoke all on public.merchant_pricing_settings from anon;
revoke all on public.retail_research_cache from anon;
revoke all on public.product_pricing_audit from anon;
revoke insert, update, delete on public.retail_research_cache from authenticated;
revoke insert, update, delete on public.product_pricing_audit from authenticated;
grant select, insert, update, delete on public.merchant_pricing_settings to authenticated;
grant select on public.retail_research_cache to authenticated;
grant select on public.product_pricing_audit to authenticated;

commit;
