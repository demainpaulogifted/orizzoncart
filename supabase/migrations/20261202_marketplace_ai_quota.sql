-- OrizzonCart Marketplace AI daily usage quota.
-- Eight requests per client key per UTC day.

CREATE TABLE IF NOT EXISTS public.marketplace_ai_usage (
    client_key TEXT NOT NULL,
    usage_date DATE NOT NULL DEFAULT (timezone('utc', now())::date),
    request_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (client_key, usage_date),
    CONSTRAINT marketplace_ai_usage_count_nonnegative
        CHECK (request_count >= 0)
);

ALTER TABLE public.marketplace_ai_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.marketplace_ai_usage
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_marketplace_ai_quota(
    p_client_key TEXT,
    p_daily_limit INTEGER DEFAULT 8
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    current_count INTEGER;
BEGIN
    IF p_client_key IS NULL
       OR length(p_client_key) < 16
       OR p_daily_limit IS NULL
       OR p_daily_limit < 1 THEN
        RETURN FALSE;
    END IF;

    INSERT INTO public.marketplace_ai_usage (
        client_key,
        usage_date,
        request_count,
        updated_at
    )
    VALUES (
        p_client_key,
        (timezone('utc', now())::date),
        1,
        now()
    )
    ON CONFLICT (client_key, usage_date)
    DO UPDATE SET
        request_count = public.marketplace_ai_usage.request_count + 1,
        updated_at = now()
    WHERE public.marketplace_ai_usage.request_count < p_daily_limit
    RETURNING request_count INTO current_count;

    RETURN current_count IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_marketplace_ai_quota(TEXT, INTEGER)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_marketplace_ai_quota(TEXT, INTEGER)
TO service_role;
