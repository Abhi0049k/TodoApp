import { FC, memo, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  CalendarClock,
  Check,
  ChevronDown,
  Circle,
  Clock,
  Flame,
  Pause,
  Play,
  PlayCircle,
  Repeat,
  Star,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Task, TaskPriority, TaskStatus } from 'shared/types';
import { ScheduleConflict } from 'utils/schedule-utils';
import { formatMinutesShort } from 'utils/task-parser';
import { isActiveTaskStatus, SELECTABLE_TASK_STATUSES } from 'utils/task-status';

interface TaskRowProps {
  task: Task;
  isActiveTimer: boolean;
  conflicts?: ScheduleConflict[];
  onToggleStatus: (id: string) => void;
  onChangeStatus: (id: string, status: TaskStatus) => void;
  onSelect: (task: Task) => void;
  onStartTimer: (task: Task) => void;
  onToggleTopThree: (task: Task) => void;
  onDelete: (id: string) => void;
}

const PRIORITY_STYLES: Record<TaskPriority, { dot: string; label: string }> = {
  1: { dot: 'bg-rose-500', label: 'P1' },
  2: { dot: 'bg-amber-400', label: 'P2' },
  3: { dot: 'bg-sky-400', label: 'P3' },
  4: { dot: 'bg-zinc-400', label: 'P4' },
};

const STATUS_OPTION_ICONS: Record<
  Exclude<TaskStatus, 'expired'>,
  { icon: typeof Circle; color: string; pill: string }
> = {
  pending: {
    icon: Circle,
    color: 'text-zinc-400',
    pill: 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700',
  },
  in_progress: {
    icon: PlayCircle,
    color: 'text-sky-500 dark:text-sky-400',
    pill: 'bg-sky-500/10 text-sky-600 dark:text-sky-300 border-sky-500/25',
  },
  completed: {
    icon: Check,
    color: 'text-emerald-500 dark:text-emerald-400',
    pill: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/25',
  },
  sidelined: {
    icon: Pause,
    color: 'text-violet-500 dark:text-violet-400',
    pill: 'bg-violet-500/10 text-violet-600 dark:text-violet-300 border-violet-500/25',
  },
  cancelled: {
    icon: XCircle,
    color: 'text-rose-500 dark:text-rose-400',
    pill: 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/25',
  },
};

