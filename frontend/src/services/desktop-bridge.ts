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
import {
  deleteRecurringTemplateFromCloud,
  deleteSubtaskFromCloud,
  deleteTaskFromCloud,
  fetchCloudSnapshot,
  fetchWorkspaceConfigFromCloud,
  isSupabaseConfigured,
  pushCalendarEventsToCloud,
  pushFocusSessionToCloud,
  pushRecurringTemplateToCloud,
  pushSubtaskToCloud,
  pushTaskToCloud,
  pushWorkspaceConfigToCloud,
} from 'services/supabase-sync';
import { isAndroidNative, showNativeReminderNotification } from 'services/focus-mode';
import { runMobileGeminiChat, transcribeAudioWithGemini } from 'services/mobile-gemini';
import { generateId, getTodayDateString } from 'utils/task-parser';

declare global {
  interface Window {
    desktopApi?: DesktopApi;
  }
}

export interface MobilePairingConfig {
  url: string;
  token: string;
  hostName: string;
  deviceId?: string;
}

const PAIRING_STORAGE_KEY = 'focusflow_desktop_pairing_v1';
const LAN_RPC_TIMEOUT_MS = 2500;
const LAN_CIRCUIT_BREAKER_MS = 30_000;

let lanDownUntil = 0;

/**
 * Resets the LAN circuit breaker (e.g. after pairing or mDNS auto-discovery).
 */
export function resetLanCircuitBreaker(): void {
  lanDownUntil = 0;
}

/**
 * Updates the saved paired desktop URL when auto-discovery resolves a new IP on the same Wi-Fi.
 */
export function updatePairedDesktopUrl(newUrl: string, hostName?: string, deviceId?: string): boolean {
  const pairing = getSavedPairing();
  if (!pairing) {
    return false;
  }
  const cleanUrl = normalizeDesktopUrl(newUrl);
  if (!cleanUrl || (cleanUrl === pairing.url && (!deviceId || deviceId === pairing.deviceId))) {
    return false;
  }
  const updated: MobilePairingConfig = {
    ...pairing,
    url: cleanUrl,
    hostName: hostName || pairing.hostName,
    deviceId: deviceId || pairing.deviceId,
  };
  localStorage.setItem(PAIRING_STORAGE_KEY, JSON.stringify(updated));
  resetLanCircuitBreaker();
  activeSocket?.close();
  activeSocket = null;
  connectMobileWebSocket();
  remoteListeners.forEach((cb) => cb());
  return true;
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
    const wsUrl =
      pairing.url.replace(/^http/, 'ws') + `/ws?token=${encodeURIComponent(pairing.token)}`;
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
      deviceId?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.token) {
      return {
        ok: false,
        error: data.error ?? 'Invalid pairing code. Check the 6-digit code on your Mac.',
      };
    }
    const config: MobilePairingConfig = {
      url: cleanUrl,
      token: data.token,
      hostName: data.hostName ?? 'Desktop',
      deviceId: data.deviceId,
    };
    localStorage.setItem(PAIRING_STORAGE_KEY, JSON.stringify(config));
    resetLanCircuitBreaker();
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
  if (!pairing || Date.now() < lanDownUntil) {
    return null;
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), LAN_RPC_TIMEOUT_MS);
  try {
    const res = await fetch(`${pairing.url}/api/rpc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairing.token}`,
      },
      body: JSON.stringify({ method, params }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { ok: boolean; result: T };
    return data.ok ? data.result : null;
  } catch {
    clearTimeout(timeout);
    lanDownUntil = Date.now() + LAN_CIRCUIT_BREAKER_MS;
    return null;
  }
}

let sharedMobileCloudCache: Awaited<ReturnType<typeof fetchCloudSnapshot>> = null;
let sharedMobileCloudFetchedAt = 0;
let inFlightCloudFetch: Promise<Awaited<ReturnType<typeof fetchCloudSnapshot>>> | null = null;
let inFlightCloudSync: Promise<{ synced: boolean; error?: string }> | null = null;

