import {
  AnalyticsSummary,
  AppSettings,
  CalendarEvent,
  CreateRecurringTemplateInput,
  CreateTaskInput,
  DesktopApi,
  FocusSession,
  GeminiChatResponse,
  LogFocusSessionInput,
  PhoneSyncInfo,
  RecurringTemplate,
  RolloverSummary,
  Subtask,
  Task,
  TaskLifecycle,
  UpdateTaskInput,
} from 'shared/types';
import { getTodayDateString } from 'utils/task-parser';

declare global {
  interface Window {
    desktopApi?: DesktopApi;
  }
}

export interface MobilePairingConfig {
  url: string;
  token: string;
  hostName: string;
}

const PAIRING_STORAGE_KEY = 'focusflow_desktop_pairing_v1';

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

export function getSavedPairing(): MobilePairingConfig | null {
  try {
    const raw = localStorage.getItem(PAIRING_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as MobilePairingConfig) : null;
  } catch {
    return null;
  }
}

const remoteListeners = new Set<() => void>();
let activeSocket: WebSocket | null = null;
let reconnectTimer: number | null = null;

function connectMobileWebSocket(): void {
  if (window.desktopApi) {
    return;
  }
  const pairing = getSavedPairing();
  if (!pairing) {
    return;
  }
  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
    return;
  }
  try {
    const wsUrl = pairing.url.replace(/^http/, 'ws') + `/ws?token=${encodeURIComponent(pairing.token)}`;
    activeSocket = new WebSocket(wsUrl);
    activeSocket.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as { type?: string };
        if (msg.type === 'data-changed') {
          remoteListeners.forEach((cb) => cb());
        }
      } catch {
        // ignore malformed packets
      }
    };
    activeSocket.onclose = () => {
      activeSocket = null;
      if (getSavedPairing()) {
        reconnectTimer = window.setTimeout(connectMobileWebSocket, 4000);
      }
    };
  } catch {
    // ignore connection errors when offline
  }
}

export function normalizeDesktopUrl(rawInput: string): string {
  let clean = rawInput.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  try {
    const parsed = new URL(clean);
    if (!parsed.port) {
      parsed.port = '47891';
    }
    return parsed.origin;
  } catch {
    return clean;
  }
}

export async function testDesktopConnection(
  rawUrl: string,
): Promise<{ ok: boolean; hostName?: string; url: string; error?: string }> {
  const url = normalizeDesktopUrl(rawUrl);
  if (!url) {
    return { ok: false, url: '', error: 'Please enter your Mac IP address (e.g. 192.168.1.12).' };
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${url}/api/health`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) {
      return { ok: false, url, error: `Desktop responded with HTTP ${res.status}.` };
    }
    const data = (await res.json()) as { ok?: boolean; hostName?: string };
    return { ok: Boolean(data.ok), url, hostName: data.hostName ?? 'Desktop' };
  } catch {
    clearTimeout(timeout);
    return {
      ok: false,
      url,
      error: `Cannot reach ${url}. Check that: (1) FocusFlow is open on your Mac, (2) both devices are on the exact same Wi-Fi, and (3) macOS Firewall allows FocusFlow.`,
    };
  }
}

export async function pairWithDesktop(
  rawUrl: string,
  codeOrToken: string,
): Promise<{ ok: boolean; hostName?: string; error?: string }> {
  const cleanUrl = normalizeDesktopUrl(rawUrl);
  try {
    const res = await fetch(`${cleanUrl}/api/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeOrToken.trim(), token: codeOrToken.trim() }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      token?: string;
      hostName?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.token) {
      return { ok: false, error: data.error ?? 'Invalid pairing code. Check the 6-digit code on your Mac.' };
    }
    const config: MobilePairingConfig = {
      url: cleanUrl,
      token: data.token,
      hostName: data.hostName ?? 'Desktop',
    };
    localStorage.setItem(PAIRING_STORAGE_KEY, JSON.stringify(config));
    connectMobileWebSocket();
    remoteListeners.forEach((cb) => cb());
    return { ok: true, hostName: config.hostName };
  } catch {
    return {
      ok: false,
      error: `Cannot reach ${cleanUrl}. Make sure FocusFlow is open on your Mac and both devices are on the same Wi-Fi.`,
    };
  }
}

export function unpairDesktop(): void {
  localStorage.removeItem(PAIRING_STORAGE_KEY);
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  activeSocket?.close();
  activeSocket = null;
}

