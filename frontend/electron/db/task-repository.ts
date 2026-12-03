import crypto from 'crypto';
import { LocalDatabase } from './database';
import {
  AnalyticsSummary,
  AppSettings,
  CalendarEvent,
  CreateRecurringTemplateInput,
  CreateTaskInput,
  FocusSession,
  LogFocusSessionInput,
  RecurrenceCadence,
  RecurringTemplate,
  RolloverSummary,
  Subtask,
  Task,
  TaskLifecycle,
  TaskPriority,
  TaskStatus,
  TimerMode,
  UpdateTaskInput,
} from '../types';

interface TaskRow {
  id: string;
  title: string;
  notes: string;
  lifecycle: TaskLifecycle;
  status: TaskStatus;
  priority: TaskPriority;
  category: string;
  tags: string;
  estimated_minutes: number;
  actual_seconds: number;
  scheduled_date: string;
  original_date: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  is_top_three: number;
  recurrence_rule: RecurrenceCadence | null;
  recurrence_template_id: string | null;
  google_event_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SubtaskRow {
  id: string;
  task_id: string;
  title: string;
  completed: number;
  sort_order: number;
}

interface RecurringTemplateRow {
  id: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  category: string;
  tags: string;
  estimated_minutes: number;
  scheduled_start: string | null;
  scheduled_end: string | null;
  cadence: RecurrenceCadence;
  days_of_week: string;
  active: number;
  streak: number;
  last_completed_date: string | null;
  created_at: string;
}

interface FocusSessionRow {
  id: string;
  task_id: string | null;
  task_title: string;
  mode: TimerMode;
  duration_seconds: number;
  date: string;
  started_at: string;
  ended_at: string;
}

interface CalendarEventRow {
  id: string;
  title: string;
  description: string;
  start_iso: string;
  end_iso: string;
  date: string;
  all_day: number;
  html_link: string;
  linked_task_id: string | null;
  updated_at: string;
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffDays(fromDate: string, toDate: string): number {
  const from = new Date(`${fromDate}T00:00:00`);
  const to = new Date(`${toDate}T00:00:00`);
  const diffMs = to.getTime() - from.getTime();
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

function getDayOfWeek(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDay();
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  pomodoroFocusMinutes: 25,
  pomodoroBreakMinutes: 5,
  endOfDayHour: 19,
  launchAtLogin: true,
  globalShortcut: 'CommandOrControl+Shift+Space',
  googleClientId: '',
  googleClientSecret: '',
  googleConnected: false,
  googleEmail: '',
  lastCalendarSync: null,
  geminiConfigured: false,
  theme: 'dark',
};

export class TaskRepository {
  constructor(private readonly db: LocalDatabase) {}

  private mapSubtask(row: SubtaskRow): Subtask {
    return {
      id: row.id,
      taskId: row.task_id,
      title: row.title,
      completed: Boolean(row.completed),
      sortOrder: row.sort_order,
    };
  }

  private mapTask(row: TaskRow, subtasks: Subtask[]): Task {
    const carryOverDays =
      row.lifecycle === 'carry_over' ? diffDays(row.original_date, row.scheduled_date) : 0;

    return {
      id: row.id,
      title: row.title,
      notes: row.notes,
      lifecycle: row.lifecycle,
      status: row.status,
      priority: row.priority,
      category: row.category,
      tags: safeParseJson<string[]>(row.tags, []),
      estimatedMinutes: row.estimated_minutes,
      actualSeconds: row.actual_seconds,
      scheduledDate: row.scheduled_date,
      originalDate: row.original_date,
      scheduledStart: row.scheduled_start,
      scheduledEnd: row.scheduled_end,
      isTopThree: Boolean(row.is_top_three),
      recurrenceRule: row.recurrence_rule,
      recurrenceTemplateId: row.recurrence_template_id,
      googleEventId: row.google_event_id,
      completedAt: row.completed_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      subtasks,
      carryOverDays,
    };
  }

  private hydrateTasks(rows: TaskRow[]): Task[] {
    if (rows.length === 0) {
      return [];
    }
    const subtasksByTask = new Map<string, Subtask[]>();
    const allSubtasks = this.db.all<SubtaskRow>(
      'SELECT * FROM subtasks ORDER BY sort_order ASC',
    );
    for (const sub of allSubtasks) {
      const mapped = this.mapSubtask(sub);
      const list = subtasksByTask.get(mapped.taskId) ?? [];
      list.push(mapped);
      subtasksByTask.set(mapped.taskId, list);
    }
    return rows.map((row) => this.mapTask(row, subtasksByTask.get(row.id) ?? []));
  }

  public getTaskById(id: string): Task | undefined {
    const row = this.db.get<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
    if (!row) {
      return undefined;
    }
    const subtasks = this.db
      .all<SubtaskRow>('SELECT * FROM subtasks WHERE task_id = ? ORDER BY sort_order ASC', [id])
      .map((s) => this.mapSubtask(s));
    return this.mapTask(row, subtasks);
  }

  public getTaskByGoogleEventId(googleEventId: string): Task | undefined {
    const row = this.db.get<TaskRow>('SELECT * FROM tasks WHERE google_event_id = ?', [
      googleEventId,
    ]);
    if (!row) {
      return undefined;
    }
    const subtasks = this.db
      .all<SubtaskRow>('SELECT * FROM subtasks WHERE task_id = ? ORDER BY sort_order ASC', [
        row.id,
      ])
      .map((s) => this.mapSubtask(s));
    return this.mapTask(row, subtasks);
  }

  public getTasksForDate(date: string): Task[] {
    const today = getLocalDateString();
    if (date < today) {
      // Past date view: show completed, expired/missed (recurring & day-bound),
      // AND carry-over tasks that were active on this date before rolling forward.
      const rows = this.db.all<TaskRow>(
        `SELECT * FROM tasks
         WHERE scheduled_date = ?
            OR (lifecycle = 'carry_over' AND original_date <= ? AND scheduled_date > ?)
         ORDER BY is_top_three DESC, status ASC, priority ASC, created_at ASC`,
        [date, date, date],
      );
      return this.hydrateTasks(rows);
    }
    const rows = this.db.all<TaskRow>(
      `SELECT * FROM tasks
       WHERE scheduled_date = ? AND status != 'expired'
       ORDER BY is_top_three DESC, status ASC, priority ASC, created_at ASC`,
      [date],
    );
    return this.hydrateTasks(rows);
  }

  public getUpcomingTasks(fromDate: string): Task[] {
    const rows = this.db.all<TaskRow>(
      `SELECT * FROM tasks
       WHERE scheduled_date > ? AND status IN ('pending', 'in_progress')
       ORDER BY scheduled_date ASC, priority ASC, created_at ASC`,
      [fromDate],
    );
    return this.hydrateTasks(rows);
  }

  public getArchiveTasks(): Task[] {
    const rows = this.db.all<TaskRow>(
      `SELECT * FROM tasks
       WHERE status IN ('completed', 'expired', 'cancelled', 'sidelined')
       ORDER BY updated_at DESC
       LIMIT 200`,
    );
    return this.hydrateTasks(rows);
  }

  public createTask(input: CreateTaskInput): Task {
    const now = new Date().toISOString();
    const date = input.scheduledDate ?? getLocalDateString();
    const id = crypto.randomUUID();
    const lifecycle: TaskLifecycle = input.lifecycle ?? 'day_bound';

    let templateId: string | null = null;
    if (lifecycle === 'recurring') {
      const cadence: RecurrenceCadence = input.recurrenceRule ?? 'daily';
      const template = this.createRecurringTemplate({
        title: input.title,
        notes: input.notes,
        priority: input.priority,
        category: input.category,
        tags: input.tags,
        estimatedMinutes: input.estimatedMinutes,
        scheduledStart: input.scheduledStart,
        scheduledEnd: input.scheduledEnd,
        cadence,
      });
      templateId = template.id;
    }

    this.db.run(
      `INSERT INTO tasks (
        id, title, notes, lifecycle, status, priority, category, tags,
        estimated_minutes, actual_seconds, scheduled_date, original_date,
        scheduled_start, scheduled_end, is_top_three, recurrence_rule,
        recurrence_template_id, google_event_id, completed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        id,
        input.title.trim(),
        input.notes ?? '',
        lifecycle,
        input.priority ?? 2,
        input.category ?? 'Work',
        JSON.stringify(input.tags ?? []),
        input.estimatedMinutes ?? 30,
        date,
        date,
        input.scheduledStart ?? null,
        input.scheduledEnd ?? null,
        input.isTopThree ? 1 : 0,
        input.recurrenceRule ?? (lifecycle === 'recurring' ? 'daily' : null),
        templateId,
        input.googleEventId ?? null,
        now,
        now,
      ],
    );

    return this.getTaskById(id)!;
  }

  public updateTask(id: string, input: UpdateTaskInput): Task {
    const existing = this.getTaskById(id);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }
    const now = new Date().toISOString();
    const today = getLocalDateString();
    const nextLifecycle = input.lifecycle ?? existing.lifecycle;
    const convertingPastToCarryOver =
      input.lifecycle === 'carry_over' &&
      (existing.status === 'expired' ||
        ((existing.status === 'pending' || existing.status === 'in_progress') &&
          existing.scheduledDate < today));
    const nextStatus =
      input.status ?? (convertingPastToCarryOver ? 'pending' : existing.status);
    const explicitDateChanged =
      input.scheduledDate !== undefined && input.scheduledDate !== existing.scheduledDate;
    const nextScheduledDate = explicitDateChanged
      ? input.scheduledDate!
      : convertingPastToCarryOver && existing.scheduledDate < today
        ? today
        : (input.scheduledDate ?? existing.scheduledDate);
    const completedAt = nextStatus === 'completed' ? existing.completedAt ?? now : null;

    this.db.run(
      `UPDATE tasks SET
        title = ?,
        notes = ?,
        lifecycle = ?,
        status = ?,
        priority = ?,
        category = ?,
        tags = ?,
        estimated_minutes = ?,
        actual_seconds = ?,
        scheduled_date = ?,
        scheduled_start = ?,
        scheduled_end = ?,
        is_top_three = ?,
        google_event_id = ?,
        completed_at = ?,
        updated_at = ?
       WHERE id = ?`,
      [
        input.title !== undefined ? input.title.trim() : existing.title,
        input.notes !== undefined ? input.notes : existing.notes,
        nextLifecycle,
        nextStatus,
        input.priority ?? existing.priority,
        input.category ?? existing.category,
        JSON.stringify(input.tags ?? existing.tags),
        input.estimatedMinutes ?? existing.estimatedMinutes,
        input.actualSeconds ?? existing.actualSeconds,
        nextScheduledDate,
        input.scheduledStart !== undefined ? input.scheduledStart : existing.scheduledStart,
        input.scheduledEnd !== undefined ? input.scheduledEnd : existing.scheduledEnd,
        input.isTopThree !== undefined ? (input.isTopThree ? 1 : 0) : existing.isTopThree ? 1 : 0,
        input.googleEventId !== undefined ? input.googleEventId : existing.googleEventId,
        completedAt,
        now,
        id,
      ],
    );

    if (nextStatus === 'completed' && existing.recurrenceTemplateId) {
      this._incrementTemplateStreak(existing.recurrenceTemplateId, existing.scheduledDate);
    }

    return this.getTaskById(id)!;
  }

  public toggleTaskStatus(id: string): Task {
    const existing = this.getTaskById(id);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }
    const nextStatus: TaskStatus = existing.status === 'completed' ? 'pending' : 'completed';
    return this.updateTask(id, { status: nextStatus });
  }

  public reviveTask(id: string, targetDate: string): Task {
    const existing = this.getTaskById(id);
    if (!existing) {
      throw new Error(`Task not found: ${id}`);
    }
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE tasks SET status = 'pending', scheduled_date = ?, completed_at = NULL, updated_at = ? WHERE id = ?`,
      [targetDate, now, id],
    );
    return this.getTaskById(id)!;
  }

  public deleteTask(id: string): void {
    this.db.run('DELETE FROM subtasks WHERE task_id = ?', [id]);
    this.db.run('DELETE FROM tasks WHERE id = ?', [id]);
  }

  // --- Subtasks ---

  public addSubtask(taskId: string, title: string): Subtask {
    const id = crypto.randomUUID();
    const countRow = this.db.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM subtasks WHERE task_id = ?',
      [taskId],
    );
    const sortOrder = countRow?.cnt ?? 0;
    this.db.run(
      'INSERT INTO subtasks (id, task_id, title, completed, sort_order) VALUES (?, ?, ?, 0, ?)',
      [id, taskId, title.trim(), sortOrder],
    );
    return { id, taskId, title: title.trim(), completed: false, sortOrder };
  }

  public toggleSubtask(subtaskId: string): Subtask {
    const row = this.db.get<SubtaskRow>('SELECT * FROM subtasks WHERE id = ?', [subtaskId]);
    if (!row) {
      throw new Error(`Subtask not found: ${subtaskId}`);
    }
    const next = row.completed ? 0 : 1;
    this.db.run('UPDATE subtasks SET completed = ? WHERE id = ?', [next, subtaskId]);
    return this.mapSubtask({ ...row, completed: next });
  }

  public deleteSubtask(subtaskId: string): void {
    this.db.run('DELETE FROM subtasks WHERE id = ?', [subtaskId]);
  }

  // --- Recurring Templates ---

  private mapTemplate(row: RecurringTemplateRow): RecurringTemplate {
    return {
      id: row.id,
      title: row.title,
      notes: row.notes,
      priority: row.priority,
      category: row.category,
      tags: safeParseJson<string[]>(row.tags, []),
      estimatedMinutes: row.estimated_minutes,
      scheduledStart: row.scheduled_start,
      scheduledEnd: row.scheduled_end,
      cadence: row.cadence,
      daysOfWeek: safeParseJson<number[]>(row.days_of_week, [1, 2, 3, 4, 5]),
      active: Boolean(row.active),
      streak: row.streak,
      lastCompletedDate: row.last_completed_date,
      createdAt: row.created_at,
    };
  }

  public getRecurringTemplates(): RecurringTemplate[] {
    const rows = this.db.all<RecurringTemplateRow>(
      'SELECT * FROM recurring_templates ORDER BY active DESC, created_at ASC',
    );
    return rows.map((r) => this.mapTemplate(r));
  }

  public createRecurringTemplate(input: CreateRecurringTemplateInput): RecurringTemplate {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const defaultDays =
      input.cadence === 'weekdays'
        ? [1, 2, 3, 4, 5]
        : input.cadence === 'weekly'
          ? [new Date().getDay()]
          : [0, 1, 2, 3, 4, 5, 6];

    this.db.run(
      `INSERT INTO recurring_templates (
        id, title, notes, priority, category, tags, estimated_minutes,
        scheduled_start, scheduled_end, cadence, days_of_week, active, streak, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`,
      [
        id,
        input.title.trim(),
        input.notes ?? '',
        input.priority ?? 2,
        input.category ?? 'Work',
        JSON.stringify(input.tags ?? []),
        input.estimatedMinutes ?? 30,
        input.scheduledStart ?? null,
        input.scheduledEnd ?? null,
        input.cadence,
        JSON.stringify(input.daysOfWeek ?? defaultDays),
        now,
      ],
    );
    const row = this.db.get<RecurringTemplateRow>(
      'SELECT * FROM recurring_templates WHERE id = ?',
      [id],
    )!;
    return this.mapTemplate(row);
  }

  public toggleRecurringTemplate(id: string): RecurringTemplate {
    const row = this.db.get<RecurringTemplateRow>(
      'SELECT * FROM recurring_templates WHERE id = ?',
      [id],
    );
    if (!row) {
      throw new Error(`Template not found: ${id}`);
    }
    const next = row.active ? 0 : 1;
    this.db.run('UPDATE recurring_templates SET active = ? WHERE id = ?', [next, id]);
    return this.mapTemplate({ ...row, active: next });
  }

  public deleteRecurringTemplate(id: string): void {
    this.db.run('DELETE FROM recurring_templates WHERE id = ?', [id]);
  }

  private _incrementTemplateStreak(templateId: string, completedDate: string): void {
    const row = this.db.get<RecurringTemplateRow>(
      'SELECT * FROM recurring_templates WHERE id = ?',
      [templateId],
    );
    if (!row) {
      return;
    }
    if (row.last_completed_date === completedDate) {
      return;
    }
    const gap = row.last_completed_date ? diffDays(row.last_completed_date, completedDate) : 1;
    const nextStreak = gap <= 3 ? row.streak + 1 : 1;
    this.db.run(
      'UPDATE recurring_templates SET streak = ?, last_completed_date = ? WHERE id = ?',
      [nextStreak, completedDate, templateId],
    );
  }

  // --- Daily Rollover Engine ---

  /**
   * Executes daily rollover for `todayDate`:
   * 1. Day-bound & recurring pending tasks from past dates -> marked 'expired'
   * 2. Carry-over pending tasks from past dates -> rolled forward to `todayDate`
   * 3. Active recurring templates matching today's day-of-week -> spawned if not already present
   */
  public runDailyRollover(todayDate: string = getLocalDateString()): RolloverSummary {
    const now = new Date().toISOString();

    const expiredRows = this.db.all<{ id: string }>(
      `SELECT id FROM tasks
       WHERE status IN ('pending', 'in_progress')
         AND lifecycle IN ('day_bound', 'recurring')
         AND scheduled_date < ?`,
      [todayDate],
    );
    if (expiredRows.length > 0) {
      this.db.run(
        `UPDATE tasks
         SET status = 'expired', is_top_three = 0, updated_at = ?
         WHERE status IN ('pending', 'in_progress')
           AND lifecycle IN ('day_bound', 'recurring')
           AND scheduled_date < ?`,
        [now, todayDate],
      );
    }

    const carryRows = this.db.all<{ id: string }>(
      `SELECT id FROM tasks
       WHERE status IN ('pending', 'in_progress')
         AND lifecycle = 'carry_over'
         AND scheduled_date < ?`,
      [todayDate],
    );
    if (carryRows.length > 0) {
      this.db.run(
        `UPDATE tasks
         SET scheduled_date = ?, is_top_three = 0, updated_at = ?
         WHERE status IN ('pending', 'in_progress')
           AND lifecycle = 'carry_over'
           AND scheduled_date < ?`,
        [todayDate, now, todayDate],
      );
    }

    const dayOfWeek = getDayOfWeek(todayDate);
    const activeTemplates = this.getRecurringTemplates().filter((t) => t.active);
    let spawnedRecurringCount = 0;

    for (const template of activeTemplates) {
      const shouldRunToday =
        template.cadence === 'daily' ||
        (template.cadence === 'weekdays' && dayOfWeek >= 1 && dayOfWeek <= 5) ||
        template.daysOfWeek.includes(dayOfWeek);

      if (!shouldRunToday) {
        continue;
      }

      const existingInstance = this.db.get<{ id: string }>(
        `SELECT id FROM tasks
         WHERE recurrence_template_id = ? AND scheduled_date = ?`,
        [template.id, todayDate],
      );

      if (!existingInstance) {
        const newId = crypto.randomUUID();
        this.db.run(
          `INSERT INTO tasks (
            id, title, notes, lifecycle, status, priority, category, tags,
            estimated_minutes, actual_seconds, scheduled_date, original_date,
            scheduled_start, scheduled_end, is_top_three, recurrence_rule,
            recurrence_template_id, google_event_id, completed_at, created_at, updated_at
          ) VALUES (?, ?, ?, 'recurring', 'pending', ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, ?, NULL, NULL, ?, ?)`,
          [
            newId,
            template.title,
            template.notes,
            template.priority,
            template.category,
            JSON.stringify(template.tags),
            template.estimatedMinutes,
            todayDate,
            todayDate,
            template.scheduledStart,
            template.scheduledEnd,
            template.cadence,
            template.id,
            now,
            now,
          ],
        );
        spawnedRecurringCount += 1;
      }
    }

    return {
      date: todayDate,
      expiredCount: expiredRows.length,
      carriedOverCount: carryRows.length,
      spawnedRecurringCount,
    };
  }

  // --- Focus Sessions ---

  public logFocusSession(input: LogFocusSessionInput): FocusSession {
    const id = crypto.randomUUID();
    const date = getLocalDateString(new Date(input.endedAt));
    this.db.run(
      `INSERT INTO focus_sessions (
        id, task_id, task_title, mode, duration_seconds, date, started_at, ended_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.taskId,
        input.taskTitle,
        input.mode,
        input.durationSeconds,
        date,
        input.startedAt,
        input.endedAt,
      ],
    );

    if (input.taskId) {
      this.db.run(
        `UPDATE tasks SET actual_seconds = actual_seconds + ?, updated_at = ? WHERE id = ?`,
        [input.durationSeconds, new Date().toISOString(), input.taskId],
      );
    }

    return {
      id,
      taskId: input.taskId,
      taskTitle: input.taskTitle,
      mode: input.mode,
      durationSeconds: input.durationSeconds,
      date,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
    };
  }

  public getFocusSessionsForDate(date: string): FocusSession[] {
    const rows = this.db.all<FocusSessionRow>(
      'SELECT * FROM focus_sessions WHERE date = ? ORDER BY started_at DESC',
      [date],
    );
    return rows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      taskTitle: r.task_title,
      mode: r.mode,
      durationSeconds: r.duration_seconds,
      date: r.date,
      startedAt: r.started_at,
      endedAt: r.ended_at,
    }));
  }

  // --- Calendar Events ---

  public upsertCalendarEvents(date: string, events: CalendarEvent[]): void {
    this.upsertCalendarEventsInRange(date, date, events);
  }

  public upsertCalendarEventsInRange(
    startDate: string,
    endDate: string,
    events: CalendarEvent[],
  ): void {
    this.db.run('DELETE FROM calendar_events WHERE date >= ? AND date <= ?', [startDate, endDate]);
    for (const ev of events) {
      this.db.run(
        `INSERT OR REPLACE INTO calendar_events (
          id, title, description, start_iso, end_iso, date, all_day, html_link, linked_task_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ev.id,
          ev.title,
          ev.description,
          ev.startIso,
          ev.endIso,
          ev.date,
          ev.allDay ? 1 : 0,
          ev.htmlLink,
          ev.linkedTaskId,
          ev.updatedAt,
        ],
      );
    }
  }

