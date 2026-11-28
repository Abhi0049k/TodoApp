import { FC, memo } from 'react';
import {
  ArrowRightCircle,
  CalendarClock,
  Check,
  Clock,
  Flame,
  Play,
  Repeat,
  Star,
  Trash2,
} from 'lucide-react';
import { Task, TaskPriority } from 'shared/types';
import { formatMinutesShort } from 'utils/task-parser';

interface TaskRowProps {
  task: Task;
  isActiveTimer: boolean;
  onToggleStatus: (id: string) => void;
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

const TaskRow: FC<TaskRowProps> = ({
  task,
  isActiveTimer,
  onToggleStatus,
  onSelect,
  onStartTimer,
  onToggleTopThree,
  onDelete,
}) => {
  const isDone = task.status === 'completed';
  const priority = PRIORITY_STYLES[task.priority];
  const trackedMinutes = Math.round(task.actualSeconds / 60);
  const completedSubtasks = task.subtasks.filter((s) => s.completed).length;

  return (
    <div
      className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
        isActiveTimer
          ? 'bg-indigo-500/10 border-indigo-500/45 shadow-xs'
          : isDone
            ? 'bg-zinc-100/60 dark:bg-zinc-900/30 border-zinc-200 dark:border-zinc-800/50 opacity-65'
            : 'bg-white dark:bg-[#161820] hover:bg-zinc-50 dark:hover:bg-[#1b1e28] border-zinc-200/90 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700/80'
      }`}
      onClick={() => onSelect(task)}
    >
      {/* Checkbox */}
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
            : 'border-zinc-400 dark:border-zinc-600 hover:border-indigo-500 bg-transparent'
        }`}
      >
        {isDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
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
              isDone
                ? 'line-through text-zinc-400 dark:text-zinc-500'
                : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {task.title}
          </span>
        </div>

        {/* Metadata row */}
        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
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
            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-300">
              <CalendarClock className="w-3 h-3" />
              {task.scheduledStart}
              {task.scheduledEnd ? `–${task.scheduledEnd}` : ''}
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
        {!isDone && (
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
          title={task.isTopThree ? 'Remove from Top 3' : 'Pin to Top 3 Must-Dos'}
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
