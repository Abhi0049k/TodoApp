-- FocusFlow Supabase Postgres Schema + Realtime Sync
CREATE TABLE IF NOT EXISTS public.tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  lifecycle TEXT NOT NULL DEFAULT 'day_bound',
  status TEXT NOT NULL DEFAULT 'pending',
  priority INTEGER NOT NULL DEFAULT 2,
  category TEXT NOT NULL DEFAULT 'Work',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_minutes INTEGER NOT NULL DEFAULT 30,
  actual_seconds INTEGER NOT NULL DEFAULT 0,
  scheduled_date TEXT NOT NULL,
  original_date TEXT NOT NULL,
  scheduled_start TEXT,
  scheduled_end TEXT,
  is_top_three BOOLEAN NOT NULL DEFAULT FALSE,
  recurrence_rule TEXT,
  recurrence_template_id TEXT,
  google_event_id TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_workspace_date ON public.tasks(workspace_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_tasks_google_event ON public.tasks(google_event_id);

CREATE TABLE IF NOT EXISTS public.subtasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  task_id TEXT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subtasks_task_id ON public.subtasks(task_id);

CREATE TABLE IF NOT EXISTS public.recurring_templates (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 2,
  category TEXT NOT NULL DEFAULT 'Work',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_minutes INTEGER NOT NULL DEFAULT 30,
  scheduled_start TEXT,
  scheduled_end TEXT,
  cadence TEXT NOT NULL DEFAULT 'daily',
  days_of_week JSONB NOT NULL DEFAULT '[1,2,3,4,5]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  streak INTEGER NOT NULL DEFAULT 0,
  last_completed_date TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.focus_sessions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  task_id TEXT,
  task_title TEXT NOT NULL,
  mode TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  date TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_date ON public.focus_sessions(workspace_id, date);

CREATE TABLE IF NOT EXISTS public.calendar_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_iso TEXT NOT NULL,
  end_iso TEXT NOT NULL,
  date TEXT NOT NULL,
  all_day BOOLEAN NOT NULL DEFAULT FALSE,
  html_link TEXT NOT NULL DEFAULT '',
  linked_task_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_date ON public.calendar_events(workspace_id, date);

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subtasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.focus_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['tasks', 'subtasks', 'recurring_templates', 'focus_sessions', 'calendar_events']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "focusflow_personal_access" ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY "focusflow_personal_access" ON public.%I FOR ALL USING (workspace_id IS NOT NULL) WITH CHECK (workspace_id IS NOT NULL);',
      tbl
    );
  END LOOP;
END $$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['tasks', 'subtasks', 'recurring_templates', 'focus_sessions', 'calendar_events']
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;
