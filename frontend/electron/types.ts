export type TaskLifecycle = 'day_bound' | 'carry_over' | 'recurring';

export type TaskStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'sidelined'
  | 'cancelled'
  | 'expired';

export type TaskPriority = 1 | 2 | 3 | 4;

export type RecurrenceCadence = 'daily' | 'weekdays' | 'weekly';

export type TimerMode = 'pomodoro' | 'countdown' | 'stopwatch';

export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  completed: boolean;
  sortOrder: number;
}

export interface Task {
  id: string;
  title: string;
  notes: string;
  lifecycle: TaskLifecycle;
  status: TaskStatus;
  priority: TaskPriority;
  category: string;
  tags: string[];
  estimatedMinutes: number;
  actualSeconds: number;
  scheduledDate: string; // YYYY-MM-DD
  originalDate: string; // YYYY-MM-DD
  scheduledStart: string | null; // HH:MM
  scheduledEnd: string | null; // HH:MM
  isTopThree: boolean;
  recurrenceRule: RecurrenceCadence | null;
  recurrenceTemplateId: string | null;
  googleEventId: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  subtasks: Subtask[];
  carryOverDays: number;
}

export interface CreateTaskInput {
  title: string;
  notes?: string;
  lifecycle?: TaskLifecycle;
  priority?: TaskPriority;
  category?: string;
  tags?: string[];
  estimatedMinutes?: number;
  scheduledDate?: string;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  isTopThree?: boolean;
  recurrenceRule?: RecurrenceCadence | null;
  googleEventId?: string | null;
}

export interface UpdateTaskInput {
  title?: string;
  notes?: string;
  lifecycle?: TaskLifecycle;
  status?: TaskStatus;
  priority?: TaskPriority;
  category?: string;
  tags?: string[];
  estimatedMinutes?: number;
  actualSeconds?: number;
  scheduledDate?: string;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  isTopThree?: boolean;
  googleEventId?: string | null;
}

export interface RecurringTemplate {
  id: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  category: string;
  tags: string[];
  estimatedMinutes: number;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  cadence: RecurrenceCadence;
  daysOfWeek: number[]; // 0=Sun..6=Sat
  active: boolean;
  streak: number;
  lastCompletedDate: string | null;
  createdAt: string;
}

export interface CreateRecurringTemplateInput {
  title: string;
  notes?: string;
  priority?: TaskPriority;
  category?: string;
  tags?: string[];
  estimatedMinutes?: number;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  cadence: RecurrenceCadence;
  daysOfWeek?: number[];
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  taskTitle: string;
  mode: TimerMode;
  durationSeconds: number;
  date: string; // YYYY-MM-DD
  startedAt: string;
  endedAt: string;
}

export interface LogFocusSessionInput {
  taskId: string | null;
  taskTitle: string;
  mode: TimerMode;
  durationSeconds: number;
  startedAt: string;
  endedAt: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  startIso: string;
  endIso: string;
  date: string; // YYYY-MM-DD
  allDay: boolean;
  htmlLink: string;
  linkedTaskId: string | null;
  updatedAt: string;
}

export interface RolloverSummary {
  date: string;
  expiredCount: number;
  carriedOverCount: number;
  spawnedRecurringCount: number;
}

export interface AppSettings {
  pomodoroFocusMinutes: number;
  pomodoroBreakMinutes: number;
  endOfDayHour: number; // 0-23
  launchAtLogin: boolean;
  globalShortcut: string;
  googleClientId: string;
  googleClientSecret: string;
  googleConnected: boolean;
  googleEmail: string;
  lastCalendarSync: string | null;
  geminiConfigured: boolean;
  theme: 'dark' | 'light';
}

export interface AnalyticsSummary {
  dailyFocusMinutes: { date: string; minutes: number }[];
  dailyCompletedCounts?: { date: string; count: number }[];
  completedByLifecycle: {
    day_bound: number;
    carry_over: number;
    recurring: number;
  };
  expiredDayBoundCount: number;
  totalCompletedThisWeek: number;
  totalFocusMinutesThisWeek: number;
  estimationAccuracyPercent: number | null;
  topStreak: number;
}

export interface TrayTimerPayload {
  active: boolean;
  title: string;
  formattedTime: string;
  isPaused: boolean;
}

export interface GeminiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: GeminiActionSummary[];
  timestamp: string;
}

export interface GeminiActionSummary {
  type: 'created_task' | 'completed_task' | 'updated_task' | 'created_recurring';
  title: string;
  taskId?: string;
  detail?: string;
}

