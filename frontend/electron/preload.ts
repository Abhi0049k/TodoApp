import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettings,
  CreateRecurringTemplateInput,
  CreateTaskInput,
  DesktopApi,
  LogFocusSessionInput,
  RolloverSummary,
  TaskLifecycle,
  TrayTimerPayload,
  UpdateTaskInput,
} from './types';

const api: DesktopApi = {
  getTasksForDate: (date: string) => ipcRenderer.invoke('tasks:getForDate', date),
  getUpcomingTasks: (fromDate: string) => ipcRenderer.invoke('tasks:getUpcoming', fromDate),
  getArchiveTasks: () => ipcRenderer.invoke('tasks:getArchive'),
  createTask: (input: CreateTaskInput) => ipcRenderer.invoke('tasks:create', input),
  updateTask: (id: string, input: UpdateTaskInput) => ipcRenderer.invoke('tasks:update', id, input),
  deleteTask: (id: string) => ipcRenderer.invoke('tasks:delete', id),
  toggleTaskStatus: (id: string) => ipcRenderer.invoke('tasks:toggleStatus', id),
  reviveTask: (id: string, targetDate: string) => ipcRenderer.invoke('tasks:revive', id, targetDate),

  addSubtask: (taskId: string, title: string) => ipcRenderer.invoke('subtasks:add', taskId, title),
  toggleSubtask: (subtaskId: string) => ipcRenderer.invoke('subtasks:toggle', subtaskId),
  deleteSubtask: (subtaskId: string) => ipcRenderer.invoke('subtasks:delete', subtaskId),

  getRecurringTemplates: () => ipcRenderer.invoke('recurring:list'),
  createRecurringTemplate: (input: CreateRecurringTemplateInput) =>
    ipcRenderer.invoke('recurring:create', input),
  toggleRecurringTemplate: (id: string) => ipcRenderer.invoke('recurring:toggle', id),
  deleteRecurringTemplate: (id: string) => ipcRenderer.invoke('recurring:delete', id),

  runDailyRollover: (todayDate?: string) => ipcRenderer.invoke('rollover:run', todayDate),

  logFocusSession: (input: LogFocusSessionInput) => ipcRenderer.invoke('focus:log', input),
  getFocusSessionsForDate: (date: string) => ipcRenderer.invoke('focus:getForDate', date),
  updateTrayTimer: (payload: TrayTimerPayload) => ipcRenderer.invoke('tray:updateTimer', payload),
  notify: (title: string, body: string) => ipcRenderer.invoke('app:notify', title, body),

  getAnalytics: (todayDate: string) => ipcRenderer.invoke('analytics:get', todayDate),

  connectGoogleCalendar: () => ipcRenderer.invoke('gcal:connect'),
  disconnectGoogleCalendar: () => ipcRenderer.invoke('gcal:disconnect'),
  syncGoogleCalendar: (date: string) => ipcRenderer.invoke('gcal:sync', date),
  getCalendarEventsForDate: (date: string) => ipcRenderer.invoke('gcal:getEvents', date),
  getUpcomingCalendarEvents: (afterDate: string) =>
    ipcRenderer.invoke('gcal:getUpcomingEvents', afterDate),
  pushTaskToCalendar: (taskId: string) => ipcRenderer.invoke('gcal:pushTask', taskId),
  createTaskFromEvent: (eventId: string, lifecycle: TaskLifecycle) =>
    ipcRenderer.invoke('gcal:createTaskFromEvent', eventId, lifecycle),

  saveGeminiApiKey: (apiKey: string) => ipcRenderer.invoke('gemini:saveKey', apiKey),
  clearGeminiApiKey: () => ipcRenderer.invoke('gemini:clearKey'),
  getGeminiApiKeyForSync: () => ipcRenderer.invoke('gemini:getKeyForSync'),
  chatWithGemini: (
    message: string,
    history: { role: 'user' | 'assistant'; text: string }[],
    todayDate: string,
  ) => ipcRenderer.invoke('gemini:chat', message, history, todayDate),
  transcribeAudio: (audioBase64: string, mimeType: string) =>
    ipcRenderer.invoke('gemini:transcribeAudio', audioBase64, mimeType),

  getPhoneSyncInfo: () => ipcRenderer.invoke('sync:getInfo'),
  regeneratePairingCode: () => ipcRenderer.invoke('sync:regenerate'),
  mergeCloudSnapshot: (snapshot) => ipcRenderer.invoke('sync:mergeCloud', snapshot),
  exportAllLocalData: () => ipcRenderer.invoke('sync:exportLocal'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (partial: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', partial),
  exportData: (format: 'json' | 'csv') => ipcRenderer.invoke('data:export', format),
  getDatabasePath: () => ipcRenderer.invoke('data:getDbPath'),

  onQuickCapture: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('app:quick-capture', listener);
    return () => ipcRenderer.removeListener('app:quick-capture', listener);
  },
  onRolloverCompleted: (callback: (summary: RolloverSummary) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, summary: RolloverSummary) =>
      callback(summary);
    ipcRenderer.on('app:rollover-completed', listener);
    return () => ipcRenderer.removeListener('app:rollover-completed', listener);
  },
  onTrayTimerToggle: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('tray:toggle-timer', listener);
    return () => ipcRenderer.removeListener('tray:toggle-timer', listener);
  },
  onRemoteSyncUpdate: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('app:remote-sync-update', listener);
    return () => ipcRenderer.removeListener('app:remote-sync-update', listener);
  },
};

contextBridge.exposeInMainWorld('desktopApi', api);
