-- Sync Gemini API key & Google Calendar status between Mac Desktop and Android Mobile
CREATE TABLE IF NOT EXISTS public.workspace_config (
  workspace_id TEXT PRIMARY KEY DEFAULT 'default',
  gemini_api_key TEXT NOT NULL DEFAULT '',
  google_connected BOOLEAN NOT NULL DEFAULT FALSE,
  google_email TEXT NOT NULL DEFAULT '',
  google_client_id TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.workspace_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "focusflow_personal_access" ON public.workspace_config;
CREATE POLICY "focusflow_personal_access" ON public.workspace_config
  FOR ALL USING (workspace_id IS NOT NULL) WITH CHECK (workspace_id IS NOT NULL);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_config;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
