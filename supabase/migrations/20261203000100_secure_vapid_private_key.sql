-- Move the VAPID private key into a server-only table.
-- Safe to run when the change has already been applied manually.

CREATE TABLE IF NOT EXISTS public.private_notification_settings (
    id BOOLEAN NOT NULL DEFAULT TRUE PRIMARY KEY,
    vapid_private TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT private_notification_settings_single_row
        CHECK (id IS TRUE)
);

ALTER TABLE public.private_notification_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.private_notification_settings
FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.private_notification_settings TO service_role;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'platform_settings'
          AND column_name = 'vapid_private'
    ) THEN
        INSERT INTO public.private_notification_settings (id, vapid_private)
        SELECT TRUE, vapid_private
        FROM public.platform_settings
        WHERE vapid_private IS NOT NULL
        ORDER BY updated_at DESC NULLS LAST
        LIMIT 1
        ON CONFLICT (id)
        DO UPDATE SET
            vapid_private = EXCLUDED.vapid_private,
            updated_at = NOW();
    END IF;
END $$;

ALTER TABLE public.platform_settings
DROP COLUMN IF EXISTS vapid_private;
