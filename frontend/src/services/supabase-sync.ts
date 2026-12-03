import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  CalendarEvent,
  FocusSession,
  RecurringTemplate,
  Subtask,
  Task,
  TaskLifecycle,
  TaskPriority,
  TaskStatus,
  TimerMode,
  RecurrenceCadence,
} from 'shared/types';
import { getTodayDateString } from 'utils/task-parser';

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
  workspaceId: string;
}

const STORAGE_KEY = 'focusflow_supabase_config_v1';

let clientInstance: SupabaseClient | null = null;
let clientSignature = '';
let activeChannel: RealtimeChannel | null = null;

export function getSupabaseConfig(): SupabaseConfig {
  let saved: Partial<SupabaseConfig> = {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      saved = JSON.parse(raw) as Partial<SupabaseConfig>;
    }
  } catch {
    // ignore storage errors
  }

  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
  const envKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? '';
  const envWorkspace =
    (import.meta.env.VITE_SUPABASE_WORKSPACE_ID as string | undefined) ?? 'default';

  return {
    url: (saved.url ?? envUrl).trim(),
    publishableKey: (saved.publishableKey ?? envKey).trim(),
    workspaceId: (saved.workspaceId ?? envWorkspace).trim() || 'default',
  };
}

export function saveSupabaseConfig(config: SupabaseConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  clientInstance = null;
  clientSignature = '';
}

export function clearSupabaseConfig(): void {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ url: '', publishableKey: '', workspaceId: 'default' }),
  );
  clientInstance = null;
  clientSignature = '';
  if (activeChannel) {
    void activeChannel.unsubscribe();
    activeChannel = null;
  }
}

export function isSupabaseConfigured(): boolean {
  const cfg = getSupabaseConfig();
  return Boolean(cfg.url && cfg.publishableKey);
}

function getClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.publishableKey) {
    return null;
  }
  const sig = `${cfg.url}|${cfg.publishableKey}`;
  if (!clientInstance || clientSignature !== sig) {
    clientInstance = createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    clientSignature = sig;
  }
  return clientInstance;
}

export async function testSupabaseConnection(): Promise<{ ok: boolean; error?: string }> {
  const client = getClient();
  if (!client) {
    return { ok: false, error: 'Supabase URL or Publishable Key is not configured.' };
  }
  const { error } = await client.from('tasks').select('id').limit(1);
  if (error) {
    if (error.message.includes('does not exist') || error.code === '42P01') {
      return {
        ok: false,
        error:
          'Connected to Supabase, but tables are not created yet. Run frontend/supabase/migrations/001_init_focusflow.sql in your Supabase SQL Editor.',
      };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

function mapCloudTask(row: Record<string, unknown>, subtasks: Subtask[]): Task {
  const scheduledDate = String(row.scheduled_date ?? getTodayDateString());
  const originalDate = String(row.original_date ?? scheduledDate);
  const lifecycle = (row.lifecycle as TaskLifecycle) ?? 'day_bound';
  const diffMs =
    new Date(`${scheduledDate}T00:00:00`).getTime() - new Date(`${originalDate}T00:00:00`).getTime();
  const carryOverDays =
    lifecycle === 'carry_over' ? Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24))) : 0;

  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    notes: String(row.notes ?? ''),
    lifecycle,
    status: (row.status as TaskStatus) ?? 'pending',
    priority: (Number(row.priority) || 2) as TaskPriority,
    category: String(row.category ?? 'Work'),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    estimatedMinutes: Number(row.estimated_minutes) || 30,
    actualSeconds: Number(row.actual_seconds) || 0,
    scheduledDate,
    originalDate,
    scheduledStart: (row.scheduled_start as string | null) ?? null,
    scheduledEnd: (row.scheduled_end as string | null) ?? null,
    isTopThree: Boolean(row.is_top_three),
    recurrenceRule: (row.recurrence_rule as RecurrenceCadence | null) ?? null,
    recurrenceTemplateId: (row.recurrence_template_id as string | null) ?? null,
    googleEventId: (row.google_event_id as string | null) ?? null,
    completedAt: (row.completed_at as string | null) ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
    subtasks,
    carryOverDays,
  };
}

