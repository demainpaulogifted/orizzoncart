CREATE TABLE IF NOT EXISTS public.visitor_push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.visitor_push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.visitor_push_subscriptions
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.visitor_push_subscriptions TO service_role;
