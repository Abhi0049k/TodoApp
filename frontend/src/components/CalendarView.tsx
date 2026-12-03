import { FC, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pause,
  PlayCircle,
  X,
  XCircle,
} from 'lucide-react';
import { desktopApi } from 'services/desktop-bridge';
import { Task, TaskStatus } from 'shared/types';
import { formatReadableDate, getTodayDateString } from 'utils/task-parser';
import { isActiveTaskStatus, TASK_STATUS_LABELS } from 'utils/task-status';

interface CalendarViewProps {
  selectedDate: string;
  onJumpToDate: (date: string) => void;
}

type CalendarMode = 'month' | 'week';
const CALENDAR_MODE_KEY = 'focusflow_calendar_mode_v1';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toDateStr(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function dateObjToStr(d: Date): string {
  return toDateStr(d.getFullYear(), d.getMonth(), d.getDate());
}

function shiftDateStr(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return dateObjToStr(d);
}

/**
 * Returns the 7 YYYY-MM-DD dates (Mon..Sun) for the week containing anchorDate.
 */
function buildWeekDates(anchorDate: string): string[] {
  const d = new Date(`${anchorDate}T12:00:00`);
  const mondayOffset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(d);
    day.setDate(d.getDate() + i);
    return dateObjToStr(day);
  });
}

function buildMonthCells(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: { dateStr: string; inMonth: boolean; day: number }[] = [];

  for (let i = startOffset - 1; i >= 0; i -= 1) {
    const day = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, day);
    cells.push({
      dateStr: toDateStr(prevDate.getFullYear(), prevDate.getMonth(), day),
      inMonth: false,
      day,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({
      dateStr: toDateStr(year, monthIndex, day),
      inMonth: true,
      day,
    });
  }

  const remaining = (7 - (cells.length % 7)) % 7;
  for (let day = 1; day <= remaining; day += 1) {
    const nextDate = new Date(year, monthIndex + 1, day);
    cells.push({
      dateStr: toDateStr(nextDate.getFullYear(), nextDate.getMonth(), day),
      inMonth: false,
      day,
    });
  }

  return cells;
}

const STATUS_SORT_ORDER: Record<TaskStatus, number> = {
  in_progress: 0,
  pending: 1,
  sidelined: 2,
  completed: 3,
  cancelled: 4,
  expired: 5,
};

function sortTasksForDay(list: Task[]): Task[] {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) {
      return STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
    }
    if (a.scheduledStart && b.scheduledStart) {
      return a.scheduledStart.localeCompare(b.scheduledStart);
    }
    if (a.scheduledStart) return -1;
    if (b.scheduledStart) return 1;
    return a.priority - b.priority;
  });
}

function renderStatusIcon(status: TaskStatus, sizeClass: string = 'w-3.5 h-3.5') {
  if (status === 'completed') {
    return <CheckCircle2 className={`${sizeClass} shrink-0 mt-0.5 text-emerald-500`} />;
  }
  if (status === 'in_progress') {
    return <PlayCircle className={`${sizeClass} shrink-0 mt-0.5 text-sky-500`} />;
  }
  if (status === 'sidelined') {
    return <Pause className={`${sizeClass} shrink-0 mt-0.5 text-violet-500`} />;
  }
  if (status === 'cancelled') {
    return <XCircle className={`${sizeClass} shrink-0 mt-0.5 text-rose-500`} />;
  }
  return <CheckCircle2 className={`${sizeClass} shrink-0 mt-0.5 text-zinc-400 dark:text-zinc-600`} />;
}