function persistMobileSnapshot(snap: NonNullable<typeof sharedMobileCloudCache>): void {
  // Last-Write-Wins merge by numeric timestamp so a background cloud pull
  // NEVER overwrites a newer unsynced local mobile edit!
  let existingLocal: Task[] = [];
  try {
    const raw = localStorage.getItem('focusflow_tasks');
    existingLocal = raw ? (JSON.parse(raw) as Task[]) : [];
  } catch {
    existingLocal = [];
  }

  const mergedMap = new Map<string, Task>();
  for (const t of snap.tasks) {
    mergedMap.set(t.id, t);
  }
  const newerLocalTasks: Task[] = [];
  for (const localTask of existingLocal) {
    const cloudTask = mergedMap.get(localTask.id);
    const localTs = Date.parse(localTask.updatedAt) || 0;
    const cloudTs = cloudTask ? Date.parse(cloudTask.updatedAt) || 0 : -1;
    if (cloudTask && localTs > cloudTs) {
      mergedMap.set(localTask.id, localTask);
      newerLocalTasks.push(localTask);
    }
  }

  const mergedSnap = { ...snap, tasks: Array.from(mergedMap.values()) };
  sharedMobileCloudCache = mergedSnap;
  sharedMobileCloudFetchedAt = Date.now();
  try {
    localStorage.setItem('focusflow_tasks', JSON.stringify(mergedSnap.tasks));
    localStorage.setItem('focusflow_recurring', JSON.stringify(mergedSnap.recurringTemplates));
    localStorage.setItem('focusflow_sessions', JSON.stringify(mergedSnap.focusSessions));
    localStorage.setItem('focusflow_calendar', JSON.stringify(mergedSnap.calendarEvents));
  } catch {
    // ignore storage quota errors
  }

  // Re-push any locally newer edits that hadn't reached Supabase yet
  for (const t of newerLocalTasks) {
    void pushTaskToCloud(t);
  }
}

/**
 * Full two-way cloud convergence between local SQLite (Electron) and Supabase Postgres.
 * Pass { pullOnly: true } on Realtime events to avoid triggering a re-upload storm.
 */
export async function syncWithSupabaseCloud(options?: {
  pullOnly?: boolean;
}): Promise<{ synced: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { synced: false };
  }
  if (inFlightCloudSync) {
    return inFlightCloudSync;
  }
  const run = async (): Promise<{ synced: boolean; error?: string }> => {
    try {
      const cloud = await fetchCloudSnapshot();
      if (!cloud) {
        return { synced: false, error: 'Could not reach Supabase tables yet.' };
      }
      if (window.desktopApi) {
        // 1. Merge remote cloud edits into local SQLite
        await window.desktopApi.mergeCloudSnapshot({
          tasks: cloud.tasks,
          recurringTemplates: cloud.recurringTemplates,
          focusSessions: cloud.focusSessions,
        });
        // 2. Push local SQLite records up to Supabase only during full sync (not Realtime pull)
        if (!options?.pullOnly) {
          const local = await window.desktopApi.exportAllLocalData();
          await Promise.all([
            ...local.tasks.map((t) => pushTaskToCloud(t)),
            ...local.tasks.flatMap((t) => t.subtasks.map((s) => pushSubtaskToCloud(s))),
            ...local.recurringTemplates.map((r) => pushRecurringTemplateToCloud(r)),
            ...local.focusSessions.map((s) => pushFocusSessionToCloud(s)),
          ]);
          const today = getTodayDateString();
          const [todayCal, upcomingCal, settings, localGeminiKey] = await Promise.all([
            window.desktopApi.getCalendarEventsForDate(today),
            window.desktopApi.getUpcomingCalendarEvents(today),
            window.desktopApi.getSettings(),
            window.desktopApi.getGeminiApiKeyForSync(),
          ]);
          await pushCalendarEventsToCloud([...todayCal, ...upcomingCal]);
          await pushWorkspaceConfigToCloud({
            geminiApiKey: localGeminiKey ?? undefined,
            googleConnected: settings.googleConnected,
            googleEmail: settings.googleEmail,
            googleClientId: settings.googleClientId,
          });
        }
      } else {
        // Mobile / Browser: refresh in-memory + localStorage cache cleanly
        persistMobileSnapshot(cloud);
      }
      return { synced: true };
    } catch (err) {
      return {
        synced: false,
        error: err instanceof Error ? err.message : 'Cloud sync failed',
      };
    } finally {
      inFlightCloudSync = null;
    }
  };
  inFlightCloudSync = run();
  return inFlightCloudSync;
}

