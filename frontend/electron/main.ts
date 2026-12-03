import fs from 'fs';
import path from 'path';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  Tray,
} from 'electron';
import { LocalDatabase } from './db/database';
import { getLocalDateString, TaskRepository } from './db/task-repository';
import { computeScheduledEnd, parseTimeToMinutes } from './services/schedule-utils';
import { GeminiAssistantService } from './services/gemini-ai';
import { GoogleCalendarService } from './services/google-calendar';
import { LanSyncServer } from './services/lan-sync-server';
import {
  AppSettings,
  CreateRecurringTemplateInput,
  CreateTaskInput,
  LogFocusSessionInput,
  TaskLifecycle,
  TrayTimerPayload,
  UpdateTaskInput,
} from './types';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: LocalDatabase | null = null;
let repo: TaskRepository | null = null;
let gcal: GoogleCalendarService | null = null;
let gemini: GeminiAssistantService | null = null;
let lanSync: LanSyncServer | null = null;
let isQuitting = false;
let lastRolloverDate = '';

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

function getAppIconPath(): string {
  return path.join(__dirname, '..', 'assets', 'app-icon.png');
}

function createTrayIcon(): Electron.NativeImage {
  if (process.platform === 'darwin') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">
      <circle cx="9" cy="9" r="7" fill="none" stroke="black" stroke-width="1.6"/>
      <path d="M6 9.2 L8.2 11.4 L12.4 6.8" fill="none" stroke="black" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
    const img = nativeImage.createFromDataURL(
      `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    );
    img.setTemplateImage(true);
    return img;
  }

  // Windows & Linux system trays require raster PNG/ICO images rather than template SVGs
  const iconPath = getAppIconPath();
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  }
  return nativeImage.createEmpty();
}

function showMainWindow(): void {
  if (!mainWindow) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function updateTrayMenu(timerState?: TrayTimerPayload): void {
  if (!tray) {
    return;
  }
  const timerLabel = timerState?.active
    ? `${timerState.isPaused ? 'Resume' : 'Pause'} Timer (${timerState.formattedTime})`
    : 'No Active Timer';

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open FocusFlow',
      click: () => showMainWindow(),
    },
    {
      label: 'Quick Capture Task',
      accelerator: 'CommandOrControl+Shift+Space',
      click: () => {
        showMainWindow();
        mainWindow?.webContents.send('app:quick-capture');
      },
    },
    { type: 'separator' },
    {
      label: timerLabel,
      enabled: Boolean(timerState?.active),
      click: () => {
        mainWindow?.webContents.send('tray:toggle-timer');
      },
    },
    { type: 'separator' },
    {
      label: 'Quit FocusFlow',
      accelerator: 'CommandOrControl+Q',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  if (timerState?.active) {
    const prefix = timerState.isPaused ? '⏸ ' : '● ';
    const shortTitle =
      timerState.title.length > 18 ? `${timerState.title.slice(0, 17)}…` : timerState.title;
    if (process.platform === 'darwin') {
      tray.setTitle(` ${prefix}${timerState.formattedTime} ${shortTitle}`);
    }
    tray.setToolTip(`FocusFlow · ${timerState.formattedTime} ${timerState.title}`);
  } else {
    if (process.platform === 'darwin') {
      tray.setTitle('');
    }
    tray.setToolTip('FocusFlow — Daily Task & Focus Manager');
  }
}

function createTray(): void {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('FocusFlow — Daily Task & Focus Manager');
  updateTrayMenu();
  if (process.platform === 'win32') {
    tray.on('click', () => showMainWindow());
  }
  tray.on('double-click', () => showMainWindow());
}

function createMainWindow(): void {
  const iconPath = getAppIconPath();
  const appIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  const theme = repo?.getSettings().theme ?? 'dark';
  nativeTheme.themeSource = theme;

  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const bg = theme === 'light' ? '#fafafa' : '#0c0d10';

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    icon: appIcon,
    autoHideMenuBar: !isMac,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 16, y: 16 },
        }
      : isWin
        ? {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: {
              color: bg,
              symbolColor: theme === 'light' ? '#18181b' : '#e4e4e7',
              height: 36,
            },
          }
        : {}),
    backgroundColor: bg,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (appIcon && process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(appIcon);
  }

  if (DEV_SERVER_URL) {
    void mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
}

function registerGlobalShortcut(shortcut: string): void {
  globalShortcut.unregisterAll();
  if (!shortcut) {
    return;
  }
  try {
    globalShortcut.register(shortcut, () => {
      showMainWindow();
      mainWindow?.webContents.send('app:quick-capture');
    });
  } catch {
    // Ignore invalid shortcut strings
  }
}

function applyLaunchAtLogin(enabled: boolean): void {
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: enabled,
    });
  }
}

function notifySyncedMutation(): void {
  lanSync?.broadcastDataChanged();
}

function startBackgroundSchedulers(): void {
  if (!repo) {
    return;
  }
  const checkRollover = () => {
    if (!repo) {
      return;
    }
    const today = getLocalDateString();
    if (today !== lastRolloverDate) {
      lastRolloverDate = today;
      const summary = repo.runDailyRollover(today);
      mainWindow?.webContents.send('app:rollover-completed', summary);
      lanSync?.broadcastDataChanged();
      if (summary.carriedOverCount > 0 || summary.expiredCount > 0) {
        new Notification({
          title: 'Daily Rollover Complete',
          body: `${summary.carriedOverCount} carried over, ${summary.expiredCount} day-bound expired, ${summary.spawnedRecurringCount} recurring ready.`,
        }).show();
      }
    }
  };

  checkRollover();
  setInterval(checkRollover, 60_000);

  // Task reminder notifications: alert 5 minutes before start and at start time
  const firedReminders = new Set<string>();
  const checkTaskReminders = () => {
    if (!repo || !Notification.isSupported()) {
      return;
    }
    const now = new Date();
    const today = getLocalDateString(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const todayTasks = repo.getTasksForDate(today);

    for (const task of todayTasks) {
      if ((task.status !== 'pending' && task.status !== 'in_progress') || !task.scheduledStart) {
        continue;
      }
      const match = /^(\d{1,2}):(\d{2})$/.exec(task.scheduledStart.trim());
      if (!match) {
        continue;
      }
      const startMin = Number(match[1]) * 60 + Number(match[2]);
      const diff = startMin - nowMin;

      if (diff === 5 || diff === 4) {
        const key = `${today}:${task.id}:pre`;
        if (!firedReminders.has(key)) {
          firedReminders.add(key);
          const n = new Notification({
            title: `Upcoming in ${diff}m · ${task.scheduledStart}`,
            body: task.title,
          });
          n.on('click', () => showMainWindow());
          n.show();
        }
      } else if (diff === 0) {
        const key = `${today}:${task.id}:start`;
        if (!firedReminders.has(key)) {
          firedReminders.add(key);
          const n = new Notification({
            title: `Starting now · ${task.scheduledStart}`,
            body: task.title,
          });
          n.on('click', () => showMainWindow());
          n.show();
        }
      }

      // Near-end check-in: 2 minutes before scheduled end, ask if task is done
      const endStr = computeScheduledEnd(
        task.scheduledStart,
        task.estimatedMinutes,
        task.scheduledEnd,
      );
      const endMin = parseTimeToMinutes(endStr);
      if (endMin !== null && endMin > startMin) {
        const endDiff = endMin - nowMin;
        if (endDiff >= 0 && endDiff <= 2) {
          const endKey = `${today}:${task.id}:end`;
          if (!firedReminders.has(endKey)) {
            firedReminders.add(endKey);
            const n = new Notification({
              title: `Wrapping up · ${endStr}`,
              body: `Did you finish "${task.title}"?`,
              ...(process.platform === 'darwin'
                ? {
                    actions: [
                      { type: 'button' as const, text: 'Yes, Mark Done' },
                      { type: 'button' as const, text: 'Not Yet' },
                    ],
                  }
                : {}),
            });
            n.on('action', (_evt, actionIndex) => {
              if (actionIndex === 0 && repo) {
                repo.updateTask(task.id, { status: 'completed' });
                notifySyncedMutation();
                mainWindow?.webContents.send('app:remote-sync-update');
              }
            });
            n.on('click', () => showMainWindow());
            n.show();
          }
        }
      }
    }
  };
  checkTaskReminders();
  setInterval(checkTaskReminders, 30_000);

  setInterval(() => {
    if (!repo || !gcal) {
      return;
    }
    const settings = repo.getSettings();
    if (settings.googleConnected) {
      void gcal.syncDate(getLocalDateString());
    }
  }, 5 * 60_000);
}

function registerIpcHandlers(): void {
  ipcMain.handle('tasks:getForDate', (_e, date: string) => repo!.getTasksForDate(date));
  ipcMain.handle('tasks:getUpcoming', (_e, fromDate: string) => repo!.getUpcomingTasks(fromDate));
  ipcMain.handle('tasks:getArchive', () => repo!.getArchiveTasks());
  ipcMain.handle('tasks:create', (_e, input: CreateTaskInput) => {
    const task = repo!.createTask(input);
    notifySyncedMutation();
    return task;
  });
  ipcMain.handle('tasks:update', (_e, id: string, input: UpdateTaskInput) => {
    const task = repo!.updateTask(id, input);
    notifySyncedMutation();
    return task;
  });
  ipcMain.handle('tasks:delete', (_e, id: string) => {
    repo!.deleteTask(id);
    notifySyncedMutation();
  });
  ipcMain.handle('tasks:toggleStatus', (_e, id: string) => {
    const task = repo!.toggleTaskStatus(id);
    notifySyncedMutation();
    return task;
  });
  ipcMain.handle('tasks:revive', (_e, id: string, targetDate: string) => {
    const task = repo!.reviveTask(id, targetDate);
    notifySyncedMutation();
    return task;
  });

  ipcMain.handle('subtasks:add', (_e, taskId: string, title: string) => {
    const sub = repo!.addSubtask(taskId, title);
    notifySyncedMutation();
    return sub;
  });
  ipcMain.handle('subtasks:toggle', (_e, subtaskId: string) => {
    const sub = repo!.toggleSubtask(subtaskId);
    notifySyncedMutation();
    return sub;
  });
  ipcMain.handle('subtasks:delete', (_e, subtaskId: string) => {
    repo!.deleteSubtask(subtaskId);
    notifySyncedMutation();
  });

  ipcMain.handle('recurring:list', () => repo!.getRecurringTemplates());
  ipcMain.handle('recurring:create', (_e, input: CreateRecurringTemplateInput) => {
    const tpl = repo!.createRecurringTemplate(input);
    notifySyncedMutation();
    return tpl;
  });
  ipcMain.handle('recurring:toggle', (_e, id: string) => {
    const tpl = repo!.toggleRecurringTemplate(id);
    notifySyncedMutation();
    return tpl;
  });
  ipcMain.handle('recurring:delete', (_e, id: string) => {
    repo!.deleteRecurringTemplate(id);
    notifySyncedMutation();
  });

  ipcMain.handle('rollover:run', (_e, todayDate?: string) => repo!.runDailyRollover(todayDate));

  ipcMain.handle('focus:log', (_e, input: LogFocusSessionInput) => {
    const session = repo!.logFocusSession(input);
    notifySyncedMutation();
    return session;
  });
  ipcMain.handle('focus:getForDate', (_e, date: string) => repo!.getFocusSessionsForDate(date));
  ipcMain.handle('tray:updateTimer', (_e, payload: TrayTimerPayload) => {
    updateTrayMenu(payload);
    lanSync?.broadcastTimerState(payload);
  });
  ipcMain.handle('app:notify', (_e, title: string, body: string) => {
    new Notification({ title, body }).show();
  });

  ipcMain.handle('analytics:get', (_e, todayDate: string) => repo!.getAnalytics(todayDate));

  // Google Calendar
  ipcMain.handle('gcal:connect', () => gcal!.connect());
  ipcMain.handle('gcal:disconnect', () => {
    gcal!.disconnect();
  });
  ipcMain.handle('gcal:sync', (_e, date: string) => gcal!.syncDate(date));
  ipcMain.handle('gcal:getEvents', (_e, date: string) => repo!.getCalendarEventsForDate(date));
  ipcMain.handle('gcal:getUpcomingEvents', (_e, afterDate: string) =>
    repo!.getUpcomingCalendarEvents(afterDate),
  );
  ipcMain.handle('gcal:pushTask', (_e, taskId: string) => {
    const task = repo!.getTaskById(taskId);
    if (!task) {
      return { error: 'Task not found' };
    }
    return gcal!.pushTaskToCalendar(task);
  });
  ipcMain.handle('gcal:createTaskFromEvent', (_e, eventId: string, lifecycle: TaskLifecycle) => {
    const task = repo!.createTaskFromCalendarEvent(eventId, lifecycle);
    notifySyncedMutation();
    return task;
  });

  // Gemini AI
  ipcMain.handle('gemini:saveKey', (_e, apiKey: string) => ({
    configured: gemini!.saveApiKey(apiKey),
  }));
  ipcMain.handle('gemini:clearKey', () => {
    gemini!.clearApiKey();
  });
  ipcMain.handle('gemini:getKeyForSync', () => gemini!.getApiKey());
  ipcMain.handle(
    'gemini:chat',
    (
      _e,
      message: string,
      history: { role: 'user' | 'assistant'; text: string }[],
      todayDate: string,
    ) => gemini!.chat(message, history, todayDate),
  );
  ipcMain.handle(
    'gemini:transcribeAudio',
    (_e, audioBase64: string, mimeType: string) =>
      gemini!.transcribeAudio(audioBase64, mimeType),
  );

  // Phone LAN Sync & Cloud Merge
  ipcMain.handle('sync:getInfo', () => lanSync!.getSyncInfo());
  ipcMain.handle('sync:regenerate', () => lanSync!.regeneratePairing());
  ipcMain.handle(
    'sync:mergeCloud',
    (
      _e,
      snapshot: {
        tasks: import('./types').Task[];
        recurringTemplates: import('./types').RecurringTemplate[];
        focusSessions: import('./types').FocusSession[];
      },
    ) => {
      repo!.mergeCloudSnapshot(snapshot);
    },
  );
  ipcMain.handle('sync:exportLocal', () => repo!.exportAllData());

  ipcMain.handle('settings:get', () => ({
    ...repo!.getSettings(),
    geminiConfigured: gemini!.hasApiKey(),
  }));
  ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) => {
    const updated = repo!.updateSettings(partial);
    if (partial.launchAtLogin !== undefined) {
      applyLaunchAtLogin(updated.launchAtLogin);
    }
    if (partial.globalShortcut !== undefined) {
      registerGlobalShortcut(updated.globalShortcut);
    }
    if (partial.theme !== undefined) {
      nativeTheme.themeSource = updated.theme;
      const bg = updated.theme === 'light' ? '#fafafa' : '#0c0d10';
      mainWindow?.setBackgroundColor(bg);
      if (process.platform === 'win32') {
        mainWindow?.setTitleBarOverlay({
          color: bg,
          symbolColor: updated.theme === 'light' ? '#18181b' : '#e4e4e7',
          height: 36,
        });
      }
    }
    return { ...updated, geminiConfigured: gemini!.hasApiKey() };
  });

  ipcMain.handle('data:getDbPath', () => db!.getPath());
  ipcMain.handle('data:export', async (_e, format: 'json' | 'csv') => {
    const exported = repo!.exportAllData();
    const defaultName = `focusflow-backup-${getLocalDateString()}.${format}`;
    const result = await dialog.showSaveDialog({
      title: 'Export FocusFlow Data',
      defaultPath: path.join(app.getPath('downloads'), defaultName),
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    if (format === 'json') {
      fs.writeFileSync(result.filePath, JSON.stringify(exported, null, 2), 'utf-8');
    } else {
      const header =
        'id,title,lifecycle,status,priority,category,scheduledDate,originalDate,estimatedMinutes,actualSeconds';
      const lines = exported.tasks.map((t) =>
        [
          t.id,
          `"${t.title.replace(/"/g, '""')}"`,
          t.lifecycle,
          t.status,
          t.priority,
          t.category,
          t.scheduledDate,
          t.originalDate,
          t.estimatedMinutes,
          t.actualSeconds,
        ].join(','),
      );
      fs.writeFileSync(result.filePath, [header, ...lines].join('\n'), 'utf-8');
    }
    return { path: result.filePath };
  });
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    app.setName('FocusFlow');
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.focusflow.app');
    }
    const dbPath = path.join(app.getPath('userData'), 'focusflow.db');
    db = await LocalDatabase.open(dbPath);
    repo = new TaskRepository(db);
    gcal = new GoogleCalendarService(repo, () => {
      lanSync?.broadcastDataChanged();
      mainWindow?.webContents.send('app:remote-sync-update');
    });
    gemini = new GeminiAssistantService(
      repo,
      () => {
        lanSync?.broadcastDataChanged();
      },
      async (date: string) => {
        if (repo?.getSettings().googleConnected && gcal) {
          await gcal.syncDate(date);
        }
      },
    );
    lanSync = new LanSyncServer(repo, gemini, () => {
      mainWindow?.webContents.send('app:remote-sync-update');
    });
    lanSync.start();

    registerIpcHandlers();
    createTray();
    createMainWindow();

    const settings = repo.getSettings();
    applyLaunchAtLogin(settings.launchAtLogin);
    registerGlobalShortcut(settings.globalShortcut);
    startBackgroundSchedulers();

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    lanSync?.stop();
    db?.close();
  });

  app.on('window-all-closed', () => {
    // Keep running in tray until explicitly quit
  });
}
