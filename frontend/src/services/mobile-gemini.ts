import { Content, FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';
import {
  DesktopApi,
  GeminiActionSummary,
  GeminiChatResponse,
  RecurrenceCadence,
  Task,
  TaskLifecycle,
  TaskPriority,
  TaskStatus,
} from 'shared/types';
import { getTodayDateString } from 'utils/task-parser';
import {
  computeFreeSlots,
  computeScheduledEnd,
  enumerateDateRange,
  findScheduleConflicts,
} from 'utils/schedule-utils';

const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const MAX_TOOL_STEPS = 8;
const MAX_NETWORK_RETRIES = 2;

function isTransientNetworkError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('fetch failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('enotfound') ||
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
    // not JSON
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
  existing: Task | undefined,
  updated: Task,
  args: Record<string, unknown>,
): string {
  const parts: string[] = [];
  if (args.scheduledDate && (!existing || updated.scheduledDate !== existing.scheduledDate)) {
    parts.push(updated.scheduledDate);
  }
  if (args.scheduledStart !== undefined || args.scheduledEnd !== undefined) {
    if (!updated.scheduledStart) {
      if (!existing || existing.scheduledStart) {
        parts.push('Untimed');
      }
    } else if (
      !existing ||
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
  if (args.status && (!existing || updated.status !== existing.status)) {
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
  if (args.priority && (!existing || updated.priority !== existing.priority)) {
    parts.push(`P${updated.priority}`);
  }
  if (args.lifecycle && (!existing || updated.lifecycle !== existing.lifecycle)) {
    parts.push(updated.lifecycle.replace('_', '-'));
  }
  if (args.estimatedMinutes && (!existing || updated.estimatedMinutes !== existing.estimatedMinutes)) {
    parts.push(`${updated.estimatedMinutes}m`);
  }
  if (args.notes !== undefined && (!existing || updated.notes !== existing.notes)) {
    parts.push('Notes updated');
  }
  if (parts.length === 0) {
    parts.push(
      updated.scheduledStart
        ? `${updated.scheduledDate} · ${updated.scheduledStart}${updated.scheduledEnd ? `–${updated.scheduledEnd}` : ''}`
        : `${updated.scheduledDate} · Untimed`,
    );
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
      'Create a new task in FocusFlow. Use lifecycle="day_bound" for tasks that only apply today, "carry_over" for persistent tasks that continue tomorrow if unfinished, or "recurring" for daily/weekday/weekly habits.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear, concise task title' },
        lifecycle: { type: Type.STRING, description: 'day_bound, carry_over, or recurring' },
        priority: { type: Type.NUMBER, description: '1 (Urgent), 2 (High), 3 (Medium), 4 (Low)' },
        estimatedMinutes: { type: Type.NUMBER, description: 'Estimated minutes (default 30)' },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD date (defaults to today)' },
        scheduledStart: { type: Type.STRING, description: 'Optional HH:MM 24h start time' },
        scheduledEnd: { type: Type.STRING, description: 'Optional HH:MM 24h end time' },
        category: { type: Type.STRING, description: 'Category such as Work, Personal' },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        isTopThree: { type: Type.BOOLEAN },
        recurrenceRule: { type: Type.STRING, description: 'daily, weekdays, or weekly' },
        notes: { type: Type.STRING },
        allowOverlap: {
          type: Type.BOOLEAN,
          description: 'Set true only if user explicitly requests double-booking',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks_and_schedule',
    description: 'List tasks, calendar events, and freeSlots for a specific YYYY-MM-DD date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'YYYY-MM-DD date' },
        workDayStart: { type: Type.STRING, description: 'Optional HH:MM day start (default 09:00)' },
        workDayEnd: { type: Type.STRING, description: 'Optional HH:MM day end (default 18:00)' },
      },
    },
  },
  {
    name: 'list_schedule_range',
    description:
      'List tasks, calendar events, and pre-computed freeSlots across a date range (up to 14 days).',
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
    description: 'Mark a task complete by taskId or title substring.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING },
        titleMatch: { type: Type.STRING },
      },
    },
  },
  {
    name: 'update_task',
    description:
      'Update an existing task schedule, priority, status, notes, lifecycle, or title. Checks conflicts and keeps scheduledEnd accurate. Pass scheduledStart="" or "none" to clear the time slot and make the task untimed.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING },
        title: { type: Type.STRING },
        notes: { type: Type.STRING },
        status: {
          type: Type.STRING,
          description: 'pending, in_progress, completed, sidelined, or cancelled',
        },
        lifecycle: { type: Type.STRING },
        priority: { type: Type.NUMBER },
        scheduledDate: { type: Type.STRING },
        scheduledStart: {
          type: Type.STRING,
          description: 'HH:MM 24h start time, or "" / "none" to clear time and make untimed',
        },
        scheduledEnd: {
          type: Type.STRING,
          description: 'Optional HH:MM 24h end time, or "" / "none" to clear',
        },
        estimatedMinutes: { type: Type.NUMBER },
        isTopThree: { type: Type.BOOLEAN },
        allowOverlap: { type: Type.BOOLEAN },
      },
      required: ['taskId'],
    },
  },
];

