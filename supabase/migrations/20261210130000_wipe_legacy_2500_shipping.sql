
-- Handover Section C: Wipe legacy NGN 2500 shipping fees.
-- Merchants must explicitly reconfigure shipping in their own currency.
UPDATE merchants SET shipping_flat_fee = NULL WHERE shipping_flat_fee = 2500;
UPDATE shipping_zones SET fee = NULL WHERE fee = 2500;