/**
 * Wraps the native Electron API so local SQLite mutations mirror to Supabase Postgres automatically.
 */
function wrapElectronWithCloudSync(base: DesktopApi): DesktopApi {
  return {
    ...base,
    async createTask(input) {
      const task = await base.createTask(input);
      void pushTaskToCloud(task);
      return task;
    },
    async updateTask(id, input) {
      const task = await base.updateTask(id, input);
      void pushTaskToCloud(task);
      return task;
    },
    async deleteTask(id) {
      await base.deleteTask(id);
      void deleteTaskFromCloud(id);
    },
    async toggleTaskStatus(id) {
      const task = await base.toggleTaskStatus(id);
      void pushTaskToCloud(task);
      return task;
    },
    async reviveTask(id, targetDate) {
      const task = await base.reviveTask(id, targetDate);
      void pushTaskToCloud(task);
      return task;
    },
    async addSubtask(taskId, title) {
      const sub = await base.addSubtask(taskId, title);
      void pushSubtaskToCloud(sub);
      return sub;
    },
    async toggleSubtask(subtaskId) {
      const sub = await base.toggleSubtask(subtaskId);
      void pushSubtaskToCloud(sub);
      return sub;
    },
    async deleteSubtask(subtaskId) {
      await base.deleteSubtask(subtaskId);
      void deleteSubtaskFromCloud(subtaskId);
    },
    async createRecurringTemplate(input) {
      const tpl = await base.createRecurringTemplate(input);
      void pushRecurringTemplateToCloud(tpl);
      return tpl;
    },
    async toggleRecurringTemplate(id) {
      const tpl = await base.toggleRecurringTemplate(id);
      void pushRecurringTemplateToCloud(tpl);
      return tpl;
    },
    async deleteRecurringTemplate(id) {
      await base.deleteRecurringTemplate(id);
      void deleteRecurringTemplateFromCloud(id);
    },
    async logFocusSession(input) {
      const sess = await base.logFocusSession(input);
      void pushFocusSessionToCloud(sess);
      return sess;
    },
    async syncGoogleCalendar(date) {
      const res = await base.syncGoogleCalendar(date);
      void syncWithSupabaseCloud();
      return res;
    },
    async connectGoogleCalendar() {
      const res = await base.connectGoogleCalendar();
      if (res.connected) {
        const s = await base.getSettings();
        void pushWorkspaceConfigToCloud({
          googleConnected: true,
          googleEmail: res.email ?? s.googleEmail,
          googleClientId: s.googleClientId,
        });
      }
      return res;
    },
    async disconnectGoogleCalendar() {
      await base.disconnectGoogleCalendar();
      void pushWorkspaceConfigToCloud({ googleConnected: false, googleEmail: '' });
    },
    async saveGeminiApiKey(apiKey) {
      const res = await base.saveGeminiApiKey(apiKey);
      void pushWorkspaceConfigToCloud({ geminiApiKey: apiKey.trim() });
      return res;
    },
    async clearGeminiApiKey() {
      await base.clearGeminiApiKey();
      void pushWorkspaceConfigToCloud({ geminiApiKey: '' });
    },
    async createTaskFromEvent(eventId, lifecycle) {
      const task = await base.createTaskFromEvent(eventId, lifecycle);
      void pushTaskToCloud(task);
      return task;
    },
    async chatWithGemini(message, history, todayDate) {
      const res = await base.chatWithGemini(message, history, todayDate);
      if (res.actions.length > 0) {
        void syncWithSupabaseCloud();
      }
      return res;
    },
  };
}

