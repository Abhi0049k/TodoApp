import { safeStorage } from 'electron';
import { GoogleGenAI, Type, FunctionDeclaration, Content } from '@google/genai';
import { getLocalDateString, TaskRepository } from '../db/task-repository';
import {
  GeminiActionSummary,
  GeminiChatResponse,
  RecurrenceCadence,
  TaskLifecycle,
  TaskPriority,
} from '../types';

const GEMINI_KEY_STORAGE = 'gemini_api_key_v1';
const GEMINI_MODEL = 'gemini-2.5-flash';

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
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks_and_schedule',
    description:
      'List all tasks and synced Google Calendar events for a specific date (YYYY-MM-DD) so you can inspect the user workload and plan their day.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'YYYY-MM-DD date (defaults to today)' },
      },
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
    description: 'Update an existing task schedule, lifecycle, priority, or title.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING, description: 'Task UUID' },
        title: { type: Type.STRING },
        lifecycle: { type: Type.STRING, description: 'day_bound, carry_over, or recurring' },
        priority: { type: Type.NUMBER },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        scheduledStart: { type: Type.STRING, description: 'HH:MM' },
        estimatedMinutes: { type: Type.NUMBER },
        isTopThree: { type: Type.BOOLEAN },
      },
      required: ['taskId'],
    },
  },
];

export class GeminiAssistantService {
  constructor(
    private readonly repo: TaskRepository,
    private readonly onDataChanged: () => void,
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
    return Boolean(this.loadApiKey());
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
        `You have direct tools to create tasks, list today's tasks & calendar events, complete tasks, and reschedule tasks.`,
        `Task lifecycles:`,
        `- "day_bound": strictly for today (expires at midnight if undone).`,
        `- "carry_over": persistent tasks that roll over to tomorrow until completed.`,
        `- "recurring": daily/weekday/weekly habits that spawn fresh every cycle.`,
        `When the user asks to add one or multiple tasks, call create_task immediately for each task without asking unnecessary clarifying questions. Be concise and actionable.`,
      ].join('\n');

      const contents: Content[] = [
        ...history.slice(-10).map((msg) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.text }],
        })),
        { role: 'user', parts: [{ text: message }] },
      ];

      let finalReply = '';
      for (let step = 0; step < 5; step += 1) {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            temperature: 0.3,
          },
        });

        const functionCalls = response.functionCalls;
        if (!functionCalls || functionCalls.length === 0) {
          finalReply = response.text ?? 'Done!';
          break;
        }

        // Append model's function call turn
        const modelParts = response.candidates?.[0]?.content?.parts ?? [];
        contents.push({ role: 'model', parts: modelParts });

        // Execute each tool call locally against SQLite
        const responseParts = functionCalls.map((call) => {
          const result = this.executeTool(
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
        });

        contents.push({ role: 'user', parts: responseParts });
      }

      if (actions.length > 0) {
        this.onDataChanged();
      }

      return {
        reply: finalReply || 'Updated your tasks.',
        actions,
      };
    } catch (err) {
      return {
        reply: '',
        actions: [],
        error: err instanceof Error ? err.message : 'Gemini request failed.',
      };
    }
  }

  private executeTool(
    name: string,
    args: Record<string, unknown>,
    todayDate: string,
    actions: GeminiActionSummary[],
  ): unknown {
    switch (name) {
      case 'create_task': {
        const lifecycle = (args.lifecycle as TaskLifecycle) || 'day_bound';
        const priority = ([1, 2, 3, 4].includes(Number(args.priority))
          ? Number(args.priority)
          : 2) as TaskPriority;
        const task = this.repo.createTask({
          title: String(args.title ?? 'Untitled task'),
          lifecycle,
          priority,
          estimatedMinutes: Number(args.estimatedMinutes) || 30,
          scheduledDate: (args.scheduledDate as string) || todayDate,
          scheduledStart: (args.scheduledStart as string) || null,
          scheduledEnd: (args.scheduledEnd as string) || null,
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
        const tasks = this.repo.getTasksForDate(date);
        const events = this.repo.getCalendarEventsForDate(date);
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
            isTopThree: t.isTopThree,
          })),
          calendarEvents: events.map((e) => ({
            title: e.title,
            startIso: e.startIso,
            endIso: e.endIso,
            allDay: e.allDay,
          })),
        };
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
        const updated = this.repo.updateTask(taskId, {
          title: args.title ? String(args.title) : undefined,
          lifecycle: args.lifecycle as TaskLifecycle | undefined,
          priority: args.priority ? (Number(args.priority) as TaskPriority) : undefined,
          scheduledDate: args.scheduledDate ? String(args.scheduledDate) : undefined,
          scheduledStart: args.scheduledStart ? String(args.scheduledStart) : undefined,
          estimatedMinutes: args.estimatedMinutes ? Number(args.estimatedMinutes) : undefined,
          isTopThree: args.isTopThree !== undefined ? Boolean(args.isTopThree) : undefined,
        });
        actions.push({
          type: 'updated_task',
          title: updated.title,
          taskId: updated.id,
        });
        return { ok: true, task: updated };
      }

      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  }
}