async function buildMobileDaySchedule(
  api: DesktopApi,
  date: string,
  workDayStart?: string,
  workDayEnd?: string,
) {
  const [tasks, events] = await Promise.all([
    api.getTasksForDate(date),
    api.getCalendarEventsForDate(date),
  ]);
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

export async function runMobileGeminiChat(
  apiKey: string,
  api: DesktopApi,
  message: string,
  history: { role: 'user' | 'assistant'; text: string }[],
  todayDate: string = getTodayDateString(),
): Promise<GeminiChatResponse> {
  try {
    const ai = new GoogleGenAI({ apiKey });
    const actions: GeminiActionSummary[] = [];

    const systemInstruction = [
      `You are FocusFlow AI, a sharp executive productivity assistant.`,
      `Today's date is ${todayDate}.`,
      `Lifecycles: day_bound (today only), carry_over (rolls over until done), recurring (daily/weekdays/weekly).`,
      `Scheduling rules: ALWAYS call list_tasks_and_schedule or list_schedule_range FIRST before time-blocking or finding free slots. Distinguish FIXED commitments (calendarEvents and tasks with isFixed:true) from FLEXIBLE tasks (isFixed:false); never suggest moving fixed classes/interviews. If a requested window is blocked by a flexible task, proactively suggest moving it to another free slot and ask before moving unless requested. Make all updates to a task in a SINGLE update_task call. For unscheduled tasks, call create_task immediately. Be concise.`,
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
          const msg = formatGeminiError(modelErr).toLowerCase();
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

      const modelParts = response.candidates?.[0]?.content?.parts ?? [];
      contents.push({ role: 'model', parts: modelParts });

      const responseParts = await Promise.all(
        functionCalls.map(async (call) => {
          const args = (call.args ?? {}) as Record<string, unknown>;
          let result: unknown = { ok: false };

          if (call.name === 'create_task') {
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
              const [dayTasks, dayEvents] = await Promise.all([
                api.getTasksForDate(scheduledDate),
                api.getCalendarEventsForDate(scheduledDate),
              ]);
              const conflicts = findScheduleConflicts(
                scheduledStart,
                scheduledEnd,
                dayTasks,
                dayEvents,
              );
              if (conflicts.length > 0) {
                result = {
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

            if (!(result as { conflict?: boolean }).conflict) {
              const task = await api.createTask({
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
              result = { ok: true, task };
            }
          } else if (call.name === 'list_tasks_and_schedule') {
            const d = (args.date as string) || todayDate;
            result = await buildMobileDaySchedule(
              api,
              d,
              args.workDayStart as string | undefined,
              args.workDayEnd as string | undefined,
            );
          } else if (call.name === 'list_schedule_range') {
            const startDate = (args.startDate as string) || todayDate;
            const endDate = (args.endDate as string) || startDate;
            const dates = enumerateDateRange(startDate, endDate, 14);
            if (dates.length === 0) {
              result = {
                ok: false,
                error: 'Invalid date range. Use YYYY-MM-DD with endDate >= startDate.',
              };
            } else {
              const days = await Promise.all(
                dates.map((d) =>
                  buildMobileDaySchedule(
                    api,
                    d,
                    args.workDayStart as string | undefined,
                    args.workDayEnd as string | undefined,
                  ),
                ),
              );
              result = { startDate: dates[0], endDate: dates[dates.length - 1], days };
            }
          } else if (call.name === 'complete_task') {
            let targetId = args.taskId as string | undefined;
            if (!targetId && args.titleMatch) {
              const q = String(args.titleMatch).toLowerCase();
              const list = await api.getTasksForDate(todayDate);
              targetId = list.find((t) => t.title.toLowerCase().includes(q))?.id;
            }
            if (targetId) {
              const updated = await api.updateTask(targetId, { status: 'completed' });
              actions.push({ type: 'completed_task', title: updated.title, taskId: updated.id });
              result = { ok: true, task: updated };
            }
          } else if (call.name === 'update_task') {
            const taskId = String(args.taskId ?? '');
            const targetDate = (args.scheduledDate as string) || todayDate;
            const [dayTasks, dayEvents] = await Promise.all([
              api.getTasksForDate(targetDate),
              api.getCalendarEventsForDate(targetDate),
            ]);
            const existing = dayTasks.find((t) => t.id === taskId);
            const nextStart =
              args.scheduledStart !== undefined
                ? normalizeOptionalTime(args.scheduledStart)
                : (existing?.scheduledStart ?? null);
            const nextMinutes = args.estimatedMinutes
              ? Number(args.estimatedMinutes)
              : (existing?.estimatedMinutes ?? 30);
            const explicitEnd =
              nextStart === null
                ? null
                : args.scheduledEnd !== undefined
                  ? normalizeOptionalTime(args.scheduledEnd)
                  : args.scheduledStart !== undefined || args.estimatedMinutes !== undefined
                    ? null
                    : (existing?.scheduledEnd ?? null);
            const nextEnd = nextStart
              ? computeScheduledEnd(nextStart, nextMinutes, explicitEnd)
              : null;
            const allowOverlap = Boolean(args.allowOverlap);

            if (nextStart && nextEnd && !allowOverlap) {
              const conflicts = findScheduleConflicts(
                nextStart,
                nextEnd,
                dayTasks,
                dayEvents,
                taskId,
              );
              if (conflicts.length > 0) {
                result = {
                  ok: false,
                  conflict: true,
                  requestedSlot: { date: targetDate, start: nextStart, end: nextEnd },
                  conflicts,
                  freeSlots: computeFreeSlots(dayTasks, dayEvents),
                  message:
                    'Rescheduled time conflicts with existing schedule. Pick one of freeSlots or set allowOverlap=true.',
                };
              }
            }

            if (!(result as { conflict?: boolean }).conflict) {
              const allowedStatuses: TaskStatus[] = [
                'pending',
                'in_progress',
                'completed',
                'sidelined',
                'cancelled',
              ];
              const nextStatus =
                typeof args.status === 'string' &&
                allowedStatuses.includes(args.status as TaskStatus)
                  ? (args.status as TaskStatus)
                  : undefined;
              const updated = await api.updateTask(taskId, {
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
                estimatedMinutes: args.estimatedMinutes
                  ? Number(args.estimatedMinutes)
                  : undefined,
                isTopThree: args.isTopThree !== undefined ? Boolean(args.isTopThree) : undefined,
              });
              actions.push({
                type: 'updated_task',
                title: updated.title,
                taskId: updated.id,
                detail: buildUpdateActionDetail(existing, updated, args),
              });
              result = { ok: true, task: updated };
            }
          }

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

    return { reply: finalReply || 'Updated your tasks.', actions: deduplicateActions(actions) };
  } catch (err) {
    return {
      reply: '',
      actions: [],
      error: formatGeminiError(err),
    };
  }
}

export async function transcribeAudioWithGemini(
  apiKey: string,
  audioBase64: string,
  mimeType: string,
): Promise<{ text: string; error?: string }> {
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