async function tryRemoteRpc<T>(method: string, params: unknown[]): Promise<T | null> {
  const pairing = getSavedPairing();
  if (!pairing) {
    return null;
  }
  try {
    const res = await fetch(`${pairing.url}/api/rpc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairing.token}`,
      },
      body: JSON.stringify({ method, params }),
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { ok: boolean; result: T };
    return data.ok ? data.result : null;
  } catch {
    return null;
  }
}

/**
 * Mobile / Browser bridge:
 * - When paired with FocusFlow Desktop on LAN, routes live calls over Wi-Fi + WebSockets.
 * - Falls back cleanly to localStorage when offline or unpaired.
 */
function createMobileOrBrowserApi(): DesktopApi {
  connectMobileWebSocket();

  const load = <T,>(key: string, fallback: T): T => {
    try {
      const raw = localStorage.getItem(`focusflow_${key}`);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const save = (key: string, val: unknown) => {
    localStorage.setItem(`focusflow_${key}`, JSON.stringify(val));
  };

  return {
    async getTasksForDate(date: string) {
      const remote = await tryRemoteRpc<Task[]>('getTasksForDate', [date]);
      if (remote) {
        save(`tasks_${date}`, remote);
        return remote;
      }
      return load<Task[]>('tasks', []).filter(
        (t) => t.scheduledDate === date && t.status !== 'expired',
      );
    },
    async getUpcomingTasks(fromDate: string) {
      return load<Task[]>('tasks', []).filter(
        (t) => t.scheduledDate > fromDate && t.status === 'pending',
      );
    },
    async getArchiveTasks() {
      const remote = await tryRemoteRpc<Task[]>('getArchiveTasks', []);
      if (remote) return remote;
      return load<Task[]>('tasks', []).filter(
        (t) => t.status === 'completed' || t.status === 'expired',
      );
    },
    async createTask(input: CreateTaskInput) {
      const remote = await tryRemoteRpc<Task>('createTask', [input]);
      if (remote) return remote;
      const tasks = load<Task[]>('tasks', []);
      const now = new Date().toISOString();
      const date = input.scheduledDate ?? getTodayDateString();
      const task: Task = {
        id: crypto.randomUUID(),
        title: input.title,
        notes: input.notes ?? '',
        lifecycle: input.lifecycle ?? 'day_bound',
        status: 'pending',
        priority: input.priority ?? 2,
        category: input.category ?? 'Work',
        tags: input.tags ?? [],
        estimatedMinutes: input.estimatedMinutes ?? 30,
        actualSeconds: 0,
        scheduledDate: date,
        originalDate: date,
        scheduledStart: input.scheduledStart ?? null,
        scheduledEnd: input.scheduledEnd ?? null,
        isTopThree: Boolean(input.isTopThree),
        recurrenceRule: input.recurrenceRule ?? null,
        recurrenceTemplateId: null,
        googleEventId: input.googleEventId ?? null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        subtasks: [],
        carryOverDays: 0,
      };
      save('tasks', [task, ...tasks]);
      return task;
    },
    async updateTask(id: string, input: UpdateTaskInput) {
      const remote = await tryRemoteRpc<Task>('updateTask', [id, input]);
      if (remote) return remote;
      const tasks = load<Task[]>('tasks', []);
      const idx = tasks.findIndex((t) => t.id === id);
      if (idx === -1) throw new Error('Task not found');
      const updated: Task = { ...tasks[idx], ...input, updatedAt: new Date().toISOString() };
      tasks[idx] = updated;
      save('tasks', tasks);
      return updated;
    },
    async deleteTask(id: string) {
      const remote = await tryRemoteRpc<void>('deleteTask', [id]);
      if (remote !== null) return;
      save(
        'tasks',
        load<Task[]>('tasks', []).filter((t) => t.id !== id),
      );
    },
    async toggleTaskStatus(id: string) {
      const remote = await tryRemoteRpc<Task>('toggleTaskStatus', [id]);
      if (remote) return remote;
      const tasks = load<Task[]>('tasks', []);
      const found = tasks.find((t) => t.id === id);
      if (!found) throw new Error('Task not found');
      const nextStatus = found.status === 'completed' ? 'pending' : 'completed';
      return this.updateTask(id, { status: nextStatus });
    },
    async reviveTask(id: string, targetDate: string) {
      const remote = await tryRemoteRpc<Task>('reviveTask', [id, targetDate]);
      if (remote) return remote;
      return this.updateTask(id, { status: 'pending', scheduledDate: targetDate });
    },
    async addSubtask(taskId: string, title: string) {
      const remote = await tryRemoteRpc<Subtask>('addSubtask', [taskId, title]);
      if (remote) return remote;
      const tasks = load<Task[]>('tasks', []);
      const task = tasks.find((t) => t.id === taskId);
      if (!task) throw new Error('Task not found');
      const sub: Subtask = {
        id: crypto.randomUUID(),
        taskId,
        title,
        completed: false,
        sortOrder: task.subtasks.length,
      };
      task.subtasks.push(sub);
      save('tasks', tasks);
      return sub;
    },
    async toggleSubtask(subtaskId: string) {
      const remote = await tryRemoteRpc<Subtask>('toggleSubtask', [subtaskId]);
      if (remote) return remote;
      const tasks = load<Task[]>('tasks', []);
      for (const t of tasks) {
        const sub = t.subtasks.find((s) => s.id === subtaskId);
        if (sub) {
          sub.completed = !sub.completed;
          save('tasks', tasks);
          return sub;
        }
      }
      throw new Error('Subtask not found');
    },
    async deleteSubtask(subtaskId: string) {
      const remote = await tryRemoteRpc<void>('deleteSubtask', [subtaskId]);
      if (remote !== null) return;
      const tasks = load<Task[]>('tasks', []);
      for (const t of tasks) {
        t.subtasks = t.subtasks.filter((s) => s.id !== subtaskId);
      }
      save('tasks', tasks);
    },
    async getRecurringTemplates() {
      const remote = await tryRemoteRpc<RecurringTemplate[]>('getRecurringTemplates', []);
      if (remote) return remote;
      return load<RecurringTemplate[]>('recurring', []);
    },
    async createRecurringTemplate(input: CreateRecurringTemplateInput) {
      const remote = await tryRemoteRpc<RecurringTemplate>('createRecurringTemplate', [input]);
      if (remote) return remote;
      const list = load<RecurringTemplate[]>('recurring', []);
      const item: RecurringTemplate = {
        id: crypto.randomUUID(),
        title: input.title,
        notes: input.notes ?? '',
        priority: input.priority ?? 2,
        category: input.category ?? 'Work',
        tags: input.tags ?? [],
        estimatedMinutes: input.estimatedMinutes ?? 30,
        scheduledStart: input.scheduledStart ?? null,
        scheduledEnd: input.scheduledEnd ?? null,
        cadence: input.cadence,
        daysOfWeek: input.daysOfWeek ?? [1, 2, 3, 4, 5],
        active: true,
        streak: 0,
        lastCompletedDate: null,
        createdAt: new Date().toISOString(),
      };
      save('recurring', [...list, item]);
      return item;
    },
    async toggleRecurringTemplate(id: string) {
      const remote = await tryRemoteRpc<RecurringTemplate>('toggleRecurringTemplate', [id]);
      if (remote) return remote;
      const list = load<RecurringTemplate[]>('recurring', []);
      const item = list.find((r) => r.id === id);
      if (!item) throw new Error('Template not found');
      item.active = !item.active;
      save('recurring', list);
      return item;
    },
    async deleteRecurringTemplate(id: string) {
      const remote = await tryRemoteRpc<void>('deleteRecurringTemplate', [id]);
      if (remote !== null) return;
      save(
        'recurring',
        load<RecurringTemplate[]>('recurring', []).filter((r) => r.id !== id),
      );
    },
    async runDailyRollover(todayDate?: string): Promise<RolloverSummary> {
      const remote = await tryRemoteRpc<RolloverSummary>('runDailyRollover', [todayDate]);
      if (remote) return remote;
      return {
        date: todayDate ?? getTodayDateString(),
        expiredCount: 0,
        carriedOverCount: 0,
        spawnedRecurringCount: 0,
      };
    },
    async logFocusSession(input: LogFocusSessionInput) {
      const remote = await tryRemoteRpc<FocusSession>('logFocusSession', [input]);
      if (remote) return remote;
      const sessions = load<FocusSession[]>('sessions', []);
      const session: FocusSession = {
        id: crypto.randomUUID(),
        ...input,
        date: getTodayDateString(),
      };
      save('sessions', [session, ...sessions]);
      return session;
    },
    async getFocusSessionsForDate(date: string) {
      const remote = await tryRemoteRpc<FocusSession[]>('getFocusSessionsForDate', [date]);
      if (remote) return remote;
      return load<FocusSession[]>('sessions', []).filter((s) => s.date === date);
    },
    async updateTrayTimer() {},
    async notify() {},
    async getAnalytics(todayDate: string): Promise<AnalyticsSummary> {
      const remote = await tryRemoteRpc<AnalyticsSummary>('getAnalytics', [todayDate]);
      if (remote) return remote;
      return {
        dailyFocusMinutes: [{ date: todayDate, minutes: 0 }],
        completedByLifecycle: { day_bound: 0, carry_over: 0, recurring: 0 },
        expiredDayBoundCount: 0,
        totalCompletedThisWeek: 0,
        totalFocusMinutesThisWeek: 0,
        estimationAccuracyPercent: null,
        topStreak: 0,
      };
    },
    async connectGoogleCalendar() {
      return { connected: false, error: 'Connect Google Calendar on your Mac desktop app.' };
    },
    async disconnectGoogleCalendar() {},
    async syncGoogleCalendar(): Promise<{ events: CalendarEvent[]; error?: string }> {
      return { events: [] };
    },
    async getCalendarEventsForDate(date: string) {
      const remote = await tryRemoteRpc<CalendarEvent[]>('getCalendarEventsForDate', [date]);
      if (remote) return remote;
      return [];
    },
    async getUpcomingCalendarEvents(afterDate: string) {
      const remote = await tryRemoteRpc<CalendarEvent[]>('getUpcomingCalendarEvents', [afterDate]);
      if (remote) return remote;
      return [];
    },
    async pushTaskToCalendar() {
      return { error: 'Push to Google Calendar from your Mac desktop app.' };
    },
    async createTaskFromEvent(eventId: string, lifecycle: TaskLifecycle) {
      const remote = await tryRemoteRpc<Task>('createTaskFromEvent', [eventId, lifecycle]);
      if (remote) return remote;
      return this.createTask({ title: 'Calendar Event', lifecycle });
    },
    async saveGeminiApiKey() {
      return { configured: false };
    },
    async clearGeminiApiKey() {},
    async chatWithGemini(
      message: string,
      history: { role: 'user' | 'assistant'; text: string }[],
      todayDate: string,
    ): Promise<GeminiChatResponse> {
      const remote = await tryRemoteRpc<GeminiChatResponse>('chatWithGemini', [
        message,
        history,
        todayDate,
      ]);
      if (remote) return remote;
      return {
        reply: '',
        actions: [],
        error: 'Pair with your FocusFlow Desktop app on Wi-Fi to chat with Gemini AI.',
      };
    },
    async getPhoneSyncInfo(): Promise<PhoneSyncInfo> {
      return {
        running: false,
        url: '',
        ip: '',
        port: 47891,
        pairingCode: '',
        qrDataUrl: '',
        connectedClients: 0,
        hostName: 'Mobile',
      };
    },
    async regeneratePairingCode(): Promise<PhoneSyncInfo> {
      return this.getPhoneSyncInfo();
    },
    async getSettings() {
      const remote = await tryRemoteRpc<AppSettings>('getSettings', []);
      const local = load<Partial<AppSettings>>('settings', {});
      return { ...DEFAULT_SETTINGS, ...(remote ?? {}), ...local };
    },
    async updateSettings(partial: Partial<AppSettings>) {
      const next = { ...(await this.getSettings()), ...partial };
      save('settings', next);
      return next;
    },
    async exportData() {
      return { canceled: true };
    },
    async getDatabasePath() {
      const pairing = getSavedPairing();
      return pairing ? `Synced live with ${pairing.hostName} (${pairing.url})` : 'Local Mobile Storage';
    },
    onQuickCapture: () => () => {},
    onRolloverCompleted: () => () => {},
    onTrayTimerToggle: () => () => {},
    onRemoteSyncUpdate: (cb: () => void) => {
      remoteListeners.add(cb);
      return () => remoteListeners.delete(cb);
    },
  };
}

export const desktopApi: DesktopApi = window.desktopApi ?? createMobileOrBrowserApi();
export const isElectronEnv = Boolean(window.desktopApi);
