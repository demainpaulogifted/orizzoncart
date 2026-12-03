-- Record platform-level notification events automatically.
-- A database trigger ensures every new merchant store is captured.

CREATE TABLE IF NOT EXISTS public.platform_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT platform_notifications_event_entity_unique
        UNIQUE (event_type, entity_type, entity_id)
);

ALTER TABLE public.platform_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_notifications
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.platform_notifications TO service_role;

CREATE OR REPLACE FUNCTION public.record_new_merchant_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.platform_notifications (
        event_type,
        title,
        message,
        entity_type,
        entity_id,
        metadata
    )
    VALUES (
        'new_store',
        'New store registered',
        'A new store has joined OrizzonCart: ' || NEW.store_name,
        'merchant',
        NEW.id,
        jsonb_build_object(
            'merchant_id', NEW.id,
            'user_id', NEW.user_id,
            'business_name', NEW.business_name,
            'store_name', NEW.store_name,
            'store_slug', NEW.store_slug,
            'country_code', NEW.country_code,
            'currency_code', NEW.currency_code
        )
    )
    ON CONFLICT (event_type, entity_type, entity_id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_merchant_created_platform_notification
ON public.merchants;

CREATE TRIGGER on_merchant_created_platform_notification
AFTER INSERT ON public.merchants
FOR EACH ROW
EXECUTE FUNCTION public.record_new_merchant_notification();

REVOKE ALL ON FUNCTION public.record_new_merchant_notification()
FROM PUBLIC, anon, authenticated;

