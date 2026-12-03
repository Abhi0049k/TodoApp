import { FC, FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Layers,
  Pause,
  PlayCircle,
  Plus,
  RefreshCw,
  Repeat,
  Smartphone,
  Sparkles,
  Star,
  XCircle,
} from 'lucide-react';
import DatePickerPopover from 'components/DatePickerPopover';
import GeminiChatPanel from 'components/GeminiChatPanel';
import PhoneSyncPanel from 'components/PhoneSyncPanel';
import TaskRow from 'components/TaskRow';
import {
  AppSettings,
  CalendarEvent,
  CreateTaskInput,
  FocusSession,
  Task,
  TaskLifecycle,
  TaskStatus,
} from 'shared/types';
import { isActiveTaskStatus } from 'utils/task-status';
import {
  formatIsoTime,
  formatMinutesShort,
  formatReadableDate,
  getTodayDateString,
  parseQuickTaskInput,
} from 'utils/task-parser';
import {
  computeScheduledEnd,
  findScheduleConflicts,
  parseTimeToMinutes,
  recommendTasksForGap,
  ScheduleConflict,
} from 'utils/schedule-utils';

type RightPanelTab = 'schedule' | 'gemini' | 'phone';
type TaskViewMode = 'time' | 'category';
const VIEW_MODE_STORAGE_KEY = 'focusflow_task_view_mode_v1';