const TaskRow: FC<TaskRowProps> = ({
  task,
  isActiveTimer,
  conflicts,
  onToggleStatus,
  onChangeStatus,
  onSelect,
  onStartTimer,
  onToggleTopThree,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const isDone = task.status === 'completed';
  const isInProgress = task.status === 'in_progress';
  const isSidelined = task.status === 'sidelined';
  const isCancelled = task.status === 'cancelled';
  const isExpired = task.status === 'expired';
  const isActive = isActiveTaskStatus(task.status);
  const hasClash = isActive && Boolean(conflicts && conflicts.length > 0);
  const priority = PRIORITY_STYLES[task.priority];
  const trackedMinutes = Math.round(task.actualSeconds / 60);
  const completedSubtasks = task.subtasks.filter((s) => s.completed).length;

  const currentStatusMeta =
    task.status === 'expired' ? null : STATUS_OPTION_ICONS[task.status];
  const CurrentStatusIcon = currentStatusMeta?.icon ?? Flame;

  return (
    <div
      className={`group relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
        isActiveTimer
          ? 'bg-indigo-500/10 border-indigo-500/45 shadow-xs'
          : isDone || isCancelled || isSidelined
            ? 'bg-zinc-100/60 dark:bg-zinc-900/30 border-zinc-200 dark:border-zinc-800/50 opacity-70'
            : hasClash
              ? 'bg-rose-500/[0.04] dark:bg-rose-500/[0.06] hover:bg-rose-500/[0.08] border-rose-500/50'
              : isInProgress
                ? 'bg-sky-500/[0.04] dark:bg-sky-500/[0.07] hover:bg-sky-500/[0.08] border-sky-500/40'
                : 'bg-white dark:bg-[#161820] hover:bg-zinc-50 dark:hover:bg-[#1b1e28] border-zinc-200/90 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700/80'
      }`}
      onClick={() => onSelect(task)}
    >
      {/* Quick Complete Checkbox / Status Indicator */}
      <button
        type="button"
        aria-label={isDone ? 'Mark pending' : 'Mark complete'}
        onClick={(e) => {
          e.stopPropagation();
          onToggleStatus(task.id);
        }}
        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
          isDone
            ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
            : isInProgress
              ? 'bg-sky-500/15 border-sky-500 text-sky-500 dark:text-sky-400'
              : isSidelined
                ? 'bg-violet-500/15 border-violet-500/60 text-violet-500 dark:text-violet-400'
                : isCancelled
                  ? 'bg-rose-500/15 border-rose-500/60 text-rose-500 dark:text-rose-400'
                  : 'border-zinc-400 dark:border-zinc-600 hover:border-indigo-500 bg-transparent'
        }`}
      >
        {isDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
        {isInProgress && <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />}
        {isSidelined && <Pause className="w-3 h-3" />}
        {isCancelled && <X className="w-3 h-3 stroke-[2.5]" />}
      </button>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${priority.dot}`}
            title={`Priority ${priority.label}`}
          />
          <span
            className={`text-sm font-medium truncate ${
              isDone || isCancelled
                ? 'line-through text-zinc-400 dark:text-zinc-500'
                : isSidelined
                  ? 'text-zinc-500 dark:text-zinc-400'
                  : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {task.title}
          </span>
        </div>

        {/* Metadata row */}
        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          {isInProgress && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30 font-medium">
              <PlayCircle className="w-3 h-3" />
              In Progress
            </span>
          )}
          {isSidelined && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30 font-medium">
              <Pause className="w-3 h-3" />
              Sidelined
            </span>
          )}
          {isCancelled && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 font-medium">
              <XCircle className="w-3 h-3" />
              Cancelled
            </span>
          )}
          {isExpired && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 font-medium">
              <Flame className="w-3 h-3" />
              Expired
            </span>
          )}

          {task.lifecycle === 'day_bound' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-300 border border-amber-500/20">
              <Flame className="w-3 h-3" />
              Today only
            </span>
          )}
          {task.lifecycle === 'carry_over' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-300 border border-sky-500/20">
              <ArrowRightCircle className="w-3 h-3" />
              {task.carryOverDays > 0 ? `Carried ${task.carryOverDays}d` : 'Carry-over'}
            </span>
          )}
          {task.lifecycle === 'recurring' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/20">
              <Repeat className="w-3 h-3" />
              {task.recurrenceRule ?? 'daily'}
            </span>
          )}

          {task.scheduledStart && (
            <span
              className={`inline-flex items-center gap-1 ${
                hasClash
                  ? 'text-rose-600 dark:text-rose-400 font-medium'
                  : 'text-indigo-600 dark:text-indigo-300'
              }`}
            >
              <CalendarClock className="w-3 h-3" />
              {task.scheduledStart}
              {task.scheduledEnd ? `–${task.scheduledEnd}` : ''}
            </span>
          )}

          {hasClash && conflicts && (
            <span
              title={conflicts.map((c) => `${c.title} (${c.start}–${c.end})`).join('\n')}
              className="inline-flex items-center gap-1 max-w-[260px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 font-medium"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span className="truncate">
                Clashes with {conflicts[0].title} ({conflicts[0].start}–{conflicts[0].end})
              </span>
              {conflicts.length > 1 && (
                <span className="shrink-0 text-[10px]">+{conflicts.length - 1}</span>
              )}
            </span>
          )}

          <span className="inline-flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {trackedMinutes > 0
              ? `${formatMinutesShort(trackedMinutes)} / ${formatMinutesShort(task.estimatedMinutes)}`
              : formatMinutesShort(task.estimatedMinutes)}
          </span>

          {task.subtasks.length > 0 && (
            <span>
              {completedSubtasks}/{task.subtasks.length} steps
            </span>
          )}

          {task.tags.map((tag) => (
            <span key={tag} className="text-zinc-400 dark:text-zinc-500">
              #{tag}
            </span>
          ))}
        </div>
      </div>

      {/* Clear Actions */}
      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
        {/* Quick Status Picker */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            title="Change task status"
            aria-label="Change task status"
            onClick={() => setMenuOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
              currentStatusMeta
                ? currentStatusMeta.pill
                : 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/25'
            } opacity-85 hover:opacity-100`}
          >
            <CurrentStatusIcon className="w-3 h-3 shrink-0" />
            <ChevronDown className="w-2.5 h-2.5 opacity-70" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-44 rounded-xl bg-white dark:bg-[#1a1d26] border border-zinc-200 dark:border-zinc-700/90 shadow-xl py-1 z-30">
              {SELECTABLE_TASK_STATUSES.map((opt) => {
                const meta = STATUS_OPTION_ICONS[opt.id];
                const Icon = meta.icon;
                const isSelected = task.status === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      if (task.status !== opt.id) {
                        onChangeStatus(task.id, opt.id);
                      }
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 font-semibold'
                        : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className={`w-3.5 h-3.5 ${meta.color}`} />
                      <span>{opt.label}</span>
                    </span>
                    {isSelected && <Check className="w-3 h-3 text-indigo-500" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {isActive && (
          <button
            type="button"
            title="Start Focus Timer for this task"
            onClick={() => onStartTimer(task)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              isActiveTimer
                ? 'bg-indigo-500 text-white'
                : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500 hover:text-white'
            }`}
          >
            <Play className="w-3 h-3 fill-current" />
            <span className="hidden sm:inline">{isActiveTimer ? 'Active' : 'Focus'}</span>
          </button>
        )}

        <button
          type="button"
          title={task.isTopThree ? 'Unpin Must-Do' : 'Pin as Must-Do'}
          onClick={() => onToggleTopThree(task)}
          className={`p-1.5 rounded-lg transition-colors ${
            task.isTopThree
              ? 'text-amber-400 bg-amber-500/10'
              : 'text-zinc-400 dark:text-zinc-600 opacity-60 group-hover:opacity-100 hover:text-amber-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${task.isTopThree ? 'fill-current' : ''}`} />
        </button>

        <button
          type="button"
          title="Delete task"
          onClick={() => onDelete(task.id)}
          className="p-1.5 rounded-lg text-zinc-400 dark:text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export default memo(TaskRow);
