-- Public bucket for permanent product photography (CJ imports + merchant uploads).
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;
