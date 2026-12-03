-- Track one-time merchant lifecycle emails per account.
CREATE TABLE IF NOT EXISTS public.merchant_lifecycle_email_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_type TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    merchant_id UUID REFERENCES public.merchants(id) ON DELETE SET NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT merchant_lifecycle_email_deliveries_unique
        UNIQUE (notification_type, recipient_email)
);

CREATE INDEX IF NOT EXISTS merchant_lifecycle_email_deliveries_sent_at_idx
ON public.merchant_lifecycle_email_deliveries(sent_at);

ALTER TABLE public.merchant_lifecycle_email_deliveries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.merchant_lifecycle_email_deliveries
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.merchant_lifecycle_email_deliveries
TO service_role;
