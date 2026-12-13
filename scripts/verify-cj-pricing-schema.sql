-- Verification only. Changes nothing.
select table_name, column_name, data_type
from information_schema.columns
where table_schema='public'
  and table_name in ('merchant_pricing_settings','retail_research_cache','product_pricing_audit')
order by table_name, ordinal_position;

select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname='public'
  and tablename in ('merchant_pricing_settings','retail_research_cache','product_pricing_audit');

select tc.table_name, tc.constraint_name, ccu.table_name as references_table
from information_schema.table_constraints tc
join information_schema.constraint_column_usage ccu
  on tc.constraint_name=ccu.constraint_name and tc.table_schema=ccu.table_schema
where tc.table_schema='public' and tc.constraint_type='FOREIGN KEY'
  and tc.table_name in ('merchant_pricing_settings','product_pricing_audit');

select 'merchant_pricing_settings' as t, count(*) from public.merchant_pricing_settings
union all select 'retail_research_cache', count(*) from public.retail_research_cache
union all select 'product_pricing_audit', count(*) from public.product_pricing_audit;

select version, name from supabase_migrations.schema_migrations
where version like '20261212%' or version like '20261213%' order by version;
