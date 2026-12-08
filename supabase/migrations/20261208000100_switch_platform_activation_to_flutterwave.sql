-- Nigeria remains on Paystack; every other country uses Flutterwave.
-- Existing fee amounts and currencies are preserved.
alter table public.platform_activation_fees
  drop constraint if exists platform_activation_fees_gateway_check;

update public.platform_activation_fees
set gateway = case when country_code = 'NG' then 'paystack' else 'flutterwave' end,
    updated_at = now()
where gateway is distinct from
  case when country_code = 'NG' then 'paystack' else 'flutterwave' end;

alter table public.platform_activation_fees
  add constraint platform_activation_fees_gateway_check
  check (gateway in ('paystack', 'flutterwave'));