const CalendarView: FC<CalendarViewProps> = ({ selectedDate, onJumpToDate }) => {
  const todayStr = getTodayDateString();
  const initialDate = useMemo(() => new Date(`${selectedDate}T12:00:00`), [selectedDate]);
  const [mode, setMode] = useState<CalendarMode>(() => {
    try {
      return localStorage.getItem(CALENDAR_MODE_KEY) === 'week' ? 'week' : 'month';
    } catch {
      return 'month';
    }
  });
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [weekAnchor, setWeekAnchor] = useState(selectedDate);
  // Day-wise side panel stays closed until the user clicks a day
  const [previewDate, setPreviewDate] = useState<string | null>(null);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [previewTasks, setPreviewTasks] = useState<Task[]>([]);
  const [weekTasks, setWeekTasks] = useState<Record<string, Task[]>>({});

  const handleChangeMode = (nextMode: CalendarMode) => {
    setMode(nextMode);
    try {
      localStorage.setItem(CALENDAR_MODE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
  };

  const handleSelectDay = (dateStr: string) => {
    setPreviewDate((prev) => (prev === dateStr ? null : dateStr));
  };

  // Close day preview on Escape
  useEffect(() => {
    if (!previewDate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewDate(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewDate]);

  const weekDates = useMemo(() => buildWeekDates(weekAnchor), [weekAnchor]);

  // Load all app tasks for month-level indicators
  useEffect(() => {
    let active = true;
    void desktopApi.exportAllLocalData().then((data) => {
      if (active) {
        setAllTasks(data.tasks ?? []);
      }
    });
    return () => {
      active = false;
    };
  }, [viewYear, viewMonth, mode]);

  // Load tasks for the clicked day preview panel (only when open)
  useEffect(() => {
    if (!previewDate) {
      setPreviewTasks([]);
      return;
    }
    let active = true;
    void desktopApi.getTasksForDate(previewDate).then((t) => {
      if (active) {
        setPreviewTasks(sortTasksForDay(t));
      }
    });
    return () => {
      active = false;
    };
  }, [previewDate]);

  // Load app tasks only (no external calendar events) for the 7 visible week days
  useEffect(() => {
    if (mode !== 'week') return;
    let active = true;
    void Promise.all(
      weekDates.map(async (d) => {
        const tasksForDay = await desktopApi.getTasksForDate(d);
        return [d, sortTasksForDay(tasksForDay)] as const;
      }),
    ).then((entries) => {
      if (!active) return;
      const map: Record<string, Task[]> = {};
      for (const [d, list] of entries) {
        map[d] = list;
      }
      setWeekTasks(map);
    });
    return () => {
      active = false;
    };
  }, [mode, weekDates]);

  const countsByDate = useMemo(() => {
    const map = new Map<string, { pending: number; completed: number }>();
    for (const t of allTasks) {
      const entry = map.get(t.scheduledDate) ?? { pending: 0, completed: 0 };
      if (t.status === 'completed') {
        entry.completed += 1;
      } else if (isActiveTaskStatus(t.status)) {
        entry.pending += 1;
      }
      map.set(t.scheduledDate, entry);
    }
    return map;
  }, [allTasks]);

  const cells = useMemo(() => buildMonthCells(viewYear, viewMonth), [viewYear, viewMonth]);

  const headerLabel = useMemo(() => {
    if (mode === 'month') {
      return new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      });
    }
    const start = new Date(`${weekDates[0]}T12:00:00`);
    const end = new Date(`${weekDates[6]}T12:00:00`);
    const startFmt = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const endFmt = end.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${startFmt} – ${endFmt}`;
  }, [mode, viewYear, viewMonth, weekDates]);

  const stepRange = (delta: number) => {
    if (mode === 'month') {
      const d = new Date(viewYear, viewMonth + delta, 1);
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    } else {
      const next = shiftDateStr(weekAnchor, delta * 7);
      const nextObj = new Date(`${next}T12:00:00`);
      setWeekAnchor(next);
      setViewYear(nextObj.getFullYear());
      setViewMonth(nextObj.getMonth());
    }
  };

  const jumpToToday = () => {
    const now = new Date(`${todayStr}T12:00:00`);
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setWeekAnchor(todayStr);
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden pb-14 md:pb-0">
      {/* Main Full-Width Calendar Area */}
      <div className="flex-1 flex flex-col p-5 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0">
          <div>
            <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-indigo-500" />
              {headerLabel}
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Showing your FocusFlow tasks. Click a day to open its details, or double-click to jump
              to Today View.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month / Week Switcher */}
            <div className="inline-flex rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => handleChangeMode('month')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  mode === 'month'
                    ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => handleChangeMode('week')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  mode === 'week'
                    ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Week
              </button>
            </div>

            <button
              type="button"
              onClick={jumpToToday}
              className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-indigo-600 dark:text-indigo-400 transition-colors"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => stepRange(-1)}
              className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
              title={mode === 'month' ? 'Previous month' : 'Previous week'}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepRange(1)}
              className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
              title={mode === 'month' ? 'Next month' : 'Next week'}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {mode === 'month' ? (
          <div className="flex-1 flex flex-col overflow-y-auto">
            <div className="grid grid-cols-7 gap-2 text-center mb-1.5">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 py-1"
                >
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-2 flex-1 auto-rows-fr">
              {cells.map((cell) => {
                const counts = countsByDate.get(cell.dateStr);
                const isSelected = cell.dateStr === previewDate;
                const isToday = cell.dateStr === todayStr;

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => handleSelectDay(cell.dateStr)}
                    onDoubleClick={() => onJumpToDate(cell.dateStr)}
                    className={`min-h-[76px] p-2.5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                      isSelected
                        ? 'bg-indigo-500/12 border-indigo-500 shadow-xs'
                        : isToday
                          ? 'bg-white dark:bg-[#161820] border-indigo-500/40 hover:border-indigo-500/70'
                          : cell.inMonth
                            ? 'bg-white dark:bg-[#161820] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-400 dark:hover:border-zinc-600'
                            : 'bg-zinc-50/60 dark:bg-[#111318] border-zinc-200/50 dark:border-zinc-800/40 opacity-55 hover:opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`text-xs font-semibold ${
                          isToday
                            ? 'px-1.5 py-0.5 rounded-md bg-indigo-500 text-white'
                            : isSelected
                              ? 'text-indigo-600 dark:text-indigo-300'
                              : 'text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {counts && counts.pending > 0 && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
                          {counts.pending}
                        </span>
                      )}
                    </div>

                    {counts && (counts.pending > 0 || counts.completed > 0) && (
                      <div className="flex items-center gap-1.5 mt-1">
                        {counts.pending > 0 && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-indigo-500"
                            title={`${counts.pending} pending`}
                          />
                        )}
                        {counts.completed > 0 && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-emerald-500"
                            title={`${counts.completed} completed`}
                          />
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* Spacious Weekly Board — FocusFlow Tasks Only, Double-Width Columns + Horizontal Scroll */
          <div className="flex-1 overflow-x-auto overflow-y-hidden pb-2">
            <div className="flex gap-3.5 h-full min-w-max pr-2">
              {weekDates.map((dStr, idx) => {
                const dObj = new Date(`${dStr}T12:00:00`);
                const isSelected = dStr === previewDate;
                const isToday = dStr === todayStr;
                const tasks = weekTasks[dStr] ?? [];
                const pendingCount = tasks.filter((t) => isActiveTaskStatus(t.status)).length;
                const timedTasks = tasks.filter((t) => Boolean(t.scheduledStart));
                const untimedTasks = tasks.filter((t) => !t.scheduledStart);
                const monthShort = dObj.toLocaleDateString(undefined, { month: 'short' });

                return (
                  <div
                    key={dStr}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectDay(dStr)}
                    onDoubleClick={() => onJumpToDate(dStr)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectDay(dStr);
                      }
                    }}
                    className={`w-[272px] shrink-0 rounded-xl border p-3.5 flex flex-col overflow-hidden cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-indigo-500/8 border-indigo-500 shadow-xs'
                        : isToday
                          ? 'bg-white dark:bg-[#161820] border-indigo-500/45 hover:border-indigo-500/75'
                          : 'bg-white dark:bg-[#161820] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-zinc-200/70 dark:border-zinc-800/70 shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          {WEEKDAYS[idx]}
                        </span>
                        <span className="text-xs text-zinc-400 dark:text-zinc-500">
                          {monthShort} {dObj.getDate()}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {pendingCount > 0 && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/12 text-indigo-600 dark:text-indigo-300">
                            {pendingCount} left
                          </span>
                        )}
                        {isToday && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-500 text-white">
                            Today
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
                      {timedTasks.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            Scheduled ({timedTasks.length})
                          </div>
                          {timedTasks.map((task) => (
                            <div
                              key={task.id}
                              className={`p-2.5 rounded-lg border text-xs leading-snug transition-colors ${
                                task.status === 'completed'
                                  ? 'bg-emerald-500/6 border-emerald-500/20 text-zinc-400'
                                  : task.status === 'in_progress'
                                    ? 'bg-sky-500/8 border-sky-500/30 text-zinc-900 dark:text-zinc-100'
                                    : task.status === 'sidelined'
                                      ? 'bg-violet-500/6 border-violet-500/20 text-zinc-500'
                                      : task.status === 'cancelled'
                                        ? 'bg-rose-500/5 border-rose-500/20 text-zinc-400'
                                        : 'bg-zinc-50 dark:bg-zinc-900/90 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                {renderStatusIcon(task.status)}
                                <span
                                  className={`font-medium line-clamp-2 ${
                                    task.status === 'completed' || task.status === 'cancelled'
                                      ? 'line-through'
                                      : ''
                                  }`}
                                >
                                  {task.title}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 mt-1.5 pl-5">
                                <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
                                  <Clock className="w-2.5 h-2.5 shrink-0" />
                                  {task.scheduledStart}
                                  {task.scheduledEnd ? `–${task.scheduledEnd}` : ''}
                                </span>
                                <span>{task.estimatedMinutes}m</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {untimedTasks.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            Anytime ({untimedTasks.length})
                          </div>
                          {untimedTasks.map((task) => (
                            <div
                              key={task.id}
                              className={`p-2.5 rounded-lg border text-xs leading-snug transition-colors ${
                                task.status === 'completed'
                                  ? 'bg-emerald-500/6 border-emerald-500/20 text-zinc-400'
                                  : task.status === 'in_progress'
                                    ? 'bg-sky-500/8 border-sky-500/30 text-zinc-900 dark:text-zinc-100'
                                    : task.status === 'sidelined'
                                      ? 'bg-violet-500/6 border-violet-500/20 text-zinc-500'
                                      : task.status === 'cancelled'
                                        ? 'bg-rose-500/5 border-rose-500/20 text-zinc-400'
                                        : 'bg-zinc-50 dark:bg-zinc-900/90 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                {renderStatusIcon(task.status)}
                                <span
                                  className={`font-medium line-clamp-2 ${
                                    task.status === 'completed' || task.status === 'cancelled'
                                      ? 'line-through'
                                      : ''
                                  }`}
                                >
                                  {task.title}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 mt-1.5 pl-5">
                                <span>{task.lifecycle.replace('_', '-')}</span>
                                <span>{task.estimatedMinutes}m</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {tasks.length === 0 && (
                        <div className="text-xs text-zinc-400 dark:text-zinc-600 text-center py-10">
                          No tasks
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Right: Day-Wise Drawer — ONLY shown when the user clicks a day */}
      {previewDate && (
        <div className="w-full lg:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800/80 bg-white dark:bg-[#12141a] flex flex-col overflow-hidden">
          <div className="p-4 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-500 dark:text-indigo-400">
                {previewDate === todayStr ? 'Today' : previewDate}
              </div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {formatReadableDate(previewDate)}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onJumpToDate(previewDate)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors"
              >
                Open Day
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewDate(null)}
                title="Close day panel"
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
              Tasks ({previewTasks.length})
            </div>
            {previewTasks.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">
                No FocusFlow tasks scheduled for this day.
              </p>
            ) : (
              previewTasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 rounded-lg bg-zinc-50 dark:bg-[#161922] border border-zinc-200 dark:border-zinc-800 flex items-start gap-2.5 text-xs"
                >
                  {renderStatusIcon(task.status, 'w-4 h-4')}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`font-medium leading-snug ${
                        task.status === 'completed' || task.status === 'cancelled'
                          ? 'line-through text-zinc-400'
                          : task.status === 'sidelined'
                            ? 'text-zinc-500 dark:text-zinc-400'
                            : 'text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-1 flex flex-wrap items-center gap-1.5">
                      <Clock className="w-3 h-3" />
                      <span>
                        {task.scheduledStart
                          ? `${task.scheduledStart}${task.scheduledEnd ? `–${task.scheduledEnd}` : ''}`
                          : 'Untimed'}
                      </span>
                      <span>· {task.estimatedMinutes}m</span>
                      {task.status !== 'pending' && (
                        <span>· {TASK_STATUS_LABELS[task.status]}</span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CalendarView;
