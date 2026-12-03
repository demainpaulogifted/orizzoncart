CREATE TABLE IF NOT EXISTS public.merchant_setup_reminder_deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    step_key text NOT NULL,
    last_sent_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT merchant_setup_reminder_deliveries_unique
        UNIQUE (merchant_id, step_key)
);

CREATE INDEX IF NOT EXISTS merchant_setup_reminder_deliveries_last_sent_idx
ON public.merchant_setup_reminder_deliveries(last_sent_at);

ALTER TABLE public.merchant_setup_reminder_deliveries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.merchant_setup_reminder_deliveries
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.merchant_setup_reminder_deliveries
TO service_role;
