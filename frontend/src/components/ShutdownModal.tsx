import { FC } from 'react';
import { ArrowRightCircle, CheckCircle2, Clock, Flame, Moon, X } from 'lucide-react';
import { FocusSession, Task } from 'shared/types';
import { formatMinutesShort } from 'utils/task-parser';
import { isActiveTaskStatus } from 'utils/task-status';

interface ShutdownModalProps {
  open: boolean;
  tasks: Task[];
  focusSessions: FocusSession[];
  onClose: () => void;
  onConvertToCarryOver: (taskId: string) => Promise<void>;
}

const ShutdownModal: FC<ShutdownModalProps> = ({
  open,
  tasks,
  focusSessions,
  onClose,
  onConvertToCarryOver,
}) => {
  if (!open) {
    return null;
  }

  const completed = tasks.filter((t) => t.status === 'completed');
  const pendingDayBound = tasks.filter(
    (t) => isActiveTaskStatus(t.status) && t.lifecycle === 'day_bound',
  );
  const pendingCarryOver = tasks.filter(
    (t) => isActiveTaskStatus(t.status) && t.lifecycle === 'carry_over',
  );
  const focusMinutes = Math.round(
    focusSessions.reduce((sum, s) => sum + s.durationSeconds, 0) / 60,
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              End-of-Day Shutdown Review
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {/* Today's Wins */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Completed Today
              </div>
              <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1">
                {completed.length}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
              <div className="flex items-center gap-1.5 text-xs text-indigo-700 dark:text-indigo-300">
                <Clock className="w-4 h-4" />
                Deep Focus Logged
              </div>
              <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1">
                {formatMinutesShort(focusMinutes)}
              </div>
            </div>
          </div>

          {/* Day-Bound Expiring Tonight */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5" />
              Expiring at Midnight ({pendingDayBound.length})
            </h3>
            {pendingDayBound.length === 0 ? (
              <p className="text-xs text-zinc-500">All day-bound tasks are done!</p>
            ) : (
              pendingDayBound.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
                >
                  <span className="text-zinc-800 dark:text-zinc-200 truncate">{task.title}</span>
                  <button
                    type="button"
                    onClick={() => onConvertToCarryOver(task.id)}
                    className="shrink-0 px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-300 text-[11px]"
                  >
                    Keep for Tomorrow
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Carry-Over Rolling Forward */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-sky-600 dark:text-sky-300 flex items-center gap-1.5">
              <ArrowRightCircle className="w-3.5 h-3.5" />
              Rolling Over to Tomorrow ({pendingCarryOver.length})
            </h3>
            {pendingCarryOver.length === 0 ? (
              <p className="text-xs text-zinc-500">No carry-over tasks pending.</p>
            ) : (
              pendingCarryOver.map((task) => (
                <div
                  key={task.id}
                  className="px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300"
                >
                  {task.title}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold"
          >
            Wrap Up Day
          </button>
        </div>
      </div>
    </div>
  );
};

export default ShutdownModal;