  public getCalendarEventsInRange(startDate: string, endDate: string): CalendarEvent[] {
    const rows = this.db.all<CalendarEventRow>(
      'SELECT * FROM calendar_events WHERE date >= ? AND date <= ? ORDER BY start_iso ASC',
      [startDate, endDate],
    );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      startIso: r.start_iso,
      endIso: r.end_iso,
      date: r.date,
      allDay: Boolean(r.all_day),
      htmlLink: r.html_link,
      linkedTaskId: r.linked_task_id,
      updatedAt: r.updated_at,
    }));
  }

  public getCalendarEventsForDate(date: string): CalendarEvent[] {
    const rows = this.db.all<CalendarEventRow>(
      'SELECT * FROM calendar_events WHERE date = ? ORDER BY start_iso ASC',
      [date],
    );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      startIso: r.start_iso,
      endIso: r.end_iso,
      date: r.date,
      allDay: Boolean(r.all_day),
      htmlLink: r.html_link,
      linkedTaskId: r.linked_task_id,
      updatedAt: r.updated_at,
    }));
  }

  public getUpcomingCalendarEvents(afterDate: string, limit: number = 15): CalendarEvent[] {
    const rows = this.db.all<CalendarEventRow>(
      'SELECT * FROM calendar_events WHERE date > ? ORDER BY start_iso ASC LIMIT ?',
      [afterDate, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      startIso: r.start_iso,
      endIso: r.end_iso,
      date: r.date,
      allDay: Boolean(r.all_day),
      htmlLink: r.html_link,
      linkedTaskId: r.linked_task_id,
      updatedAt: r.updated_at,
    }));
  }

  public createTaskFromCalendarEvent(eventId: string, lifecycle: TaskLifecycle): Task {
    const ev = this.getCalendarEventById(eventId);
    if (!ev) {
      throw new Error('Calendar event not found');
    }
    // Always schedule on the event's actual local date, never today's date
    const eventDate = ev.allDay
      ? ev.startIso.slice(0, 10)
      : getLocalDateString(new Date(ev.startIso));
    const start = new Date(ev.startIso);
    const end = new Date(ev.endIso);
    const estMinutes = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
    const pad = (n: number) => String(n).padStart(2, '0');

    const task = this.createTask({
      title: ev.title,
      notes: ev.description,
      lifecycle,
      scheduledDate: eventDate,
      scheduledStart: ev.allDay ? null : `${pad(start.getHours())}:${pad(start.getMinutes())}`,
      scheduledEnd: ev.allDay ? null : `${pad(end.getHours())}:${pad(end.getMinutes())}`,
      estimatedMinutes: ev.allDay ? 30 : estMinutes,
      googleEventId: ev.id,
      category: 'Meetings',
    });
    this.linkCalendarEventToTask(ev.id, task.id);
    return task;
  }

  public getCalendarEventById(eventId: string): CalendarEvent | undefined {
    const r = this.db.get<CalendarEventRow>('SELECT * FROM calendar_events WHERE id = ?', [
      eventId,
    ]);
    if (!r) {
      return undefined;
    }
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      startIso: r.start_iso,
      endIso: r.end_iso,
      date: r.date,
      allDay: Boolean(r.all_day),
      htmlLink: r.html_link,
      linkedTaskId: r.linked_task_id,
      updatedAt: r.updated_at,
    };
  }

  public linkCalendarEventToTask(eventId: string, taskId: string): void {
    this.db.run('UPDATE calendar_events SET linked_task_id = ? WHERE id = ?', [taskId, eventId]);
  }

  // --- Analytics ---

  public getAnalytics(todayDate: string): AnalyticsSummary {
    const days: string[] = [];
    const base = new Date(`${todayDate}T12:00:00`);
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(base);
      d.setDate(d.getDate() - i);
      days.push(getLocalDateString(d));
    }
    const startDate = days[0];

    const sessionTotals = this.db.all<{ date: string; total_seconds: number }>(
      `SELECT date, SUM(duration_seconds) as total_seconds
       FROM focus_sessions
       WHERE date >= ? AND date <= ?
       GROUP BY date`,
      [startDate, todayDate],
    );
    const sessionMap = new Map(sessionTotals.map((r) => [r.date, Math.round(r.total_seconds / 60)]));
    const dailyFocusMinutes = days.map((date) => ({
      date,
      minutes: sessionMap.get(date) ?? 0,
    }));

    const completedDayRows = this.db.all<{ day: string; cnt: number }>(
      `SELECT scheduled_date as day, COUNT(*) as cnt
       FROM tasks
       WHERE status = 'completed' AND scheduled_date >= ? AND scheduled_date <= ?
       GROUP BY scheduled_date`,
      [startDate, todayDate],
    );
    const completedDayMap = new Map(completedDayRows.map((r) => [r.day, r.cnt]));
    const dailyCompletedCounts = days.map((date) => ({
      date,
      count: completedDayMap.get(date) ?? 0,
    }));

    const lifecycleCounts = this.db.all<{ lifecycle: TaskLifecycle; cnt: number }>(
      `SELECT lifecycle, COUNT(*) as cnt
       FROM tasks
       WHERE status = 'completed' AND scheduled_date >= ? AND scheduled_date <= ?
       GROUP BY lifecycle`,
      [startDate, todayDate],
    );
    const completedByLifecycle = { day_bound: 0, carry_over: 0, recurring: 0 };
    for (const row of lifecycleCounts) {
      completedByLifecycle[row.lifecycle] = row.cnt;
    }

    const expiredRow = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM tasks
       WHERE status = 'expired' AND lifecycle = 'day_bound' AND scheduled_date >= ?`,
      [startDate],
    );

    const estRows = this.db.all<{ estimated_minutes: number; actual_seconds: number }>(
      `SELECT estimated_minutes, actual_seconds
       FROM tasks
       WHERE status = 'completed' AND actual_seconds > 0 AND estimated_minutes > 0`,
    );
    let estimationAccuracyPercent: number | null = null;
    if (estRows.length > 0) {
      const ratios = estRows.map((r) => {
        const estSec = r.estimated_minutes * 60;
        const diff = Math.abs(r.actual_seconds - estSec) / estSec;
        return Math.max(0, 1 - diff);
      });
      estimationAccuracyPercent = Math.round(
        (ratios.reduce((sum, v) => sum + v, 0) / ratios.length) * 100,
      );
    }

    const topStreakRow = this.db.get<{ max_streak: number | null }>(
      'SELECT MAX(streak) as max_streak FROM recurring_templates',
    );

    return {
      dailyFocusMinutes,
      dailyCompletedCounts,
      completedByLifecycle,
      expiredDayBoundCount: expiredRow?.cnt ?? 0,
      totalCompletedThisWeek:
        completedByLifecycle.day_bound +
        completedByLifecycle.carry_over +
        completedByLifecycle.recurring,
      totalFocusMinutesThisWeek: dailyFocusMinutes.reduce((sum, d) => sum + d.minutes, 0),
      estimationAccuracyPercent,
      topStreak: topStreakRow?.max_streak ?? 0,
    };
  }

  // --- Settings ---

  public getSettings(): AppSettings {
    const rows = this.db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
    const stored: Record<string, unknown> = {};
    for (const row of rows) {
      stored[row.key] = safeParseJson(row.value, row.value);
    }
    return { ...DEFAULT_SETTINGS, ...stored } as AppSettings;
  }

  public updateSettings(partial: Partial<AppSettings>): AppSettings {
    for (const [key, value] of Object.entries(partial)) {
      if (value !== undefined) {
        this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
          key,
          JSON.stringify(value),
        ]);
      }
    }
    return this.getSettings();
  }

  public getRawSetting(key: string): string | null {
    const row = this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
    return row?.value ?? null;
  }

  public setRawSetting(key: string, value: string): void {
    this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]);
  }

  public deleteRawSetting(key: string): void {
    this.db.run('DELETE FROM settings WHERE key = ?', [key]);
  }

  // --- Export ---

  public exportAllData(): {
    exportedAt: string;
    tasks: Task[];
    recurringTemplates: RecurringTemplate[];
    focusSessions: FocusSession[];
  } {
    const taskRows = this.db.all<TaskRow>('SELECT * FROM tasks ORDER BY scheduled_date DESC');
    const sessionRows = this.db.all<FocusSessionRow>(
      'SELECT * FROM focus_sessions ORDER BY started_at DESC',
    );
    return {
      exportedAt: new Date().toISOString(),
      tasks: this.hydrateTasks(taskRows),
      recurringTemplates: this.getRecurringTemplates(),
      focusSessions: sessionRows.map((r) => ({
        id: r.id,
        taskId: r.task_id,
        taskTitle: r.task_title,
        mode: r.mode,
        durationSeconds: r.duration_seconds,
        date: r.date,
        startedAt: r.started_at,
        endedAt: r.ended_at,
      })),
    };
  }

  /**
   * Merges newer cloud records from Supabase into local SQLite (Last-Write-Wins by updated_at).
   */
  public mergeCloudSnapshot(snapshot: {
    tasks: Task[];
    recurringTemplates: RecurringTemplate[];
    focusSessions: FocusSession[];
  }): void {
    for (const task of snapshot.tasks) {
      const local = this.getTaskById(task.id);
      const cloudTs = Date.parse(task.updatedAt) || 0;
      const localTs = local ? Date.parse(local.updatedAt) || 0 : -1;
      if (!local || cloudTs > localTs) {
        this.db.run(
          `INSERT OR REPLACE INTO tasks (
            id, title, notes, lifecycle, status, priority, category, tags,
            estimated_minutes, actual_seconds, scheduled_date, original_date,
            scheduled_start, scheduled_end, is_top_three, recurrence_rule,
            recurrence_template_id, google_event_id, completed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            task.id,
            task.title,
            task.notes,
            task.lifecycle,
            task.status,
            task.priority,
            task.category,
            JSON.stringify(task.tags),
            task.estimatedMinutes,
            task.actualSeconds,
            task.scheduledDate,
            task.originalDate,
            task.scheduledStart,
            task.scheduledEnd,
            task.isTopThree ? 1 : 0,
            task.recurrenceRule,
            task.recurrenceTemplateId,
            task.googleEventId,
            task.completedAt,
            task.createdAt,
            task.updatedAt,
          ],
        );
        for (const sub of task.subtasks) {
          this.db.run(
            `INSERT OR REPLACE INTO subtasks (id, task_id, title, completed, sort_order)
             VALUES (?, ?, ?, ?, ?)`,
            [sub.id, sub.taskId, sub.title, sub.completed ? 1 : 0, sub.sortOrder],
          );
        }
      }
    }

    for (const tpl of snapshot.recurringTemplates) {
      this.db.run(
        `INSERT OR IGNORE INTO recurring_templates (
          id, title, notes, priority, category, tags, estimated_minutes,
          scheduled_start, scheduled_end, cadence, days_of_week, active, streak, last_completed_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tpl.id,
          tpl.title,
          tpl.notes,
          tpl.priority,
          tpl.category,
          JSON.stringify(tpl.tags),
          tpl.estimatedMinutes,
          tpl.scheduledStart,
          tpl.scheduledEnd,
          tpl.cadence,
          JSON.stringify(tpl.daysOfWeek),
          tpl.active ? 1 : 0,
          tpl.streak,
          tpl.lastCompletedDate,
          tpl.createdAt,
        ],
      );
    }

    for (const s of snapshot.focusSessions) {
      this.db.run(
        `INSERT OR IGNORE INTO focus_sessions (
          id, task_id, task_title, mode, duration_seconds, date, started_at, ended_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.id, s.taskId, s.taskTitle, s.mode, s.durationSeconds, s.date, s.startedAt, s.endedAt],
      );
    }
  }
}