/**
 * Mobile / Browser bridge:
 * Priority:
 * 1. Supabase Postgres Cloud (works anywhere on 5G or Wi-Fi, even if Mac is asleep!)
 * 2. Local LAN Wi-Fi Sync to Mac (optional fallback + Gemini AI relay)
 * 3. Offline localStorage cache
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

  const getCloud = async (force = false) => {
    if (!isSupabaseConfigured()) return null;
    if (!force && sharedMobileCloudCache && Date.now() - sharedMobileCloudFetchedAt < 4000) {
      return sharedMobileCloudCache;
    }
    if (inFlightCloudFetch) {
      return inFlightCloudFetch;
    }
    inFlightCloudFetch = fetchCloudSnapshot()
      .then((snap) => {
        if (snap) {
          persistMobileSnapshot(snap);
        }
        return snap;
      })
      .finally(() => {
        inFlightCloudFetch = null;
      });
    return inFlightCloudFetch;
  };

  const getLocalTasks = (): Task[] => sharedMobileCloudCache?.tasks ?? load<Task[]>('tasks', []);

  const writeLocalTasks = (nextTasks: Task[]) => {
    if (sharedMobileCloudCache) {
      sharedMobileCloudCache = { ...sharedMobileCloudCache, tasks: nextTasks };
      sharedMobileCloudFetchedAt = Date.now();
    }
    save('tasks', nextTasks);
  };

  return {
    async getTasksForDate(date: string) {
      const today = getTodayDateString();
      const isPast = date < today;
      const filterForDate = (list: Task[]) =>
        list
          .filter((t) =>
            isPast
              ? t.scheduledDate === date ||
                (t.lifecycle === 'carry_over' &&
                  t.originalDate <= date &&
                  t.scheduledDate > date)
              : t.scheduledDate === date && t.status !== 'expired',
          )
          .sort((a, b) => Number(b.isTopThree) - Number(a.isTopThree) || a.priority - b.priority);

      const cloud = await getCloud();
      if (cloud) {
        return filterForDate(cloud.tasks);
      }
      const remote = await tryRemoteRpc<Task[]>('getTasksForDate', [date]);
      if (remote) return remote;
      return filterForDate(load<Task[]>('tasks', []));
    },
    async getUpcomingTasks(fromDate: string) {
      const cloud = await getCloud();
      const source = cloud?.tasks ?? load<Task[]>('tasks', []);
      return source.filter(
        (t) => t.scheduledDate > fromDate && (t.status === 'pending' || t.status === 'in_progress'),
      );
    },
    async getArchiveTasks() {
      const isArchived = (t: Task) =>
        t.status === 'completed' ||
        t.status === 'expired' ||
        t.status === 'cancelled' ||
        t.status === 'sidelined';
      const cloud = await getCloud();
      if (cloud) {
        return cloud.tasks.filter(isArchived);
      }
      const remote = await tryRemoteRpc<Task[]>('getArchiveTasks', []);
      if (remote) return remote;
      return load<Task[]>('tasks', []).filter(isArchived);
    },
    async createTask(input: CreateTaskInput) {
      const now = new Date().toISOString();
      const date = input.scheduledDate ?? getTodayDateString();
      const task: Task = {
        id: generateId(),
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
      // Always persist locally first so mobile UI is instant even offline
      writeLocalTasks([task, ...getLocalTasks()]);
      if (isSupabaseConfigured()) {
        void pushTaskToCloud(task).then((res) => {
          if (!res.ok) {
            void tryRemoteRpc<Task>('createTask', [input]);
          }
        });
      } else {
        void tryRemoteRpc<Task>('createTask', [input]);
      }
      return task;
    },
    async updateTask(id: string, input: UpdateTaskInput) {
      const currentTasks = getLocalTasks();
      const idx = currentTasks.findIndex((t) => t.id === id);
      if (idx === -1) {
        const remote = await tryRemoteRpc<Task>('updateTask', [id, input]);
        if (remote) return remote;
        throw new Error('Task not found');
      }
      const existing = currentTasks[idx];
      const today = getTodayDateString();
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
      const now = new Date().toISOString();
      const updated: Task = {
        ...existing,
        ...input,
        status: nextStatus,
        scheduledDate: nextScheduledDate,
        completedAt: nextStatus === 'completed' ? existing.completedAt ?? now : null,
        updatedAt: now,
      };
      const nextList = [...currentTasks];
      nextList[idx] = updated;
      writeLocalTasks(nextList);

      if (isSupabaseConfigured()) {
        const res = await pushTaskToCloud(updated);
        if (!res.ok) {
          void tryRemoteRpc<Task>('updateTask', [id, input]);
        }
      } else {
        void tryRemoteRpc<Task>('updateTask', [id, input]);
      }
      return updated;
    },
    async deleteTask(id: string) {
      writeLocalTasks(getLocalTasks().filter((t) => t.id !== id));
      if (isSupabaseConfigured()) {
        void deleteTaskFromCloud(id);
      } else {
        void tryRemoteRpc<void>('deleteTask', [id]);
      }
    },
    async toggleTaskStatus(id: string) {
      const found = getLocalTasks().find((t) => t.id === id);
      if (!found) {
        const remote = await tryRemoteRpc<Task>('toggleTaskStatus', [id]);
        if (remote) return remote;
        throw new Error('Task not found');
      }
      const nextStatus = found.status === 'completed' ? 'pending' : 'completed';
      return this.updateTask(id, { status: nextStatus });
    },
    async reviveTask(id: string, targetDate: string) {
      return this.updateTask(id, { status: 'pending', scheduledDate: targetDate });
    },
    async addSubtask(taskId: string, title: string) {
      const tasks = (await getCloud())?.tasks ?? load<Task[]>('tasks', []);
      const task = tasks.find((t) => t.id === taskId);
      const sub: Subtask = {
        id: generateId(),
        taskId,
        title,
        completed: false,
        sortOrder: task?.subtasks.length ?? 0,
      };
      if (isSupabaseConfigured()) {
        await pushSubtaskToCloud(sub);
        sharedMobileCloudCache = null;
        return sub;
      }
      const remote = await tryRemoteRpc<Subtask>('addSubtask', [taskId, title]);
      if (remote) return remote;
      if (!task) throw new Error('Task not found');
      task.subtasks.push(sub);
      save('tasks', tasks);
      return sub;
    },
    async toggleSubtask(subtaskId: string) {
      const tasks = (await getCloud())?.tasks ?? load<Task[]>('tasks', []);
      for (const t of tasks) {
        const sub = t.subtasks.find((s) => s.id === subtaskId);
        if (sub) {
          const updated = { ...sub, completed: !sub.completed };
          if (isSupabaseConfigured()) {
            await pushSubtaskToCloud(updated);
            sharedMobileCloudCache = null;
            return updated;
          }
          sub.completed = updated.completed;
          save('tasks', tasks);
          return updated;
        }
      }
      const remote = await tryRemoteRpc<Subtask>('toggleSubtask', [subtaskId]);
      if (remote) return remote;
      throw new Error('Subtask not found');
    },
    async deleteSubtask(subtaskId: string) {
      if (isSupabaseConfigured()) {
        await deleteSubtaskFromCloud(subtaskId);
        sharedMobileCloudCache = null;
        return;
      }
      const remote = await tryRemoteRpc<void>('deleteSubtask', [subtaskId]);
      if (remote !== null) return;
      const tasks = load<Task[]>('tasks', []);
      for (const t of tasks) {
        t.subtasks = t.subtasks.filter((s) => s.id !== subtaskId);
      }
      save('tasks', tasks);
    },
    async getRecurringTemplates() {
      const cloud = await getCloud();
      if (cloud) return cloud.recurringTemplates;
      const remote = await tryRemoteRpc<RecurringTemplate[]>('getRecurringTemplates', []);
      if (remote) return remote;
      return load<RecurringTemplate[]>('recurring', []);
    },
    async createRecurringTemplate(input: CreateRecurringTemplateInput) {
      const item: RecurringTemplate = {
        id: generateId(),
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
      if (isSupabaseConfigured()) {
        await pushRecurringTemplateToCloud(item);
        sharedMobileCloudCache = null;
        return item;
      }
      const remote = await tryRemoteRpc<RecurringTemplate>('createRecurringTemplate', [input]);
      if (remote) return remote;
      save('recurring', [...load<RecurringTemplate[]>('recurring', []), item]);
      return item;
    },
    async toggleRecurringTemplate(id: string) {
      const list = (await getCloud())?.recurringTemplates ?? load<RecurringTemplate[]>('recurring', []);
      const item = list.find((r) => r.id === id);
      if (item && isSupabaseConfigured()) {
        const updated = { ...item, active: !item.active };
        await pushRecurringTemplateToCloud(updated);
        sharedMobileCloudCache = null;
        return updated;
      }
      const remote = await tryRemoteRpc<RecurringTemplate>('toggleRecurringTemplate', [id]);
      if (remote) return remote;
      if (!item) throw new Error('Template not found');
      item.active = !item.active;
      save('recurring', list);
      return item;
    },
    async deleteRecurringTemplate(id: string) {
      if (isSupabaseConfigured()) {
        await deleteRecurringTemplateFromCloud(id);
        sharedMobileCloudCache = null;
        return;
      }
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
      const session: FocusSession = {
        id: generateId(),
        ...input,
        date: getTodayDateString(),
      };
      if (isSupabaseConfigured()) {
        await pushFocusSessionToCloud(session);
        sharedMobileCloudCache = null;
        return session;
      }
      const remote = await tryRemoteRpc<FocusSession>('logFocusSession', [input]);
      if (remote) return remote;
      save('sessions', [session, ...load<FocusSession[]>('sessions', [])]);
      return session;
    },
    async getFocusSessionsForDate(date: string) {
      const cloud = await getCloud();
      if (cloud) return cloud.focusSessions.filter((s) => s.date === date);
      const remote = await tryRemoteRpc<FocusSession[]>('getFocusSessionsForDate', [date]);
      if (remote) return remote;
      return load<FocusSession[]>('sessions', []).filter((s) => s.date === date);
    },
    async updateTrayTimer() {},
    async notify(title: string, body: string) {
      if (isAndroidNative) {
        await showNativeReminderNotification(title, body);
        return;
      }
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification(title, { body });
        } else if (Notification.permission !== 'denied') {
          const perm = await Notification.requestPermission();
          if (perm === 'granted') {
            new Notification(title, { body });
          }
        }
      }
    },
    async getAnalytics(todayDate: string): Promise<AnalyticsSummary> {
      const cloud = await getCloud();
      const allTasks = cloud?.tasks ?? load<Task[]>('tasks', []);
      const allSessions = cloud?.focusSessions ?? load<FocusSession[]>('sessions', []);
      const allTemplates = cloud?.recurringTemplates ?? load<RecurringTemplate[]>('recurring', []);

      if (!cloud && allTasks.length === 0 && allSessions.length === 0) {
        const remote = await tryRemoteRpc<AnalyticsSummary>('getAnalytics', [todayDate]);
        if (remote) return remote;
      }

      const days: string[] = [];
      const base = new Date(`${todayDate}T12:00:00`);
      for (let i = 6; i >= 0; i -= 1) {
        const d = new Date(base);
        d.setDate(d.getDate() - i);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        days.push(`${y}-${m}-${day}`);
      }
      const startDate = days[0];

      const dailyFocusMinutes = days.map((date) => ({
        date,
        minutes: Math.round(
          allSessions
            .filter((s) => s.date === date)
            .reduce((sum, s) => sum + s.durationSeconds, 0) / 60,
        ),
      }));

      const weekCompleted = allTasks.filter(
        (t) =>
          t.status === 'completed' &&
          t.scheduledDate >= startDate &&
          t.scheduledDate <= todayDate,
      );
      const dailyCompletedCounts = days.map((date) => ({
        date,
        count: weekCompleted.filter((t) => t.scheduledDate === date).length,
      }));

      const estTasks = allTasks.filter(
        (t) => t.status === 'completed' && t.actualSeconds > 0 && t.estimatedMinutes > 0,
      );
      let estimationAccuracyPercent: number | null = null;
      if (estTasks.length > 0) {
        const ratios = estTasks.map((t) => {
          const estSec = t.estimatedMinutes * 60;
          return Math.max(0, 1 - Math.abs(t.actualSeconds - estSec) / estSec);
        });
        estimationAccuracyPercent = Math.round(
          (ratios.reduce((sum, v) => sum + v, 0) / ratios.length) * 100,
        );
      }

      return {
        dailyFocusMinutes,
        dailyCompletedCounts,
        completedByLifecycle: {
          day_bound: weekCompleted.filter((t) => t.lifecycle === 'day_bound').length,
          carry_over: weekCompleted.filter((t) => t.lifecycle === 'carry_over').length,
          recurring: weekCompleted.filter((t) => t.lifecycle === 'recurring').length,
        },
        expiredDayBoundCount: allTasks.filter(
          (t) =>
            t.status === 'expired' &&
            t.lifecycle === 'day_bound' &&
            t.scheduledDate >= startDate,
        ).length,
        totalCompletedThisWeek: weekCompleted.length,
        totalFocusMinutesThisWeek: dailyFocusMinutes.reduce((sum, d) => sum + d.minutes, 0),
        estimationAccuracyPercent,
        topStreak: Math.max(0, ...allTemplates.map((r) => r.streak)),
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
      const cloud = await getCloud();
      if (cloud) return cloud.calendarEvents.filter((e) => e.date === date);
      const remote = await tryRemoteRpc<CalendarEvent[]>('getCalendarEventsForDate', [date]);
      if (remote) return remote;
      return [];
    },
    async getUpcomingCalendarEvents(afterDate: string) {
      const cloud = await getCloud();
      if (cloud) return cloud.calendarEvents.filter((e) => e.date > afterDate).slice(0, 15);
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
      const cloud = await getCloud();
      const ev = cloud?.calendarEvents.find((e) => e.id === eventId);
      if (ev) {
        return this.createTask({
          title: ev.title,
          notes: ev.description,
          lifecycle,
          scheduledDate: ev.date,
          googleEventId: ev.id,
          category: 'Meetings',
        });
      }
      return this.createTask({ title: 'Calendar Event', lifecycle });
    },
    async saveGeminiApiKey(apiKey: string) {
      const trimmed = apiKey.trim();
      save('gemini_key', trimmed);
      if (isSupabaseConfigured()) {
        await pushWorkspaceConfigToCloud({ geminiApiKey: trimmed });
      }
      return { configured: Boolean(trimmed) };
    },
    async clearGeminiApiKey() {
      save('gemini_key', '');
      if (isSupabaseConfigured()) {
        await pushWorkspaceConfigToCloud({ geminiApiKey: '' });
      }
    },
    async getGeminiApiKeyForSync() {
      const cloudCfg = await fetchWorkspaceConfigFromCloud();
      return cloudCfg?.geminiApiKey || load<string>('gemini_key', '') || null;
    },
    async chatWithGemini(
      message: string,
      history: { role: 'user' | 'assistant'; text: string }[],
      todayDate: string,
    ): Promise<GeminiChatResponse> {
      const apiKey = await this.getGeminiApiKeyForSync();
      if (apiKey) {
        return runMobileGeminiChat(apiKey, this, message, history, todayDate);
      }
      const remote = await tryRemoteRpc<GeminiChatResponse>('chatWithGemini', [
        message,
        history,
        todayDate,
      ]);
      if (remote) return remote;
      return {
        reply: '',
        actions: [],
        error: 'Add your Gemini API key in Settings (or sync from your Mac via Supabase Cloud Sync).',
      };
    },
    async transcribeAudio(
      audioBase64: string,
      mimeType: string,
    ): Promise<{ text: string; error?: string }> {
      const apiKey = await this.getGeminiApiKeyForSync();
      if (apiKey) {
        return transcribeAudioWithGemini(apiKey, audioBase64, mimeType);
      }
      const remote = await tryRemoteRpc<{ text: string; error?: string }>('transcribeAudio', [
        audioBase64,
        mimeType,
      ]);
      if (remote) return remote;
      return {
        text: '',
        error: 'Add your Gemini API key in Settings to use voice transcription.',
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
    async mergeCloudSnapshot() {},
    async exportAllLocalData() {
      return { tasks: [], recurringTemplates: [], focusSessions: [] };
    },
    async getSettings() {
      const [remote, cloudCfg] = await Promise.all([
        tryRemoteRpc<AppSettings>('getSettings', []),
        fetchWorkspaceConfigFromCloud(),
      ]);
      const local = load<Partial<AppSettings>>('settings', {});
      const localKey = load<string>('gemini_key', '');
      return {
        ...DEFAULT_SETTINGS,
        ...(remote ?? {}),
        ...local,
        geminiConfigured: Boolean(cloudCfg?.geminiApiKey || localKey || remote?.geminiConfigured),
        googleConnected: Boolean(cloudCfg?.googleConnected || remote?.googleConnected),
        googleEmail: cloudCfg?.googleEmail || remote?.googleEmail || '',
        googleClientId: cloudCfg?.googleClientId || remote?.googleClientId || local.googleClientId || '',
      };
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
      if (isSupabaseConfigured()) {
        return 'Supabase Postgres Cloud Sync (Live Anywhere)';
      }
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

export const desktopApi: DesktopApi = window.desktopApi
  ? wrapElectronWithCloudSync(window.desktopApi)
  : createMobileOrBrowserApi();
export const isElectronEnv = Boolean(window.desktopApi);