interface TodayViewProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  tasks: Task[];
  calendarEvents: CalendarEvent[];
  upcomingCalendarEvents: CalendarEvent[];
  focusSessions: FocusSession[];
  activeTimerTaskId: string | null;
  settings: AppSettings;
  syncingCalendar: boolean;
  onCreateTask: (input: CreateTaskInput) => Promise<void>;
  onToggleStatus: (id: string) => Promise<void>;
  onChangeStatus: (id: string, status: TaskStatus) => Promise<void>;
  onSelectTask: (task: Task) => void;
  onStartTimer: (task: Task) => void;
  onToggleTopThree: (task: Task) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onSyncCalendar: () => Promise<void>;
  onCreateTaskFromEvent: (eventId: string, lifecycle: TaskLifecycle) => Promise<void>;
  onScheduleTaskInSlot: (taskId: string, start: string, end: string) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onGoToSettings: () => void;
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const TodayView: FC<TodayViewProps> = ({
  selectedDate,
  onChangeDate,
  tasks,
  calendarEvents,
  upcomingCalendarEvents,
  focusSessions,
  activeTimerTaskId,
  settings,
  syncingCalendar,
  onCreateTask,
  onToggleStatus,
  onChangeStatus,
  onSelectTask,
  onStartTimer,
  onToggleTopThree,
  onDeleteTask,
  onSyncCalendar,
  onCreateTaskFromEvent,
  onScheduleTaskInSlot,
  onRefreshAll,
  onGoToSettings,
}) => {
  const [quickInput, setQuickInput] = useState('');
  const [defaultLifecycle, setDefaultLifecycle] = useState<TaskLifecycle>('day_bound');
  const [showCompleted, setShowCompleted] = useState(false);
  const [showSidelined, setShowSidelined] = useState(true);
  const [showCancelled, setShowCancelled] = useState(false);
  const [rightTab, setRightTab] = useState<RightPanelTab>('schedule');
  const [mobilePane, setMobilePane] = useState<'tasks' | 'schedule'>('tasks');
  const [viewMode, setViewMode] = useState<TaskViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      return saved === 'category' ? 'category' : 'time';
    } catch {
      return 'time';
    }
  });

  const handleChangeViewMode = (mode: TaskViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const [nowMin, setNowMin] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const d = new Date();
      setNowMin(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const todayStr = getTodayDateString();
  const isToday = selectedDate === todayStr;
  const isPastDate = selectedDate < todayStr;
  const carriedForwardTasks = tasks.filter((t) => t.scheduledDate > selectedDate);
  const expiredTasks = tasks.filter(
    (t) => t.status === 'expired' && t.scheduledDate === selectedDate,
  );
  const pendingTasks = tasks.filter(
    (t) => isActiveTaskStatus(t.status) && t.scheduledDate === selectedDate,
  );
  const inProgressTasks = pendingTasks.filter((t) => t.status === 'in_progress');
  const sidelinedTasks = tasks.filter(
    (t) => t.status === 'sidelined' && t.scheduledDate === selectedDate,
  );
  const cancelledTasks = tasks.filter(
    (t) => t.status === 'cancelled' && t.scheduledDate === selectedDate,
  );
  const completedTasks = tasks.filter(
    (t) => t.status === 'completed' && t.scheduledDate === selectedDate,
  );
  const countableTaskTotal = tasks.filter((t) => t.status !== 'cancelled').length;

  const topThreeTasks = pendingTasks.filter((t) => t.isTopThree);
  const nonTopPending = pendingTasks.filter((t) => !t.isTopThree);
  const dayBoundTasks = nonTopPending.filter((t) => t.lifecycle === 'day_bound');
  const carryOverTasks = nonTopPending.filter((t) => t.lifecycle === 'carry_over');
  const recurringTasks = nonTopPending.filter((t) => t.lifecycle === 'recurring');

  const timedPendingTasks = pendingTasks
    .filter((t) => parseTimeToMinutes(t.scheduledStart) !== null)
    .sort((a, b) => {
      const aMin = parseTimeToMinutes(a.scheduledStart) ?? 0;
      const bMin = parseTimeToMinutes(b.scheduledStart) ?? 0;
      return aMin - bMin || a.priority - b.priority;
    });
  const untimedPendingTasks = pendingTasks
    .filter((t) => parseTimeToMinutes(t.scheduledStart) === null)
    .sort(
      (a, b) =>
        Number(b.status === 'in_progress') - Number(a.status === 'in_progress') ||
        Number(b.isTopThree) - Number(a.isTopThree) ||
        a.priority - b.priority,
    );

  // Compute schedule clashes strictly among upcoming/ongoing time-bound tasks in the tracker
  const conflictsByTaskId = new Map<string, ScheduleConflict[]>();
  if (!isPastDate) {
    for (const t of timedPendingTasks) {
      const startStr = t.scheduledStart;
      const endStr = computeScheduledEnd(t.scheduledStart, t.estimatedMinutes, t.scheduledEnd);
      const endMin = parseTimeToMinutes(endStr);
      if (!startStr || !endStr || endMin === null) continue;
      if (isToday && endMin <= nowMin) continue;
      const conflicts = findScheduleConflicts(startStr, endStr, pendingTasks, [], t.id);
      if (conflicts.length > 0) {
        conflictsByTaskId.set(t.id, conflicts);
      }
    }
  }
  const clashingTaskCount = conflictsByTaskId.size;

  const timeBlockedTasks = tasks
    .filter((t) => t.scheduledStart)
    .sort((a, b) => (a.scheduledStart ?? '').localeCompare(b.scheduledStart ?? ''));

  const totalFocusMinutesToday = Math.round(
    focusSessions.reduce((sum, s) => sum + s.durationSeconds, 0) / 60,
  );
  const remainingEstimatedMinutes = pendingTasks.reduce((sum, t) => sum + t.estimatedMinutes, 0);

  const handleQuickAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    const parsed = parseQuickTaskInput(quickInput, defaultLifecycle, selectedDate);
    await onCreateTask(parsed);
    setQuickInput('');
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
      {/* Mobile Tasks | Schedule Switcher */}
      <div className="lg:hidden flex items-center gap-1 px-4 pt-2.5 pb-1 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('tasks')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            mobilePane === 'tasks'
              ? 'bg-indigo-500 text-white'
              : 'bg-zinc-200/70 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-400'
          }`}
        >
          Tasks ({pendingTasks.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('schedule')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            mobilePane === 'schedule'
              ? 'bg-indigo-500 text-white'
              : 'bg-zinc-200/70 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-400'
          }`}
        >
          Calendar ({calendarEvents.length + upcomingCalendarEvents.length})
        </button>
      </div>

      {/* Left: Daily Tasks Command Center */}
      <div
        className={`${
          mobilePane === 'tasks' ? 'flex-1' : 'hidden lg:block lg:flex-1'
        } overflow-y-auto px-4 sm:px-7 py-5 space-y-6 pb-20 md:pb-6`}
      >
        {/* Header, Date Switcher & Daily Stats */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeDate(shiftDate(selectedDate, -1))}
                title="Previous day"
                className="p-1 rounded-md hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onChangeDate(getTodayDateString())}
                className="text-xs font-semibold uppercase tracking-wider text-indigo-500 dark:text-indigo-400 hover:underline"
              >
                {isToday ? 'Today · Daily Command Center' : 'Jump to Today'}
              </button>
              <button
                type="button"
                onClick={() => onChangeDate(shiftDate(selectedDate, 1))}
                title="Next day"
                className="p-1 rounded-md hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <DatePickerPopover selectedDate={selectedDate} onSelectDate={onChangeDate} />
            </div>
            <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
              {formatReadableDate(selectedDate)}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              <span className="text-zinc-500 dark:text-zinc-400">Done</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {completedTasks.length}/{countableTaskTotal}
              </span>
            </div>
            {inProgressTasks.length > 0 && (
              <div className="px-3 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center gap-1.5">
                <PlayCircle className="w-3.5 h-3.5 text-sky-500" />
                <span className="text-sky-700 dark:text-sky-300">In Progress</span>
                <span className="font-semibold text-sky-900 dark:text-sky-100">
                  {inProgressTasks.length}
                </span>
              </div>
            )}
            <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
              <span className="text-zinc-500 dark:text-zinc-400">Focused</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formatMinutesShort(totalFocusMinutesToday)}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80 flex items-center gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Est. Left</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formatMinutesShort(remainingEstimatedMinutes)}
              </span>
            </div>
          </div>
        </div>

        {/* Quick Add Bar */}
        <form
          onSubmit={handleQuickAdd}
          className="bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800 focus-within:border-indigo-500/70 rounded-xl p-2.5 shadow-xs transition-colors"
        >
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-zinc-400 ml-1 shrink-0" />
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder="Add task... try: Review Q4 deck #work !p1 45m 14:00 @carry-over"
              className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 outline-none"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors"
            >
              Add
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/70">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'day_bound', label: 'Day-Bound', icon: Flame, color: 'text-amber-500 dark:text-amber-300' },
                  { id: 'carry_over', label: 'Carry-Over', icon: ArrowRightCircle, color: 'text-sky-500 dark:text-sky-300' },
                  { id: 'recurring', label: 'Daily Recurring', icon: Repeat, color: 'text-emerald-500 dark:text-emerald-300' },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = defaultLifecycle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDefaultLifecycle(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300 border border-transparent'
                    }`}
                  >
                    <Icon className={`w-3 h-3 ${active ? opt.color : ''}`} />
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <span className="text-[10px] text-zinc-400 dark:text-zinc-500 hidden sm:inline">
              Shortcuts: #tag · !p1–p4 · 30m / 1h · 14:00
            </span>
          </div>
        </form>

        {/* View Switcher: By Time (Chronological) | By Category */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center p-1 rounded-xl bg-zinc-200/70 dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80">
            <button
              type="button"
              onClick={() => handleChangeViewMode('time')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === 'time'
                  ? 'bg-white dark:bg-indigo-500 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              By Time ({timedPendingTasks.length})
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('category')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === 'category'
                  ? 'bg-white dark:bg-indigo-500 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              By Category
            </button>
          </div>
          {viewMode === 'time' && (
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {timedPendingTasks.length} timed · {untimedPendingTasks.length} anytime
            </span>
          )}
        </div>

        {/* Schedule Clash Alert Banner */}
        {clashingTaskCount > 0 && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>
                {clashingTaskCount} {clashingTaskCount === 1 ? 'task has' : 'tasks have'} a time
                clash
              </strong>{' '}
              on this day — tap any highlighted task to adjust its slot.
            </span>
          </div>
        )}

        {viewMode === 'time' ? (
          <>
            {/* Chronological Time-Blocked Timeline */}
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <Clock className="w-3.5 h-3.5" />
                Time-Bound Schedule ({timedPendingTasks.length})
              </h2>
              {timedPendingTasks.length === 0 ? (
                <p className="text-xs text-zinc-500 px-3.5 py-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800">
                  No time-blocked tasks for this day. Add a time like 09:10 in quick-add or edit a task to place it on your timeline.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {timedPendingTasks.map((task, idx) => {
                    const startStr = task.scheduledStart ?? '';
                    const endStr =
                      computeScheduledEnd(
                        task.scheduledStart,
                        task.estimatedMinutes,
                        task.scheduledEnd,
                      ) ?? '';
                    const prev = idx > 0 ? timedPendingTasks[idx - 1] : null;
                    const prevEndStr = prev
                      ? computeScheduledEnd(
                          prev.scheduledStart,
                          prev.estimatedMinutes,
                          prev.scheduledEnd,
                        )
                      : null;
                    const prevEndMin = parseTimeToMinutes(prevEndStr);
                    const currStartMin = parseTimeToMinutes(startStr);
                    const gapMinutes =
                      prevEndMin !== null && currStartMin !== null
                        ? currStartMin - prevEndMin
                        : 0;
                    const gapSuggestions =
                      gapMinutes >= 15 && prevEndStr
                        ? recommendTasksForGap(untimedPendingTasks, gapMinutes, 3)
                        : [];

                    return (
                      <div key={task.id} className="space-y-1.5">
                        {gapMinutes >= 15 && prevEndStr && (
                          <div className="space-y-1.5 pl-2 py-1">
                            <div className="flex items-center gap-2">
                              <span className="w-16 text-right text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
                                {prevEndStr}
                              </span>
                              <div className="flex-1 border-t border-dashed border-zinc-300 dark:border-zinc-800" />
                              <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                                {formatMinutesShort(gapMinutes)} free ({prevEndStr}–{startStr})
                              </span>
                              <div className="flex-1 border-t border-dashed border-zinc-300 dark:border-zinc-800" />
                            </div>
                            {gapSuggestions.length > 0 && (
                              <div className="ml-[74px] flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-500/5 border border-dashed border-emerald-500/30">
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mr-1">
                                  <Sparkles className="w-3 h-3" />
                                  Fit into gap:
                                </span>
                                {gapSuggestions.map((rec) => {
                                  const recEnd =
                                    computeScheduledEnd(prevEndStr, rec.estimatedMinutes) ??
                                    startStr;
                                  return (
                                    <button
                                      key={rec.id}
                                      type="button"
                                      onClick={() =>
                                        void onScheduleTaskInSlot(rec.id, prevEndStr, recEnd)
                                      }
                                      title={`Schedule "${rec.title}" at ${prevEndStr}–${recEnd}`}
                                      className="inline-flex items-center gap-1 max-w-[260px] px-2 py-1 rounded-lg bg-white dark:bg-[#161820] border border-emerald-500/30 hover:border-emerald-400 hover:bg-emerald-500/10 text-[11px] text-zinc-800 dark:text-zinc-200 transition-colors"
                                    >
                                      <Plus className="w-3 h-3 text-emerald-500 shrink-0" />
                                      <span className="truncate">{rec.title}</span>
                                      <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                                        {rec.estimatedMinutes}m
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex items-stretch gap-2.5">
                          <div
                            className={`w-16 shrink-0 flex flex-col items-end justify-center pr-2 border-r-2 ${
                              conflictsByTaskId.has(task.id)
                                ? 'border-rose-500/70'
                                : 'border-indigo-500/40 dark:border-indigo-400/40'
                            }`}
                          >
                            <span
                              className={`text-xs font-mono font-semibold leading-tight ${
                                conflictsByTaskId.has(task.id)
                                  ? 'text-rose-500 dark:text-rose-400'
                                  : 'text-indigo-600 dark:text-indigo-300'
                              }`}
                            >
                              {startStr}
                            </span>
                            {endStr && (
                              <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 leading-tight mt-0.5">
                                {endStr}
                              </span>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <TaskRow
                              task={task}
                              isActiveTimer={activeTimerTaskId === task.id}
                              conflicts={conflictsByTaskId.get(task.id)}
                              onToggleStatus={onToggleStatus}
                              onChangeStatus={onChangeStatus}
                              onSelect={onSelectTask}
                              onStartTimer={onStartTimer}
                              onToggleTopThree={onToggleTopThree}
                              onDelete={onDeleteTask}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Untimed / Anytime Pending Tasks */}
            {untimedPendingTasks.length > 0 && (
              <section className="space-y-2">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  <Layers className="w-3.5 h-3.5" />
                  Anytime / Untimed ({untimedPendingTasks.length})
                </h2>
                <div className="space-y-2">
                  {untimedPendingTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      isActiveTimer={activeTimerTaskId === task.id}
                      onToggleStatus={onToggleStatus}
                      onChangeStatus={onChangeStatus}
                      onSelect={onSelectTask}
                      onStartTimer={onStartTimer}
                      onToggleTopThree={onToggleTopThree}
                      onDelete={onDeleteTask}
                    />
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            {/* Pinned Must-Dos */}
            {topThreeTasks.length > 0 && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-500 dark:text-amber-400">
              <Star className="w-3.5 h-3.5 fill-current" />
              Pinned Must-Dos ({topThreeTasks.length})
            </h2>
            <div className="space-y-2">
              {topThreeTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isActiveTimer={activeTimerTaskId === task.id}
                  conflicts={conflictsByTaskId.get(task.id)}
                  onToggleStatus={onToggleStatus}
                  onChangeStatus={onChangeStatus}
                  onSelect={onSelectTask}
                  onStartTimer={onStartTimer}
                  onToggleTopThree={onToggleTopThree}
                  onDelete={onDeleteTask}
                />
              ))}
            </div>
          </section>
        )}

        {/* Day-Bound Tasks */}
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300/90">
            <Flame className="w-3.5 h-3.5" />
            Day-Bound · Expires Tonight ({dayBoundTasks.length})
          </h2>
          {dayBoundTasks.length === 0 ? (
            <p className="text-xs text-zinc-500 px-3.5 py-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800">
              No today-only tasks left. Unfinished day-bound tasks expire cleanly at midnight.
            </p>
          ) : (
            <div className="space-y-2">
              {dayBoundTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isActiveTimer={activeTimerTaskId === task.id}
                  conflicts={conflictsByTaskId.get(task.id)}
                  onToggleStatus={onToggleStatus}
                  onChangeStatus={onChangeStatus}
                  onSelect={onSelectTask}
                  onStartTimer={onStartTimer}
                  onToggleTopThree={onToggleTopThree}
                  onDelete={onDeleteTask}
                />
              ))}
            </div>
          )}
        </section>

        {/* Carry-Over Tasks */}
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-300/90">
            <ArrowRightCircle className="w-3.5 h-3.5" />
            Carry-Over · Continues Until Done ({carryOverTasks.length})
          </h2>
          {carryOverTasks.length === 0 ? (
            <p className="text-xs text-zinc-500 px-3.5 py-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800">
              No persistent carry-over tasks. Add tasks here that must continue tomorrow if unfinished.
            </p>
          ) : (
            <div className="space-y-2">
              {carryOverTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isActiveTimer={activeTimerTaskId === task.id}
                  conflicts={conflictsByTaskId.get(task.id)}
                  onToggleStatus={onToggleStatus}
                  onChangeStatus={onChangeStatus}
                  onSelect={onSelectTask}
                  onStartTimer={onStartTimer}
                  onToggleTopThree={onToggleTopThree}
                  onDelete={onDeleteTask}
                />
              ))}
            </div>
          )}
        </section>

        {/* Recurring Tasks */}
        {recurringTasks.length > 0 && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-300/90">
              <Repeat className="w-3.5 h-3.5" />
              Daily &amp; Recurring Habits ({recurringTasks.length})
            </h2>
            <div className="space-y-2">
              {recurringTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isActiveTimer={activeTimerTaskId === task.id}
                  conflicts={conflictsByTaskId.get(task.id)}
                  onToggleStatus={onToggleStatus}
                  onChangeStatus={onChangeStatus}
                  onSelect={onSelectTask}
                  onStartTimer={onStartTimer}
                  onToggleTopThree={onToggleTopThree}
                  onDelete={onDeleteTask}
                />
              ))}
            </div>
          </section>
        )}
          </>
        )}

        {/* Carried Forward (visible when viewing a past day) */}
        {carriedForwardTasks.length > 0 && (
          <section className="space-y-2 pt-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              <ArrowRightCircle className="w-3.5 h-3.5" />
              Carried Forward to Later Day ({carriedForwardTasks.length})
            </h2>
            <div className="space-y-2">
              {carriedForwardTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isActiveTimer={activeTimerTaskId === task.id}
                  conflicts={conflictsByTaskId.get(task.id)}
                  onToggleStatus={onToggleStatus}
                  onChangeStatus={onChangeStatus}
                  onSelect={onSelectTask}
                  onStartTimer={onStartTimer}
                  onToggleTopThree={onToggleTopThree}
                  onDelete={onDeleteTask}
                />
              ))}
            </div>
          </section>
        )}

        {/* Missed / Expired (visible when viewing a past day so recurring & day-bound history is clear) */}
        {expiredTasks.length > 0 && (
          <section className="space-y-2 pt-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-500 dark:text-rose-400">
              <Flame className="w-3.5 h-3.5" />
              Missed / Expired ({expiredTasks.length})
            </h2>
            <div className="space-y-2">
              {expiredTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isActiveTimer={activeTimerTaskId === task.id}
                  conflicts={conflictsByTaskId.get(task.id)}
                  onToggleStatus={onToggleStatus}
                  onChangeStatus={onChangeStatus}
                  onSelect={onSelectTask}
                  onStartTimer={onStartTimer}
                  onToggleTopThree={onToggleTopThree}
                  onDelete={onDeleteTask}
                />
              ))}
            </div>
          </section>
        )}

        {/* Sidelined Today */}
        {sidelinedTasks.length > 0 && (
          <section className="pt-2">
            <button
              type="button"
              onClick={() => setShowSidelined((prev) => !prev)}
              className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 hover:opacity-80 mb-2"
            >
              {showSidelined || isPastDate ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <Pause className="w-3.5 h-3.5" />
              Sidelined ({sidelinedTasks.length})
            </button>
            {(showSidelined || isPastDate) && (
              <div className="space-y-2">
                {sidelinedTasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    isActiveTimer={activeTimerTaskId === task.id}
                    onToggleStatus={onToggleStatus}
                    onChangeStatus={onChangeStatus}
                    onSelect={onSelectTask}
                    onStartTimer={onStartTimer}
                    onToggleTopThree={onToggleTopThree}
                    onDelete={onDeleteTask}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Cancelled Today */}
        {cancelledTasks.length > 0 && (
          <section className="pt-2">
            <button
              type="button"
              onClick={() => setShowCancelled((prev) => !prev)}
              className="flex items-center gap-1.5 text-xs font-medium text-rose-500/80 dark:text-rose-400/80 hover:text-rose-600 dark:hover:text-rose-300 mb-2"
            >
              {showCancelled || isPastDate ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <XCircle className="w-3.5 h-3.5" />
              Cancelled ({cancelledTasks.length})
            </button>
            {(showCancelled || isPastDate) && (
              <div className="space-y-2">
                {cancelledTasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    isActiveTimer={activeTimerTaskId === task.id}
                    onToggleStatus={onToggleStatus}
                    onChangeStatus={onChangeStatus}
                    onSelect={onSelectTask}
                    onStartTimer={onStartTimer}
                    onToggleTopThree={onToggleTopThree}
                    onDelete={onDeleteTask}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Completed Today */}
        {completedTasks.length > 0 && (
          <section className="pt-2">
            <button
              type="button"
              onClick={() => setShowCompleted((prev) => !prev)}
              className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300 mb-2"
            >
              {showCompleted || isPastDate ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              Completed ({completedTasks.length})
            </button>
            {(showCompleted || isPastDate) && (
              <div className="space-y-2">
                {completedTasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    isActiveTimer={activeTimerTaskId === task.id}
                    onToggleStatus={onToggleStatus}
                    onChangeStatus={onChangeStatus}
                    onSelect={onSelectTask}
                    onStartTimer={onStartTimer}
                    onToggleTopThree={onToggleTopThree}
                    onDelete={onDeleteTask}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Right Tabbed Panel: Schedule | Gemini AI | Phone Sync */}
      <aside
        className={`${
          mobilePane === 'schedule' ? 'flex flex-1 pb-20 md:pb-0' : 'hidden lg:flex'
        } lg:w-80 xl:w-96 shrink-0 border-l border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#101218] flex-col overflow-hidden`}
      >
        <div className="px-3 py-2.5 border-b border-zinc-200 dark:border-zinc-800/70 flex items-center gap-1">
          {(
            [
              { id: 'schedule', label: 'Schedule', icon: Calendar },
              { id: 'gemini', label: 'Gemini AI', icon: Sparkles },
              { id: 'phone', label: 'Phone', icon: Smartphone },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = rightTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRightTab(tab.id)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs border border-zinc-200 dark:border-zinc-700'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {rightTab === 'gemini' && (
          <GeminiChatPanel
            todayDate={selectedDate}
            geminiConfigured={settings.geminiConfigured}
            onTasksMutated={onRefreshAll}
            onOpenSettings={onGoToSettings}
          />
        )}

        {rightTab === 'phone' && <PhoneSyncPanel onSynced={onRefreshAll} />}

        {rightTab === 'schedule' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Calendar &amp; Time Blocks
              </span>
              {settings.googleConnected && (
                <button
                  type="button"
                  onClick={onSyncCalendar}
                  disabled={syncingCalendar}
                  title="Sync Google Calendar"
                  className="p-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800/80 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingCalendar ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {!settings.googleConnected && (
              <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 space-y-2">
                <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-200">
                  Two-Way Google Calendar Sync
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Pull meetings automatically and push tasks onto your calendar as time blocks.
                </p>
                <button
                  type="button"
                  onClick={onGoToSettings}
                  className="w-full py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors"
                >
                  Connect Google Calendar
                </button>
              </div>
            )}

            {calendarEvents.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Google Calendar ({calendarEvents.length})
                </h3>
                {calendarEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3 rounded-xl bg-white dark:bg-[#161922] border border-zinc-200 dark:border-zinc-800/80 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {ev.title}
                        </div>
                        <div className="text-[11px] text-indigo-500 dark:text-indigo-300 mt-0.5">
                          {ev.allDay
                            ? 'All day'
                            : `${formatIsoTime(ev.startIso)} – ${formatIsoTime(ev.endIso)}`}
                        </div>
                      </div>
                      {!ev.linkedTaskId ? (
                        <button
                          type="button"
                          onClick={() => onCreateTaskFromEvent(ev.id, 'day_bound')}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:bg-indigo-500/20 hover:text-indigo-500 dark:hover:text-indigo-300 text-[10px] text-zinc-700 dark:text-zinc-300 transition-colors"
                        >
                          <CalendarPlus className="w-3 h-3" />
                          To Task
                        </button>
                      ) : (
                        <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                          In Tasks
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {upcomingCalendarEvents.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Upcoming Calendar ({upcomingCalendarEvents.length})
                </h3>
                {upcomingCalendarEvents.map((ev) => {
                  const shortDate = new Date(`${ev.date}T12:00:00`).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                  });
                  return (
                    <div
                      key={ev.id}
                      className="p-3 rounded-xl bg-white dark:bg-[#161922] border border-zinc-200 dark:border-zinc-800/80 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 shrink-0">
                              {shortDate}
                            </span>
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {ev.title}
                            </div>
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                            {ev.allDay
                              ? 'All day'
                              : `${formatIsoTime(ev.startIso)} – ${formatIsoTime(ev.endIso)}`}
                          </div>
                        </div>
                        {!ev.linkedTaskId ? (
                          <button
                            type="button"
                            onClick={() => onCreateTaskFromEvent(ev.id, 'day_bound')}
                            title={`Add as task on ${shortDate}`}
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:bg-indigo-500/20 hover:text-indigo-500 dark:hover:text-indigo-300 text-[10px] text-zinc-700 dark:text-zinc-300 transition-colors"
                          >
                            <CalendarPlus className="w-3 h-3" />
                            Add to {shortDate}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onChangeDate(ev.date)}
                            className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-300 transition-colors"
                          >
                            View {shortDate}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Time-Blocked Tasks ({timeBlockedTasks.length})
              </h3>
              {timeBlockedTasks.length === 0 ? (
                <p className="text-xs text-zinc-500 p-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800">
                  Add a start time (e.g. <code className="text-zinc-700 dark:text-zinc-300">14:00</code>) or open any task to block time on your schedule.
                </p>
              ) : (
                timeBlockedTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="w-full text-left p-3 rounded-xl bg-white dark:bg-[#161922] hover:bg-zinc-100 dark:hover:bg-[#1c202b] border border-zinc-200 dark:border-zinc-800/80 transition-colors"
                  >
                    <div className="flex items-center justify-between text-[11px] text-indigo-500 dark:text-indigo-300 font-mono">
                      <span>
                        {task.scheduledStart}
                        {task.scheduledEnd ? ` – ${task.scheduledEnd}` : ''}
                      </span>
                      <span className="text-zinc-500">{formatMinutesShort(task.estimatedMinutes)}</span>
                    </div>
                    <div
                      className={`text-xs font-medium mt-1 truncate ${
                        task.status === 'completed' || task.status === 'cancelled'
                          ? 'line-through text-zinc-400 dark:text-zinc-500'
                          : task.status === 'sidelined'
                            ? 'text-zinc-500 dark:text-zinc-400'
                            : 'text-zinc-900 dark:text-zinc-100'
                      }`}
                    >
                      {task.title}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};

export default TodayView;
