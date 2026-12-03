import { FC, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import AnalyticsView from 'components/AnalyticsView';
import ArchiveView from 'components/ArchiveView';
import CalendarView from 'components/CalendarView';
import CommandPalette from 'components/CommandPalette';
import FocusModeOverlay from 'components/FocusModeOverlay';
import FocusTimerBar from 'components/FocusTimerBar';
import GeminiChatPanel from 'components/GeminiChatPanel';
import PhoneSyncPanel from 'components/PhoneSyncPanel';
import RecurringView from 'components/RecurringView';
import SettingsView from 'components/SettingsView';
import ShutdownModal from 'components/ShutdownModal';
import Sidebar, { NavTab } from 'components/Sidebar';
import TaskDetailDrawer from 'components/TaskDetailDrawer';
import TodayView from 'components/TodayView';
import { useFocusTimer } from 'hooks/useFocusTimer';
import { desktopApi, syncWithSupabaseCloud } from 'services/desktop-bridge';
import {
  isAndroidNative,
  onFocusNotificationAction,
  showNativeReminderNotification,
} from 'services/focus-mode';
import { startPairedDesktopAutoDiscovery } from 'services/lan-discovery';
import { subscribeSupabaseRealtime } from 'services/supabase-sync';
import { computeScheduledEnd, parseTimeToMinutes } from 'utils/schedule-utils';
import {
  AnalyticsSummary,
  AppSettings,
  CalendarEvent,
  CreateRecurringTemplateInput,
  CreateTaskInput,
  FocusSession,
  RecurringTemplate,
  Task,
  TaskLifecycle,
  TaskStatus,
  UpdateTaskInput,
} from 'shared/types';
import { getTodayDateString } from 'utils/task-parser';
import { isActiveTaskStatus } from 'utils/task-status';

const THEME_STORAGE_KEY = 'focusflow_theme';

function getInitialTheme(): 'dark' | 'light' {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

const INITIAL_SETTINGS: AppSettings = {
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
  theme: getInitialTheme(),
};

const App: FC = () => {
  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [archiveTasks, setArchiveTasks] = useState<Task[]>([]);
  const [recurringTemplates, setRecurringTemplates] = useState<RecurringTemplate[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [upcomingCalendarEvents, setUpcomingCalendarEvents] = useState<CalendarEvent[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [focusModeOpen, setFocusModeOpen] = useState(false);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const firedMobileRemindersRef = useRef<Set<string>>(new Set());

  const refreshAll = useCallback(
    async (date: string = selectedDate) => {
      const [t, arch, rec, cal, upcomingCal, sess, sets, stats] = await Promise.all([
        desktopApi.getTasksForDate(date),
        desktopApi.getArchiveTasks(),
        desktopApi.getRecurringTemplates(),
        desktopApi.getCalendarEventsForDate(date),
        desktopApi.getUpcomingCalendarEvents(date),
        desktopApi.getFocusSessionsForDate(date),
        desktopApi.getSettings(),
        desktopApi.getAnalytics(getTodayDateString()),
      ]);
      setTasks(t);
      setArchiveTasks(arch);
      setRecurringTemplates(rec);
      setCalendarEvents(cal);
      setUpcomingCalendarEvents(upcomingCal);
      setFocusSessions(sess);
      setSettings(sets);
      setAnalytics(stats);
    },
    [selectedDate],
  );

  const timer = useFocusTimer(
    settings.pomodoroFocusMinutes,
    settings.pomodoroBreakMinutes,
    () => {
      void refreshAll();
    },
  );

  // Sync light/dark theme class on <html> before paint with 0ms transition delay
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    // Force synchronous reflow so all elements snap instantaneously with transition: none
    void root.offsetHeight;
    root.classList.remove('theme-switching');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, settings.theme);
    } catch {
      // ignore storage errors
    }
  }, [settings.theme]);

  // Initial load + rollover + Supabase cloud sync
  useEffect(() => {
    void (async () => {
      const today = getTodayDateString();
      await desktopApi.runDailyRollover(today);
      await refreshAll(selectedDate);
      await syncWithSupabaseCloud();
      await refreshAll(selectedDate);
    })();
  }, [refreshAll, selectedDate]);

  // Listen to Electron global shortcut, midnight rollover, LAN sync, and Supabase Realtime
  useEffect(() => {
    const unsubQuick = desktopApi.onQuickCapture(() => setCommandOpen(true));
    const unsubRollover = desktopApi.onRolloverCompleted((summary) => {
      setSelectedDate(summary.date);
      void refreshAll(summary.date);
    });
    const unsubRemote = desktopApi.onRemoteSyncUpdate(() => {
      void refreshAll();
    });
    const unsubCloud = subscribeSupabaseRealtime(() => {
      void syncWithSupabaseCloud({ pullOnly: true }).then(() => refreshAll());
    });
    const unsubLanDiscovery = startPairedDesktopAutoDiscovery(() => {
      void refreshAll();
    });
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void syncWithSupabaseCloud({ pullOnly: true }).then(() => refreshAll());
      }
    };
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncWithSupabaseCloud({ pullOnly: true }).then(() => refreshAll());
      }
    }, 30_000);
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    return () => {
      unsubQuick();
      unsubRollover();
      unsubRemote();
      unsubCloud();
      unsubLanDiscovery();
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, [refreshAll]);

  // Global Android notification "✓ Yes, Done" handler (works even outside Focus Mode)
  useEffect(() => {
    if (!isAndroidNative) {
      return;
    }
    return onFocusNotificationAction((evt) => {
      if (evt.action === 'complete' && evt.taskId) {
        const targetId = evt.taskId;
        setTasks((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, status: 'completed', completedAt: new Date().toISOString() }
              : t,
          ),
        );
        void desktopApi.updateTask(targetId, { status: 'completed' }).then(() => refreshAll());
      }
    });
  }, [refreshAll]);

  // Mobile/Browser OS-level task reminders (Desktop uses native Electron main-process OS notifications)
  useEffect(() => {
    if (window.desktopApi) {
      return;
    }
    const checkReminders = () => {
      const now = new Date();
      const today = getTodayDateString();
      if (selectedDate !== today) {
        return;
      }
      const nowMin = now.getHours() * 60 + now.getMinutes();
      for (const task of tasks) {
        if (!isActiveTaskStatus(task.status) || !task.scheduledStart) {
          continue;
        }
        const startMin = parseTimeToMinutes(task.scheduledStart);
        if (startMin === null) continue;
        const diff = startMin - nowMin;

        if (diff === 5 || diff === 4) {
          const key = `${today}:${task.id}:pre`;
          if (!firedMobileRemindersRef.current.has(key)) {
            firedMobileRemindersRef.current.add(key);
            void desktopApi.notify(`Upcoming in ${diff}m · ${task.scheduledStart}`, task.title);
          }
        } else if (diff === 0) {
          const key = `${today}:${task.id}:start`;
          if (!firedMobileRemindersRef.current.has(key)) {
            firedMobileRemindersRef.current.add(key);
            void desktopApi.notify(`Starting now · ${task.scheduledStart}`, task.title);
          }
        }

        // Near-end check-in (2m before scheduled end): OS-level notification asking if task is done
        const endStr = computeScheduledEnd(
          task.scheduledStart,
          task.estimatedMinutes,
          task.scheduledEnd,
        );
        const endMin = parseTimeToMinutes(endStr);
        if (endMin !== null && endMin > startMin && endStr) {
          const endDiff = endMin - nowMin;
          if (endDiff >= 0 && endDiff <= 2) {
            const endKey = `${today}:${task.id}:end`;
            if (!firedMobileRemindersRef.current.has(endKey)) {
              firedMobileRemindersRef.current.add(endKey);
              if (isAndroidNative) {
                void showNativeReminderNotification(
                  `Wrapping up · ${endStr}`,
                  `Did you finish "${task.title}"?`,
                  { taskId: task.id, showDoneAction: true },
                );
              } else {
                void desktopApi.notify(
                  `Wrapping up · ${endStr}`,
                  `Did you finish "${task.title}"?`,
                );
              }
            }
          }
        }
      }
    };
    checkReminders();
    const id = window.setInterval(checkReminders, 30_000);
    return () => clearInterval(id);
  }, [tasks, selectedDate]);

  // In-app Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setCommandOpen(false);
        setShutdownOpen(false);
        setSelectedTaskId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;
  const pendingTasks = tasks.filter((t) => isActiveTaskStatus(t.status));

  const handleCreateTask = async (input: CreateTaskInput) => {
    await desktopApi.createTask(input);
    await refreshAll();
  };

  const handleUpdateTask = async (id: string, input: UpdateTaskInput) => {
    await desktopApi.updateTask(id, input);
    await refreshAll();
  };

  const handleChangeStatus = async (id: string, status: TaskStatus) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status,
              completedAt: status === 'completed' ? t.completedAt ?? new Date().toISOString() : null,
            }
          : t,
      ),
    );
    await desktopApi.updateTask(id, { status });
    await refreshAll();
  };

  const handleStartTimer = (task: Task | null) => {
    timer.startForTask(task);
    if (task && task.status === 'pending') {
      void handleChangeStatus(task.id, 'in_progress');
    }
  };

  const handleToggleStatus = async (id: string) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status: t.status === 'completed' ? 'pending' : 'completed',
              completedAt: t.status === 'completed' ? null : new Date().toISOString(),
            }
          : t,
      ),
    );
    await desktopApi.toggleTaskStatus(id);
    await refreshAll();
  };

  const handleToggleTopThree = async (task: Task) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, isTopThree: !t.isTopThree } : t)),
    );
    await desktopApi.updateTask(task.id, { isTopThree: !task.isTopThree });
    await refreshAll();
  };

  const handleDeleteTask = async (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    if (selectedTaskId === id) {
      setSelectedTaskId(null);
    }
    await desktopApi.deleteTask(id);
    await refreshAll();
  };

  const handleReviveTask = async (id: string) => {
    await desktopApi.reviveTask(id, getTodayDateString());
    await refreshAll();
  };

  const handleAddSubtask = async (taskId: string, title: string) => {
    await desktopApi.addSubtask(taskId, title);
    await refreshAll();
  };

  const handleToggleSubtask = async (subtaskId: string) => {
    await desktopApi.toggleSubtask(subtaskId);
    await refreshAll();
  };

  const handleDeleteSubtask = async (subtaskId: string) => {
    await desktopApi.deleteSubtask(subtaskId);
    await refreshAll();
  };

  const handleCreateRecurring = async (input: CreateRecurringTemplateInput) => {
    await desktopApi.createRecurringTemplate(input);
    await desktopApi.runDailyRollover(selectedDate);
    await refreshAll();
  };

  const handleToggleRecurring = async (id: string) => {
    await desktopApi.toggleRecurringTemplate(id);
    await refreshAll();
  };

  const handleDeleteRecurring = async (id: string) => {
    await desktopApi.deleteRecurringTemplate(id);
    await refreshAll();
  };

  const handleSyncCalendar = async () => {
    setSyncingCalendar(true);
    await desktopApi.syncGoogleCalendar(selectedDate);
    await refreshAll();
    setSyncingCalendar(false);
  };

  const handlePushTaskToCalendar = async (taskId: string): Promise<string | null> => {
    const res = await desktopApi.pushTaskToCalendar(taskId);
    await refreshAll();
    return res.error ?? null;
  };

  const handleCreateTaskFromEvent = async (eventId: string, lifecycle: TaskLifecycle) => {
    await desktopApi.createTaskFromEvent(eventId, lifecycle);
    await refreshAll();
  };

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const updated = await desktopApi.updateSettings(partial);
    setSettings(updated);
  };

  const handleToggleTheme = () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    // Update optimistically for instant 0ms toggle without waiting for IPC roundtrip
    setSettings((prev) => ({ ...prev, theme: nextTheme }));
    void handleUpdateSettings({ theme: nextTheme });
  };

  const isWindowsDesktop =
    typeof navigator !== 'undefined' && /win/i.test(navigator.platform || navigator.userAgent);

  return (
    <div className="h-screen w-screen bg-zinc-50 dark:bg-[#0c0d10] text-zinc-900 dark:text-zinc-100 flex flex-col overflow-hidden">
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onOpenShutdown={() => setShutdownOpen(true)}
          onEnterFocusMode={() => setFocusModeOpen(true)}
          onToggleTheme={handleToggleTheme}
          todayPendingCount={pendingTasks.length}
          settings={settings}
        />

        <main className="flex-1 flex flex-col overflow-hidden">
          {/* Top drag strip for desktop (36px on Windows to clear titleBarOverlay controls) */}
          <div
            className={`hidden md:block ${isWindowsDesktop ? 'h-9' : 'h-5'} drag-region shrink-0`}
          />

          {/* Clean mobile top header bar below Android status bar */}
          <header className="md:hidden flex items-center justify-between px-4 py-2.5 bg-white dark:bg-[#12141a] border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
            <div className="flex items-center gap-2">
              <img src="./app-icon.png" alt="FocusFlow" className="w-6 h-6 rounded-md" />
              <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">FocusFlow</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFocusModeOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-semibold"
              >
                Focus Mode
              </button>
              <button
                type="button"
                onClick={handleToggleTheme}
                className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] font-medium text-zinc-600 dark:text-zinc-300"
              >
                {settings.theme === 'dark' ? 'Light' : 'Dark'}
              </button>
            </div>
          </header>

          <div className="flex-1 flex overflow-hidden">
            {activeTab === 'today' && (
              <TodayView
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                tasks={tasks}
                calendarEvents={calendarEvents}
                upcomingCalendarEvents={upcomingCalendarEvents}
                focusSessions={focusSessions}
                activeTimerTaskId={timer.state.isRunning ? timer.state.activeTask?.id ?? null : null}
                settings={settings}
                syncingCalendar={syncingCalendar}
                onCreateTask={handleCreateTask}
                onToggleStatus={handleToggleStatus}
                onChangeStatus={handleChangeStatus}
                onSelectTask={(task) => setSelectedTaskId(task.id)}
                onStartTimer={(task) => handleStartTimer(task)}
                onToggleTopThree={handleToggleTopThree}
                onDeleteTask={handleDeleteTask}
                onSyncCalendar={handleSyncCalendar}
                onCreateTaskFromEvent={handleCreateTaskFromEvent}
                onScheduleTaskInSlot={async (taskId, start, end) => {
                  await handleUpdateTask(taskId, {
                    scheduledStart: start,
                    scheduledEnd: end,
                  });
                }}
                onRefreshAll={() => refreshAll()}
                onGoToSettings={() => setActiveTab('settings')}
              />
            )}

            {activeTab === 'calendar' && (
              <CalendarView
                selectedDate={selectedDate}
                onJumpToDate={(date) => {
                  setSelectedDate(date);
                  setActiveTab('today');
                }}
              />
            )}

            {activeTab === 'recurring' && (
              <RecurringView
                templates={recurringTemplates}
                onCreate={handleCreateRecurring}
                onToggle={handleToggleRecurring}
                onDelete={handleDeleteRecurring}
              />
            )}

            {activeTab === 'archive' && (
              <ArchiveView
                tasks={archiveTasks}
                onRevive={handleReviveTask}
                onDelete={handleDeleteTask}
              />
            )}

            {activeTab === 'analytics' && <AnalyticsView analytics={analytics} />}

            {activeTab === 'ai' && (
              <div
                className={`flex-1 flex flex-col max-w-3xl mx-auto w-full overflow-hidden ${
                  timer.state.isRunning ? 'pb-0' : 'pb-14'
                } md:pb-0`}
              >
                <div className="px-5 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
                  <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100">
                    Gemini AI Assistant
                  </h1>
                  <p className="text-xs text-zinc-500">
                    Chat naturally to add day-bound, carry-over, or recurring tasks directly.
                  </p>
                </div>
                <GeminiChatPanel
                  todayDate={selectedDate}
                  geminiConfigured={settings.geminiConfigured}
                  onTasksMutated={() => refreshAll()}
                  onOpenSettings={() => setActiveTab('settings')}
                />
              </div>
            )}

            {activeTab === 'sync' && (
              <div className="flex-1 flex flex-col max-w-2xl mx-auto w-full overflow-hidden pb-14 md:pb-0">
                <div className="px-5 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
                  <h1 className="text-lg sm:text-xl font-bold text-zinc-900 dark:text-zinc-100">
                    Desktop ↔ Phone Live Sync
                  </h1>
                  <p className="text-xs text-zinc-500">
                    Sync anywhere via Supabase Cloud or pair over local Wi-Fi.
                  </p>
                </div>
                <PhoneSyncPanel onSynced={() => refreshAll()} />
              </div>
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onCalendarChanged={handleSyncCalendar}
              />
            )}
          </div>
        </main>
      </div>

      {/* Persistent Focus Timer Dock — hidden on mobile secondary tabs unless a timer is actively running */}
      <div
        className={`${
          !timer.state.isRunning && (activeTab === 'ai' || activeTab === 'sync' || activeTab === 'settings')
            ? 'hidden md:block'
            : 'mb-14 md:mb-0'
        }`}
      >
        <FocusTimerBar
          timer={timer.state}
          pendingTasks={pendingTasks}
          onSetMode={timer.setMode}
          onSelectPreset={timer.selectPresetMinutes}
          onSelectTask={timer.setActiveTask}
          onStart={() => handleStartTimer(timer.state.activeTask)}
          onTogglePause={timer.togglePause}
          onStopAndLog={() => void timer.stopAndLog()}
          onMarkFinishedComplete={(taskId) => void handleToggleStatus(taskId)}
          onToggleSubtask={(subId) => void handleToggleSubtask(subId)}
          onExtendMinutes={timer.extendMinutes}
          onStartBreak={timer.startBreak}
          onDismissPrompt={timer.dismissPrompt}
        />
      </div>

      {/* Slide-over Task Inspector */}
      <TaskDetailDrawer
        task={selectedTask}
        googleConnected={settings.googleConnected}
        dayTasks={tasks}
        onClose={() => setSelectedTaskId(null)}
        onUpdate={handleUpdateTask}
        onDelete={handleDeleteTask}
        onStartTimer={(task) => handleStartTimer(task)}
        onAddSubtask={handleAddSubtask}
        onToggleSubtask={handleToggleSubtask}
        onDeleteSubtask={handleDeleteSubtask}
        onPushToCalendar={handlePushTaskToCalendar}
      />

      {/* Cmd+K / Global Quick Capture */}
      <CommandPalette
        open={commandOpen}
        todayDate={selectedDate}
        onClose={() => setCommandOpen(false)}
        onCreateTask={handleCreateTask}
      />

      {/* End-of-Day Shutdown Review */}
      <ShutdownModal
        open={shutdownOpen}
        tasks={tasks}
        focusSessions={focusSessions}
        onClose={() => setShutdownOpen(false)}
        onConvertToCarryOver={async (id) => {
          await handleUpdateTask(id, { lifecycle: 'carry_over' });
        }}
      />

      {/* Distraction-Free Focus Mode (Android DND + Screen Pinning + Today & Pomodoro only) */}
      <FocusModeOverlay
        open={focusModeOpen}
        pendingTasks={pendingTasks}
        completedCount={tasks.filter((t) => t.status === 'completed').length}
        timer={timer.state}
        onExit={() => setFocusModeOpen(false)}
        onSelectTask={timer.setActiveTask}
        onToggleTaskStatus={handleToggleStatus}
        onSetMode={timer.setMode}
        onSelectPreset={timer.selectPresetMinutes}
        onStart={(task) => handleStartTimer(task)}
        onTogglePause={timer.togglePause}
        onStopAndLog={() => void timer.stopAndLog()}
        onStartBreak={timer.startBreak}
      />
    </div>
  );
};

export default App;
