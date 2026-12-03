CREATE TABLE IF NOT EXISTS public.platform_admin_push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS platform_admin_push_subscriptions_user_idx
ON public.platform_admin_push_subscriptions(user_id);

ALTER TABLE public.platform_admin_push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_admin_push_subscriptions
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.platform_admin_push_subscriptions TO service_role;