export interface GeminiChatResponse {
  reply: string;
  actions: GeminiActionSummary[];
  error?: string;
}

export interface PhoneSyncInfo {
  running: boolean;
  url: string;
  ip: string;
  port: number;
  pairingCode: string;
  qrDataUrl: string;
  connectedClients: number;
  hostName: string;
}

export interface DesktopApi {
  // Tasks
  getTasksForDate: (date: string) => Promise<Task[]>;
  getUpcomingTasks: (fromDate: string) => Promise<Task[]>;
  getArchiveTasks: () => Promise<Task[]>;
  createTask: (input: CreateTaskInput) => Promise<Task>;
  updateTask: (id: string, input: UpdateTaskInput) => Promise<Task>;
  deleteTask: (id: string) => Promise<void>;
  toggleTaskStatus: (id: string) => Promise<Task>;
  reviveTask: (id: string, targetDate: string) => Promise<Task>;

  // Subtasks
  addSubtask: (taskId: string, title: string) => Promise<Subtask>;
  toggleSubtask: (subtaskId: string) => Promise<Subtask>;
  deleteSubtask: (subtaskId: string) => Promise<void>;

  // Recurring templates
  getRecurringTemplates: () => Promise<RecurringTemplate[]>;
  createRecurringTemplate: (input: CreateRecurringTemplateInput) => Promise<RecurringTemplate>;
  toggleRecurringTemplate: (id: string) => Promise<RecurringTemplate>;
  deleteRecurringTemplate: (id: string) => Promise<void>;

  // Rollover
  runDailyRollover: (todayDate?: string) => Promise<RolloverSummary>;

  // Focus sessions & timer tray
  logFocusSession: (input: LogFocusSessionInput) => Promise<FocusSession>;
  getFocusSessionsForDate: (date: string) => Promise<FocusSession[]>;
  updateTrayTimer: (payload: TrayTimerPayload) => Promise<void>;
  notify: (title: string, body: string) => Promise<void>;

  // Analytics
  getAnalytics: (todayDate: string) => Promise<AnalyticsSummary>;

  // Google Calendar
  connectGoogleCalendar: () => Promise<{ connected: boolean; email?: string; error?: string }>;
  disconnectGoogleCalendar: () => Promise<void>;
  syncGoogleCalendar: (date: string) => Promise<{ events: CalendarEvent[]; error?: string }>;
  getCalendarEventsForDate: (date: string) => Promise<CalendarEvent[]>;
  getUpcomingCalendarEvents: (afterDate: string) => Promise<CalendarEvent[]>;
  pushTaskToCalendar: (taskId: string) => Promise<{ event?: CalendarEvent; error?: string }>;
  createTaskFromEvent: (eventId: string, lifecycle: TaskLifecycle) => Promise<Task>;

  // Gemini AI
  saveGeminiApiKey: (apiKey: string) => Promise<{ configured: boolean }>;
  clearGeminiApiKey: () => Promise<void>;
  getGeminiApiKeyForSync: () => Promise<string | null>;
  chatWithGemini: (
    message: string,
    history: { role: 'user' | 'assistant'; text: string }[],
    todayDate: string,
  ) => Promise<GeminiChatResponse>;
  transcribeAudio: (
    audioBase64: string,
    mimeType: string,
  ) => Promise<{ text: string; error?: string }>;

  // Phone LAN Sync & Cloud Merge
  getPhoneSyncInfo: () => Promise<PhoneSyncInfo>;
  regeneratePairingCode: () => Promise<PhoneSyncInfo>;
  mergeCloudSnapshot: (snapshot: {
    tasks: Task[];
    recurringTemplates: RecurringTemplate[];
    focusSessions: FocusSession[];
  }) => Promise<void>;
  exportAllLocalData: () => Promise<{
    tasks: Task[];
    recurringTemplates: RecurringTemplate[];
    focusSessions: FocusSession[];
  }>;

  // Settings & backups
  getSettings: () => Promise<AppSettings>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  exportData: (format: 'json' | 'csv') => Promise<{ path?: string; canceled?: boolean }>;
  getDatabasePath: () => Promise<string>;

  // Events from main process
  onQuickCapture: (callback: () => void) => () => void;
  onRolloverCompleted: (callback: (summary: RolloverSummary) => void) => () => void;
  onTrayTimerToggle: (callback: () => void) => () => void;
  onRemoteSyncUpdate: (callback: () => void) => () => void;
}
