
-- OrizzonCart Business Agent usage tracking
-- Server-side only. Never expose this table to merchant clients.

CREATE TABLE IF NOT EXISTS public.business_agent_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  merchant_id UUID NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS business_agent_usage_user_created_idx
ON public.business_agent_usage (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS business_agent_usage_merchant_created_idx
ON public.business_agent_usage (merchant_id, created_at DESC);

ALTER TABLE public.business_agent_usage ENABLE ROW LEVEL SECURITY;

-- No client policies.
-- The server uses the Supabase service-role client after authentication.
