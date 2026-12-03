-- Grant anon & authenticated roles table access so FocusFlow Cloud Sync works without 401 errors.
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT ALL ON TABLE
  public.tasks,
  public.subtasks,
  public.recurring_templates,
  public.focus_sessions,
  public.calendar_events,
  public.workspace_config
TO anon, authenticated;