export async function pushTaskToCloud(task: Task): Promise<{ ok: boolean; error?: string }> {
  const client = getClient();
  if (!client) return { ok: false, error: 'Supabase not configured' };
  const { workspaceId } = getSupabaseConfig();
  const { error } = await client.from('tasks').upsert({
    id: task.id,
    workspace_id: workspaceId,
    title: task.title,
    notes: task.notes,
    lifecycle: task.lifecycle,
    status: task.status,
    priority: task.priority,
    category: task.category,
    tags: task.tags,
    estimated_minutes: task.estimatedMinutes,
    actual_seconds: task.actualSeconds,
    scheduled_date: task.scheduledDate,
    original_date: task.originalDate,
    scheduled_start: task.scheduledStart,
    scheduled_end: task.scheduledEnd,
    is_top_three: task.isTopThree,
    recurrence_rule: task.recurrenceRule,
    recurrence_template_id: task.recurrenceTemplateId,
    google_event_id: task.googleEventId,
    completed_at: task.completedAt,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deleteTaskFromCloud(taskId: string): Promise<void> {
  const client = getClient();
  if (!client) return;
  await client.from('tasks').delete().eq('id', taskId);
}

export async function pushSubtaskToCloud(subtask: Subtask): Promise<void> {
  const client = getClient();
  if (!client) return;
  const { workspaceId } = getSupabaseConfig();
  await client.from('subtasks').upsert({
    id: subtask.id,
    workspace_id: workspaceId,
    task_id: subtask.taskId,
    title: subtask.title,
    completed: subtask.completed,
    sort_order: subtask.sortOrder,
    updated_at: new Date().toISOString(),
  });
}

export async function deleteSubtaskFromCloud(subtaskId: string): Promise<void> {
  const client = getClient();
  if (!client) return;
  await client.from('subtasks').delete().eq('id', subtaskId);
}

export async function pushRecurringTemplateToCloud(tpl: RecurringTemplate): Promise<void> {
  const client = getClient();
  if (!client) return;
  const { workspaceId } = getSupabaseConfig();
  await client.from('recurring_templates').upsert({
    id: tpl.id,
    workspace_id: workspaceId,
    title: tpl.title,
    notes: tpl.notes,
    priority: tpl.priority,
    category: tpl.category,
    tags: tpl.tags,
    estimated_minutes: tpl.estimatedMinutes,
    scheduled_start: tpl.scheduledStart,
    scheduled_end: tpl.scheduledEnd,
    cadence: tpl.cadence,
    days_of_week: tpl.daysOfWeek,
    active: tpl.active,
    streak: tpl.streak,
    last_completed_date: tpl.lastCompletedDate,
    created_at: tpl.createdAt,
    updated_at: new Date().toISOString(),
  });
}

export async function deleteRecurringTemplateFromCloud(id: string): Promise<void> {
  const client = getClient();
  if (!client) return;
  await client.from('recurring_templates').delete().eq('id', id);
}

export async function pushFocusSessionToCloud(session: FocusSession): Promise<void> {
  const client = getClient();
  if (!client) return;
  const { workspaceId } = getSupabaseConfig();
  await client.from('focus_sessions').upsert({
    id: session.id,
    workspace_id: workspaceId,
    task_id: session.taskId,
    task_title: session.taskTitle,
    mode: session.mode,
    duration_seconds: session.durationSeconds,
    date: session.date,
    started_at: session.startedAt,
    ended_at: session.endedAt,
  });
}

export interface CloudWorkspaceConfig {
  geminiApiKey: string;
  googleConnected: boolean;
  googleEmail: string;
  googleClientId: string;
}

export async function pushWorkspaceConfigToCloud(
  partial: Partial<CloudWorkspaceConfig>,
): Promise<void> {
  const client = getClient();
  if (!client) return;
  const { workspaceId } = getSupabaseConfig();
  const existing = await fetchWorkspaceConfigFromCloud();
  const merged: CloudWorkspaceConfig = {
    geminiApiKey: partial.geminiApiKey ?? existing?.geminiApiKey ?? '',
    googleConnected: partial.googleConnected ?? existing?.googleConnected ?? false,
    googleEmail: partial.googleEmail ?? existing?.googleEmail ?? '',
    googleClientId: partial.googleClientId ?? existing?.googleClientId ?? '',
  };
  await client.from('workspace_config').upsert({
    workspace_id: workspaceId,
    gemini_api_key: merged.geminiApiKey,
    google_connected: merged.googleConnected,
    google_email: merged.googleEmail,
    google_client_id: merged.googleClientId,
    updated_at: new Date().toISOString(),
  });
}

export async function fetchWorkspaceConfigFromCloud(): Promise<CloudWorkspaceConfig | null> {
  const client = getClient();
  if (!client) return null;
  const { workspaceId } = getSupabaseConfig();
  const { data, error } = await client
    .from('workspace_config')
    .select('*')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error || !data) {
    return null;
  }
  const r = data as Record<string, unknown>;
  return {
    geminiApiKey: String(r.gemini_api_key ?? ''),
    googleConnected: Boolean(r.google_connected),
    googleEmail: String(r.google_email ?? ''),
    googleClientId: String(r.google_client_id ?? ''),
  };
}

export async function pushCalendarEventsToCloud(events: CalendarEvent[]): Promise<void> {
  const client = getClient();
  if (!client || events.length === 0) return;
  const { workspaceId } = getSupabaseConfig();
  await client.from('calendar_events').upsert(
    events.map((ev) => ({
      id: ev.id,
      workspace_id: workspaceId,
      title: ev.title,
      description: ev.description,
      start_iso: ev.startIso,
      end_iso: ev.endIso,
      date: ev.date,
      all_day: ev.allDay,
      html_link: ev.htmlLink,
      linked_task_id: ev.linkedTaskId,
      updated_at: ev.updatedAt,
    })),
  );
}

export interface CloudSnapshot {
  tasks: Task[];
  recurringTemplates: RecurringTemplate[];
  focusSessions: FocusSession[];
  calendarEvents: CalendarEvent[];
}

export async function fetchCloudSnapshot(): Promise<CloudSnapshot | null> {
  const client = getClient();
  if (!client) return null;
  const { workspaceId } = getSupabaseConfig();

  const [tasksRes, subsRes, recRes, sessRes, calRes] = await Promise.all([
    client.from('tasks').select('*').eq('workspace_id', workspaceId),
    client.from('subtasks').select('*').eq('workspace_id', workspaceId).order('sort_order'),
    client.from('recurring_templates').select('*').eq('workspace_id', workspaceId),
    client.from('focus_sessions').select('*').eq('workspace_id', workspaceId),
    client.from('calendar_events').select('*').eq('workspace_id', workspaceId).order('start_iso'),
  ]);

  if (tasksRes.error) {
    return null;
  }

  const subsByTask = new Map<string, Subtask[]>();
  for (const r of (subsRes.data ?? []) as Record<string, unknown>[]) {
    const sub: Subtask = {
      id: String(r.id),
      taskId: String(r.task_id),
      title: String(r.title ?? ''),
      completed: Boolean(r.completed),
      sortOrder: Number(r.sort_order) || 0,
    };
    const arr = subsByTask.get(sub.taskId) ?? [];
    arr.push(sub);
    subsByTask.set(sub.taskId, arr);
  }

  const tasks = ((tasksRes.data ?? []) as Record<string, unknown>[]).map((r) =>
    mapCloudTask(r, subsByTask.get(String(r.id)) ?? []),
  );

  const recurringTemplates: RecurringTemplate[] = (
    (recRes.data ?? []) as Record<string, unknown>[]
  ).map((r) => ({
    id: String(r.id),
    title: String(r.title ?? ''),
    notes: String(r.notes ?? ''),
    priority: (Number(r.priority) || 2) as TaskPriority,
    category: String(r.category ?? 'Work'),
    tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
    estimatedMinutes: Number(r.estimated_minutes) || 30,
    scheduledStart: (r.scheduled_start as string | null) ?? null,
    scheduledEnd: (r.scheduled_end as string | null) ?? null,
    cadence: (r.cadence as RecurrenceCadence) ?? 'daily',
    daysOfWeek: Array.isArray(r.days_of_week) ? r.days_of_week.map(Number) : [1, 2, 3, 4, 5],
    active: Boolean(r.active),
    streak: Number(r.streak) || 0,
    lastCompletedDate: (r.last_completed_date as string | null) ?? null,
    createdAt: String(r.created_at ?? new Date().toISOString()),
  }));

  const focusSessions: FocusSession[] = ((sessRes.data ?? []) as Record<string, unknown>[]).map(
    (r) => ({
      id: String(r.id),
      taskId: (r.task_id as string | null) ?? null,
      taskTitle: String(r.task_title ?? ''),
      mode: (r.mode as TimerMode) ?? 'pomodoro',
      durationSeconds: Number(r.duration_seconds) || 0,
      date: String(r.date ?? getTodayDateString()),
      startedAt: String(r.started_at ?? ''),
      endedAt: String(r.ended_at ?? ''),
    }),
  );

  const calendarEvents: CalendarEvent[] = ((calRes.data ?? []) as Record<string, unknown>[]).map(
    (r) => ({
      id: String(r.id),
      title: String(r.title ?? ''),
      description: String(r.description ?? ''),
      startIso: String(r.start_iso ?? ''),
      endIso: String(r.end_iso ?? ''),
      date: String(r.date ?? getTodayDateString()),
      allDay: Boolean(r.all_day),
      htmlLink: String(r.html_link ?? ''),
      linkedTaskId: (r.linked_task_id as string | null) ?? null,
      updatedAt: String(r.updated_at ?? ''),
    }),
  );

  return { tasks, recurringTemplates, focusSessions, calendarEvents };
}

export function subscribeSupabaseRealtime(onRemoteChange: () => void): () => void {
  const client = getClient();
  if (!client) {
    return () => {};
  }
  if (activeChannel) {
    void activeChannel.unsubscribe();
    activeChannel = null;
  }

  let debounceTimer: number | null = null;
  const trigger = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      onRemoteChange();
    }, 250);
  };

  activeChannel = client
    .channel('focusflow-cloud-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'subtasks' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'recurring_templates' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'focus_sessions' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_events' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'workspace_config' }, trigger)
    .subscribe();

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (activeChannel) {
      void activeChannel.unsubscribe();
      activeChannel = null;
    }
  };
}
