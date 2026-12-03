import { safeStorage } from 'electron';
import { GoogleGenAI, Type, FunctionDeclaration, Content } from '@google/genai';
import { getLocalDateString, TaskRepository } from '../db/task-repository';
import {
  computeFreeSlots,
  computeScheduledEnd,
  enumerateDateRange,
  findScheduleConflicts,
} from './schedule-utils';
import {
  GeminiActionSummary,
  GeminiChatResponse,
  RecurrenceCadence,
  Task,
  TaskLifecycle,
  TaskPriority,
  TaskStatus,
} from '../types';

const GEMINI_KEY_STORAGE = 'gemini_api_key_v1';
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const CALENDAR_SYNC_COOLDOWN_MS = 120_000;
const MAX_TOOL_STEPS = 8;
const MAX_NETWORK_RETRIES = 2;

function isTransientNetworkError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('enotfound') ||
    lower.includes('socket') ||
    lower.includes('network') ||
    lower.includes('503') ||
    lower.includes('unavailable')
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const cause =
    err instanceof Error && 'cause' in err && err.cause
      ? err.cause instanceof Error
        ? err.cause.message || (err.cause as { code?: string }).code || ''
        : String(err.cause)
      : '';
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // not raw JSON
  }
  if (cause && !raw.includes(cause)) {
    return `${raw} (${cause})`;
  }
  return raw || 'Gemini request failed.';
}

function normalizeOptionalTime(raw: unknown): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const s = String(raw).trim();
  if (!s) {
    return null;
  }
  const lower = s.toLowerCase();
  if (lower === 'null' || lower === 'none' || lower === 'clear' || lower === 'untimed') {
    return null;
  }
  return s;
}

function buildUpdateActionDetail(
  existing: Task,
  updated: Task,
  args: Record<string, unknown>,
): string {
  const parts: string[] = [];
  if (args.scheduledDate && updated.scheduledDate !== existing.scheduledDate) {
    parts.push(updated.scheduledDate);
  }
  if (args.scheduledStart !== undefined || args.scheduledEnd !== undefined) {
    if (!updated.scheduledStart) {
      if (existing.scheduledStart) {
        parts.push('Untimed');
      }
    } else if (
      updated.scheduledStart !== existing.scheduledStart ||
      updated.scheduledEnd !== existing.scheduledEnd
    ) {
      parts.push(
        updated.scheduledEnd
          ? `${updated.scheduledStart}–${updated.scheduledEnd}`
          : updated.scheduledStart,
      );
    }
  }
  if (args.status && updated.status !== existing.status) {
    const statusLabels: Record<TaskStatus, string> = {
      pending: 'Reopened',
      in_progress: 'In Progress',
      completed: 'Completed',
      sidelined: 'Sidelined',
      cancelled: 'Cancelled',
      expired: 'Expired',
    };
    parts.push(statusLabels[updated.status] ?? updated.status);
  }
  if (args.priority && updated.priority !== existing.priority) {
    parts.push(`P${updated.priority}`);
  }
  if (args.lifecycle && updated.lifecycle !== existing.lifecycle) {
    parts.push(updated.lifecycle.replace('_', '-'));
  }
  if (args.estimatedMinutes && updated.estimatedMinutes !== existing.estimatedMinutes) {
    parts.push(`${updated.estimatedMinutes}m`);
  }
  if (args.notes !== undefined && updated.notes !== existing.notes) {
    parts.push('Notes updated');
  }
  if (parts.length === 0) {
    if (updated.scheduledStart) {
      parts.push(
        `${updated.scheduledDate} · ${updated.scheduledStart}${updated.scheduledEnd ? `–${updated.scheduledEnd}` : ''}`,
      );
    } else {
      parts.push(`${updated.scheduledDate} · Untimed`);
    }
  }
  return parts.join(' · ');
}

