import { FC, useCallback, useEffect, useState } from 'react';
import AnalyticsView from 'components/AnalyticsView';
import ArchiveView from 'components/ArchiveView';
import CommandPalette from 'components/CommandPalette';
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
import { desktopApi } from 'services/desktop-bridge';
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
  UpdateTaskInput,
} from 'shared/types';
import { getTodayDateString } from 'utils/task-parser';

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
  theme: 'dark',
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
  const [syncingCalendar, setSyncingCalendar] = useState(false);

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
        desktopApi.getAnalytics(date),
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

  // Sync light/dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Initial load + rollover
  useEffect(() => {
    void (async () => {
      const today = getTodayDateString();
      await desktopApi.runDailyRollover(today);
      await refreshAll(selectedDate);
    })();
  }, [refreshAll, selectedDate]);

  // Listen to Electron global shortcut, midnight rollover, and live LAN phone sync
  useEffect(() => {
    const unsubQuick = desktopApi.onQuickCapture(() => setCommandOpen(true));
    const unsubRollover = desktopApi.onRolloverCompleted((summary) => {
      setSelectedDate(summary.date);
      void refreshAll(summary.date);
    });
    const unsubRemote = desktopApi.onRemoteSyncUpdate(() => {
      void refreshAll();
    });
    return () => {
      unsubQuick();
      unsubRollover();
      unsubRemote();
    };
  }, [refreshAll]);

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
  const pendingTasks = tasks.filter((t) => t.status === 'pending');

  const handleCreateTask = async (input: CreateTaskInput) => {
    await desktopApi.createTask(input);
    await refreshAll();
  };

  const handleUpdateTask = async (id: string, input: UpdateTaskInput) => {
    await desktopApi.updateTask(id, input);
    await refreshAll();
  };

  const handleToggleStatus = async (id: string) => {
    await desktopApi.toggleTaskStatus(id);
    await refreshAll();
  };

  const handleToggleTopThree = async (task: Task) => {
    await desktopApi.updateTask(task.id, { isTopThree: !task.isTopThree });
    await refreshAll();
  };

  const handleDeleteTask = async (id: string) => {
    await desktopApi.deleteTask(id);
    if (selectedTaskId === id) {
      setSelectedTaskId(null);
    }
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
    void handleUpdateSettings({ theme: nextTheme });
  };

  return (
    <div className="h-screen w-screen bg-zinc-50 dark:bg-[#0c0d10] text-zinc-900 dark:text-zinc-100 flex flex-col overflow-hidden">
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onOpenShutdown={() => setShutdownOpen(true)}
          onToggleTheme={handleToggleTheme}
          todayPendingCount={pendingTasks.length}
          settings={settings}
        />

        <main className="flex-1 flex flex-col overflow-hidden">
          {/* Top macOS drag strip for desktop */}
          <div className="hidden md:block h-5 drag-region shrink-0" />

          {/* Clean mobile top header bar below Android status bar */}
          <header className="md:hidden flex items-center justify-between px-4 py-2.5 bg-white dark:bg-[#12141a] border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
            <div className="flex items-center gap-2">
              <img src="./app-icon.png" alt="FocusFlow" className="w-6 h-6 rounded-md" />
              <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">FocusFlow</span>
            </div>
            <button
              type="button"
              onClick={handleToggleTheme}
              className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] font-medium text-zinc-600 dark:text-zinc-300"
            >
              {settings.theme === 'dark' ? 'Light' : 'Dark'}
            </button>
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
                onSelectTask={(task) => setSelectedTaskId(task.id)}
                onStartTimer={(task) => timer.startForTask(task)}
                onToggleTopThree={handleToggleTopThree}
                onDeleteTask={handleDeleteTask}
                onSyncCalendar={handleSyncCalendar}
                onCreateTaskFromEvent={handleCreateTaskFromEvent}
                onRefreshAll={() => refreshAll()}
                onGoToSettings={() => setActiveTab('settings')}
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
              <div className="flex-1 flex flex-col max-w-3xl mx-auto w-full pb-14 md:pb-0">
                <div className="px-6 pt-5 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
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
              <div className="flex-1 flex flex-col max-w-2xl mx-auto w-full pb-14 md:pb-0">
                <div className="px-6 pt-5 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
                    Desktop ↔ Phone Live Sync
                  </h1>
                  <p className="text-xs text-zinc-500">
                    Pair your Android phone and Mac over local Wi-Fi — zero accounts required.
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

      {/* Persistent Focus Timer Dock */}
      <div className="mb-12 md:mb-0">
        <FocusTimerBar
          timer={timer.state}
          pendingTasks={pendingTasks}
          onSetMode={timer.setMode}
          onSelectPreset={timer.selectPresetMinutes}
          onSelectTask={timer.setActiveTask}
          onStart={() => timer.startForTask(timer.state.activeTask)}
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
        onClose={() => setSelectedTaskId(null)}
        onUpdate={handleUpdateTask}
        onDelete={handleDeleteTask}
        onStartTimer={(task) => timer.startForTask(task)}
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
    </div>
  );
};

export default App;