function deduplicateActions(actions: GeminiActionSummary[]): GeminiActionSummary[] {
  const byKey = new Map<string, GeminiActionSummary>();
  for (const act of actions) {
    const key = act.taskId ? `task:${act.taskId}` : `${act.type}:${act.title.toLowerCase()}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...act });
      continue;
    }
    const mergedType =
      prev.type === 'created_task' || prev.type === 'created_recurring'
        ? prev.type
        : act.type === 'completed_task'
          ? 'completed_task'
          : act.type;
    const segments = [
      ...(prev.detail ? prev.detail.split(' · ') : []),
      ...(act.detail ? act.detail.split(' · ') : []),
    ].filter((seg, idx, arr) => seg && arr.indexOf(seg) === idx);
    byKey.set(key, {
      ...prev,
      type: mergedType,
      title: act.title || prev.title,
      detail: segments.length > 0 ? segments.join(' · ') : undefined,
    });
  }
  return Array.from(byKey.values());
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'create_task',
    description:
      'Create a new task in FocusFlow. Use lifecycle="day_bound" for tasks that only apply today and expire at midnight, "carry_over" for persistent tasks that continue tomorrow if unfinished, or "recurring" for daily/weekday/weekly habits.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear, concise task title' },
        lifecycle: {
          type: Type.STRING,
          description: 'One of: day_bound, carry_over, recurring',
        },
        priority: {
          type: Type.NUMBER,
          description: '1 (Urgent), 2 (High), 3 (Medium), 4 (Low)',
        },
        estimatedMinutes: {
          type: Type.NUMBER,
          description: 'Estimated focus duration in minutes (default 30)',
        },
        scheduledDate: {
          type: Type.STRING,
          description: 'YYYY-MM-DD date (defaults to today)',
        },
        scheduledStart: {
          type: Type.STRING,
          description: 'Optional HH:MM 24h start time for time-blocking',
        },
        scheduledEnd: {
          type: Type.STRING,
          description: 'Optional HH:MM 24h end time',
        },
        category: { type: Type.STRING, description: 'Category such as Work, Deep Work, Personal' },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional lowercase tags',
        },
        isTopThree: {
          type: Type.BOOLEAN,
          description: 'Whether to pin to Top 3 Must-Dos',
        },
        recurrenceRule: {
          type: Type.STRING,
          description: 'If lifecycle is recurring: daily, weekdays, or weekly',
        },
        notes: { type: Type.STRING, description: 'Optional extra notes or context' },
        allowOverlap: {
          type: Type.BOOLEAN,
          description: 'Set true only if the user explicitly wants to double-book over an existing event',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks_and_schedule',
    description:
      'List all tasks, synced Google Calendar events, and pre-computed freeSlots for a specific date (YYYY-MM-DD).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'YYYY-MM-DD date (defaults to today)' },
        workDayStart: { type: Type.STRING, description: 'Optional HH:MM day start (default 09:00)' },
        workDayEnd: { type: Type.STRING, description: 'Optional HH:MM day end (default 18:00)' },
      },
    },
  },
  {
    name: 'list_schedule_range',
    description:
      'List tasks, synced Google Calendar events, and pre-computed freeSlots across a multi-day date range (up to 14 days) in a single call.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        startDate: { type: Type.STRING, description: 'Inclusive start YYYY-MM-DD' },
        endDate: { type: Type.STRING, description: 'Inclusive end YYYY-MM-DD (max 14 days)' },
        workDayStart: { type: Type.STRING, description: 'Optional HH:MM day start (default 09:00)' },
        workDayEnd: { type: Type.STRING, description: 'Optional HH:MM day end (default 18:00)' },
      },
      required: ['startDate', 'endDate'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark an existing task as completed by its taskId or by matching title text.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING, description: 'Task UUID if known' },
        titleMatch: { type: Type.STRING, description: 'Substring of the task title if ID unknown' },
      },
    },
  },
  {
    name: 'update_task',
    description:
      'Update an existing task schedule, lifecycle, status, priority, notes, or title. Automatically checks for conflicts and updates scheduledEnd when scheduledStart or estimatedMinutes changes. To clear a time slot and make a task untimed, pass scheduledStart="" (empty string) or "none".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING, description: 'Task UUID' },
        title: { type: Type.STRING },
        notes: { type: Type.STRING, description: 'Optional updated task notes' },
        status: {
          type: Type.STRING,
          description:
            'pending, in_progress, completed, sidelined, or cancelled (use pending to reopen a missed/completed/cancelled/sidelined task)',
        },
        lifecycle: { type: Type.STRING, description: 'day_bound, carry_over, or recurring' },
        priority: { type: Type.NUMBER },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        scheduledStart: {
          type: Type.STRING,
          description: 'HH:MM 24h start time, or "" / "none" to clear the time slot and make the task untimed',
        },
        scheduledEnd: {
          type: Type.STRING,
          description: 'Optional HH:MM 24h end time, or "" / "none" to clear',
        },
        estimatedMinutes: { type: Type.NUMBER },
        isTopThree: { type: Type.BOOLEAN },
        allowOverlap: {
          type: Type.BOOLEAN,
          description: 'Set true only if the user explicitly wants to double-book',
        },
      },
      required: ['taskId'],
    },
  },
];

export class GeminiAssistantService {
  private lastCalendarSyncAt = 0;

  constructor(
    private readonly repo: TaskRepository,
    private readonly onDataChanged: () => void,
    private readonly syncCalendar?: (date: string) => Promise<void>,
  ) {}

  public saveApiKey(apiKey: string): boolean {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      this.clearApiKey();
      return false;
    }
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(trimmed).toString('base64');
      this.repo.setRawSetting(GEMINI_KEY_STORAGE, `enc:${encrypted}`);
    } else {
      this.repo.setRawSetting(GEMINI_KEY_STORAGE, `plain:${trimmed}`);
    }
    this.repo.updateSettings({ geminiConfigured: true });
    return true;
  }

  public clearApiKey(): void {
    this.repo.deleteRawSetting(GEMINI_KEY_STORAGE);
    this.repo.updateSettings({ geminiConfigured: false });
  }

  public hasApiKey(): boolean {
    return Boolean(this.getApiKey());
  }

  public getApiKey(): string | null {
    return this.loadApiKey();
  }

  private loadApiKey(): string | null {
    const stored = this.repo.getRawSetting(GEMINI_KEY_STORAGE);
    if (!stored) {
      return process.env.GEMINI_API_KEY ?? null;
    }
    try {
      if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
      }
      if (stored.startsWith('plain:')) {
        return stored.slice(6);
      }
      return stored;
    } catch {
      return null;
    }
  }

  public async chat(
    message: string,
    history: { role: 'user' | 'assistant'; text: string }[],
    todayDate: string = getLocalDateString(),
  ): Promise<GeminiChatResponse> {
    const apiKey = this.loadApiKey();
    if (!apiKey) {
      return {
        reply: '',
        actions: [],
        error:
          'Gemini API key is not configured. Add your free key from Google AI Studio in Settings → Gemini AI.',
      };
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const actions: GeminiActionSummary[] = [];

      const systemInstruction = [
        `You are FocusFlow AI, a sharp executive productivity assistant embedded in the user's desktop & mobile task manager.`,
        `Today's date is ${todayDate}.`,
        `You have direct tools to inspect schedules (single day or multi-day ranges), create tasks, complete tasks, and reschedule tasks.`,
        `Task lifecycles:`,
        `- "day_bound": strictly for today (expires at midnight if undone).`,
        `- "carry_over": persistent tasks that roll over to tomorrow until completed.`,
        `- "recurring": daily/weekday/weekly habits that spawn fresh every cycle.`,
        `Scheduling rules:`,
        `- Whenever the user asks to schedule around their calendar, find free slots, or time-block across one or more days, ALWAYS call list_tasks_and_schedule or list_schedule_range FIRST before creating or moving tasks.`,
        `- Distinguish FIXED commitments (calendarEvents and tasks with isFixed:true) from FLEXIBLE tasks (tasks with isFixed:false). Never suggest moving a fixed Google Calendar class, interview, or standup.`,
        `- If the user asks to fit a call or task into a window that is blocked by a flexible task (isFixed:false), proactively recommend moving that flexible task to another free slot so the requested window opens up, and ask for confirmation before moving existing tasks unless the user already asked you to reschedule them.`,
        `- If create_task or update_task returns conflict:true, pick a non-overlapping window from the returned freeSlots (or suggest moving a flexible blocker) instead of double-booking, unless the user explicitly requested an overlap.`,
        `- Make each task update in a SINGLE update_task call with all changed fields at once (avoid calling update_task twice on the same task).`,
        `- For unscheduled tasks (no time requested), call create_task immediately without unnecessary clarifying questions. Be concise and actionable.`,
      ].join('\n');

      const contents: Content[] = [
        ...history.slice(-10).map((msg) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.text }],
        })),
        { role: 'user', parts: [{ text: message }] },
      ];

      let finalReply = '';
      let activeModelIdx = 0;

      for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
        let response;
        let networkAttempt = 0;
        while (activeModelIdx < GEMINI_MODELS.length) {
          try {
            response = await ai.models.generateContent({
              model: GEMINI_MODELS[activeModelIdx],
              contents,
              config: {
                systemInstruction,
                tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
                temperature: 0.3,
              },
            });
            break;
          } catch (modelErr) {
            const formatted = formatGeminiError(modelErr);
            const msg = formatted.toLowerCase();
            if (isTransientNetworkError(msg) && networkAttempt < MAX_NETWORK_RETRIES) {
              networkAttempt += 1;
              await delay(800 * networkAttempt);
              continue;
            }
            if (
              (msg.includes('404') ||
                msg.includes('not_found') ||
                msg.includes('not found') ||
                msg.includes('no longer available') ||
                msg.includes('not supported')) &&
              activeModelIdx < GEMINI_MODELS.length - 1
            ) {
              activeModelIdx += 1;
              continue;
            }
            throw modelErr;
          }
        }
        if (!response) {
          throw new Error('No compatible Gemini model responded.');
        }

        const functionCalls = response.functionCalls;
        if (!functionCalls || functionCalls.length === 0) {
          finalReply = response.text ?? 'Done!';
          break;
        }

        // Append model's function call turn
        const modelParts = response.candidates?.[0]?.content?.parts ?? [];
        contents.push({ role: 'model', parts: modelParts });

        // Execute each tool call locally against SQLite (with throttled live calendar refresh)
        const responseParts = await Promise.all(
          functionCalls.map(async (call) => {
            const result = await this.executeTool(
              call.name ?? '',
              (call.args ?? {}) as Record<string, unknown>,
              todayDate,
              actions,
            );
            return {
              functionResponse: {
                name: call.name ?? 'unknown',
                response: { result },
              },
            };
          }),
        );

        contents.push({ role: 'user', parts: responseParts });
      }

      if (actions.length > 0) {
        this.onDataChanged();
      }

      return {
        reply: finalReply || 'Updated your tasks.',
        actions: deduplicateActions(actions),
      };
    } catch (err) {
      return {
        reply: '',
        actions: [],
        error: formatGeminiError(err),
      };
    }
  }

  public async transcribeAudio(
    audioBase64: string,
    mimeType: string,
  ): Promise<{ text: string; error?: string }> {
    const apiKey = this.loadApiKey();
    if (!apiKey) {
      return {
        text: '',
        error: 'Gemini API key is not configured. Add it in Settings → Gemini AI.',
      };
    }
    try {
      const ai = new GoogleGenAI({ apiKey });
      let activeModelIdx = 0;
      while (activeModelIdx < GEMINI_MODELS.length) {
        try {
          const response = await ai.models.generateContent({
            model: GEMINI_MODELS[activeModelIdx],
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: mimeType || 'audio/webm',
                      data: audioBase64,
                    },
                  },
                  {
                    text: 'Transcribe the spoken audio accurately into clean plain text suitable as a task or scheduling prompt. Output ONLY the transcription with no extra commentary or quotes.',
                  },
                ],
              },
            ],
            config: { temperature: 0.1 },
          });
          return { text: (response.text ?? '').trim() };
        } catch (err) {
          const msg = formatGeminiError(err).toLowerCase();
          if (
            (msg.includes('404') ||
              msg.includes('not_found') ||
              msg.includes('not found') ||
              msg.includes('no longer available') ||
              msg.includes('not supported')) &&
            activeModelIdx < GEMINI_MODELS.length - 1
          ) {
            activeModelIdx += 1;
            continue;
          }
          throw err;
        }
      }
      return { text: '', error: 'No compatible Gemini model responded.' };
    } catch (err) {
      return { text: '', error: formatGeminiError(err) };
    }
  }

  private async maybeRefreshCalendar(date: string): Promise<void> {
    if (!this.syncCalendar) {
      return;
    }
    const now = Date.now();
    if (now - this.lastCalendarSyncAt < CALENDAR_SYNC_COOLDOWN_MS) {
      return;
    }
    this.lastCalendarSyncAt = now;
    try {
      await this.syncCalendar(date);
    } catch {
      // Offline or calendar disconnected; fall back cleanly to local cached events
    }
  }

  private buildDaySchedule(date: string, workDayStart?: string, workDayEnd?: string) {
    const tasks = this.repo.getTasksForDate(date);
    const events = this.repo.getCalendarEventsForDate(date);
    const freeSlots = computeFreeSlots(tasks, events, workDayStart, workDayEnd);
    return {
      date,
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        lifecycle: t.lifecycle,
        priority: t.priority,
        estimatedMinutes: t.estimatedMinutes,
        scheduledStart: t.scheduledStart,
        scheduledEnd: computeScheduledEnd(t.scheduledStart, t.estimatedMinutes, t.scheduledEnd),
        isTopThree: t.isTopThree,
        isFixed: Boolean(t.googleEventId),
        notes: t.notes || undefined,
      })),
      calendarEvents: events.map((e) => ({
        title: e.title,
        startIso: e.startIso,
        endIso: e.endIso,
        allDay: e.allDay,
      })),
      freeSlots,
    };
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
    todayDate: string,
    actions: GeminiActionSummary[],
  ): Promise<unknown> {
    switch (name) {
      case 'create_task': {
        const lifecycle = (args.lifecycle as TaskLifecycle) || 'day_bound';
        const priority = ([1, 2, 3, 4].includes(Number(args.priority))
          ? Number(args.priority)
          : 2) as TaskPriority;
        const estimatedMinutes = Number(args.estimatedMinutes) || 30;
        const scheduledDate = (args.scheduledDate as string) || todayDate;
        const scheduledStart = (args.scheduledStart as string) || null;
        const scheduledEnd = computeScheduledEnd(
          scheduledStart,
          estimatedMinutes,
          (args.scheduledEnd as string) || null,
        );
        const allowOverlap = Boolean(args.allowOverlap);

        if (scheduledStart && scheduledEnd && !allowOverlap) {
          await this.maybeRefreshCalendar(scheduledDate);
          const dayTasks = this.repo.getTasksForDate(scheduledDate);
          const dayEvents = this.repo.getCalendarEventsForDate(scheduledDate);
          const conflicts = findScheduleConflicts(scheduledStart, scheduledEnd, dayTasks, dayEvents);
          if (conflicts.length > 0) {
            return {
              ok: false,
              conflict: true,
              requestedSlot: { date: scheduledDate, start: scheduledStart, end: scheduledEnd },
              conflicts,
              freeSlots: computeFreeSlots(dayTasks, dayEvents),
              message:
                'Time slot conflicts with existing schedule. Pick one of freeSlots or set allowOverlap=true.',
            };
          }
        }

        const task = this.repo.createTask({
          title: String(args.title ?? 'Untitled task'),
          lifecycle,
          priority,
          estimatedMinutes,
          scheduledDate,
          scheduledStart,
          scheduledEnd,
          category: (args.category as string) || 'Work',
          tags: Array.isArray(args.tags) ? args.tags.map(String) : [],
          isTopThree: Boolean(args.isTopThree),
          recurrenceRule: (args.recurrenceRule as RecurrenceCadence) || null,
          notes: (args.notes as string) || '',
        });
        actions.push({
          type: lifecycle === 'recurring' ? 'created_recurring' : 'created_task',
          title: task.title,
          taskId: task.id,
          detail: `${task.lifecycle.replace('_', '-')} · P${task.priority} · ${task.estimatedMinutes}m`,
        });
        return { ok: true, task };
      }

      case 'list_tasks_and_schedule': {
        const date = (args.date as string) || todayDate;
        await this.maybeRefreshCalendar(date);
        return this.buildDaySchedule(
          date,
          args.workDayStart as string | undefined,
          args.workDayEnd as string | undefined,
        );
      }

      case 'list_schedule_range': {
        const startDate = (args.startDate as string) || todayDate;
        const endDate = (args.endDate as string) || startDate;
        const dates = enumerateDateRange(startDate, endDate, 14);
        if (dates.length === 0) {
          return { ok: false, error: 'Invalid date range. Use YYYY-MM-DD with endDate >= startDate.' };
        }
        await this.maybeRefreshCalendar(dates[0]);
        const days = dates.map((d) =>
          this.buildDaySchedule(
            d,
            args.workDayStart as string | undefined,
            args.workDayEnd as string | undefined,
          ),
        );
        return { startDate: dates[0], endDate: dates[dates.length - 1], days };
      }

      case 'complete_task': {
        let targetId = args.taskId as string | undefined;
        if (!targetId && args.titleMatch) {
          const query = String(args.titleMatch).toLowerCase();
          const match = this.repo
            .getTasksForDate(todayDate)
            .find((t) => t.title.toLowerCase().includes(query));
          targetId = match?.id;
        }
        if (!targetId) {
          return { ok: false, error: 'Task not found' };
        }
        const updated = this.repo.updateTask(targetId, { status: 'completed' });
        actions.push({
          type: 'completed_task',
          title: updated.title,
          taskId: updated.id,
        });
        return { ok: true, task: updated };
      }

      case 'update_task': {
        const taskId = String(args.taskId ?? '');
        const existing = this.repo.getTaskById(taskId);
        if (!existing) {
          return { ok: false, error: 'Task not found' };
        }

        const nextDate = args.scheduledDate ? String(args.scheduledDate) : existing.scheduledDate;
        const nextStart =
          args.scheduledStart !== undefined
            ? normalizeOptionalTime(args.scheduledStart)
            : existing.scheduledStart;
        const nextMinutes = args.estimatedMinutes
          ? Number(args.estimatedMinutes)
          : existing.estimatedMinutes;
        const explicitEnd =
          nextStart === null
            ? null
            : args.scheduledEnd !== undefined
              ? normalizeOptionalTime(args.scheduledEnd)
              : args.scheduledStart !== undefined || args.estimatedMinutes !== undefined
                ? null
                : existing.scheduledEnd;
        const nextEnd = nextStart ? computeScheduledEnd(nextStart, nextMinutes, explicitEnd) : null;
        const allowOverlap = Boolean(args.allowOverlap);

        if (nextStart && nextEnd && !allowOverlap) {
          await this.maybeRefreshCalendar(nextDate);
          const dayTasks = this.repo.getTasksForDate(nextDate);
          const dayEvents = this.repo.getCalendarEventsForDate(nextDate);
          const conflicts = findScheduleConflicts(nextStart, nextEnd, dayTasks, dayEvents, taskId);
          if (conflicts.length > 0) {
            return {
              ok: false,
              conflict: true,
              requestedSlot: { date: nextDate, start: nextStart, end: nextEnd },
              conflicts,
              freeSlots: computeFreeSlots(dayTasks, dayEvents),
              message:
                'Rescheduled time conflicts with existing schedule. Pick one of freeSlots or set allowOverlap=true.',
            };
          }
        }

        const allowedStatuses: TaskStatus[] = [
          'pending',
          'in_progress',
          'completed',
          'sidelined',
          'cancelled',
        ];
        const nextStatus =
          typeof args.status === 'string' && allowedStatuses.includes(args.status as TaskStatus)
            ? (args.status as TaskStatus)
            : undefined;

        const updated = this.repo.updateTask(taskId, {
          title: args.title ? String(args.title) : undefined,
          notes: args.notes !== undefined ? String(args.notes) : undefined,
          status: nextStatus,
          lifecycle: args.lifecycle as TaskLifecycle | undefined,
          priority: args.priority ? (Number(args.priority) as TaskPriority) : undefined,
          scheduledDate: args.scheduledDate ? String(args.scheduledDate) : undefined,
          scheduledStart: args.scheduledStart !== undefined ? nextStart : undefined,
          scheduledEnd:
            args.scheduledEnd !== undefined ||
            args.scheduledStart !== undefined ||
            args.estimatedMinutes !== undefined
              ? nextEnd
              : undefined,
          estimatedMinutes: args.estimatedMinutes ? Number(args.estimatedMinutes) : undefined,
          isTopThree: args.isTopThree !== undefined ? Boolean(args.isTopThree) : undefined,
        });
        actions.push({
          type: 'updated_task',
          title: updated.title,
          taskId: updated.id,
          detail: buildUpdateActionDetail(existing, updated, args),
        });
        return { ok: true, task: updated };
      }

      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  }
}
