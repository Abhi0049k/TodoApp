import { FC, useState } from 'react';
import { CheckCircle2, Flame, Pause, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { Task } from 'shared/types';
import { formatMinutesShort } from 'utils/task-parser';

interface ArchiveViewProps {
  tasks: Task[];
  onRevive: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

type ArchiveFilter = 'all' | 'completed' | 'sidelined' | 'cancelled' | 'expired';

const ArchiveView: FC<ArchiveViewProps> = ({ tasks, onRevive, onDelete }) => {
  const [filter, setFilter] = useState<ArchiveFilter>('all');

  const filtered = tasks.filter((t) => (filter === 'all' ? true : t.status === filter));

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-6 max-w-4xl space-y-6 pb-20 md:pb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Task Log
          </p>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
            History &amp; Archive
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Completed, sidelined, cancelled, and expired tasks. Revive anything back into Today with one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center bg-zinc-100 dark:bg-zinc-900 rounded-lg p-1 border border-zinc-200 dark:border-zinc-800 text-xs">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'completed', label: 'Completed' },
              { id: 'sidelined', label: 'Sidelined' },
              { id: 'cancelled', label: 'Cancelled' },
              { id: 'expired', label: 'Missed' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1 rounded-md font-medium transition-colors ${
                filter === tab.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 text-center text-xs text-zinc-500">
            No archived tasks in this filter yet.
          </div>
        ) : (
          filtered.map((task) => {
            const statusLabel =
              task.status === 'completed'
                ? 'Completed'
                : task.status === 'sidelined'
                  ? 'Sidelined'
                  : task.status === 'cancelled'
                    ? 'Cancelled'
                    : 'Expired day-bound';
            const statusColor =
              task.status === 'completed'
                ? 'text-emerald-600 dark:text-emerald-300/80'
                : task.status === 'sidelined'
                  ? 'text-violet-600 dark:text-violet-300/80'
                  : task.status === 'cancelled'
                    ? 'text-rose-600 dark:text-rose-300/80'
                    : 'text-amber-600 dark:text-amber-300/80';

            return (
              <div
                key={task.id}
                className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {task.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
                    ) : task.status === 'sidelined' ? (
                      <Pause className="w-4 h-4 text-violet-500 dark:text-violet-400 shrink-0" />
                    ) : task.status === 'cancelled' ? (
                      <XCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                    ) : (
                      <Flame className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                    )}
                    <span
                      className={`text-sm font-medium truncate ${
                        task.status === 'cancelled'
                          ? 'line-through text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-900 dark:text-zinc-200'
                      }`}
                    >
                      {task.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-[11px] text-zinc-500">
                    <span>{task.scheduledDate}</span>
                    <span className={statusColor}>{statusLabel}</span>
                    {task.actualSeconds > 0 && (
                      <span>Tracked {formatMinutesShort(Math.round(task.actualSeconds / 60))}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRevive(task.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-indigo-500/20 hover:text-indigo-600 dark:hover:text-indigo-300 text-xs text-zinc-700 dark:text-zinc-300 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Move to Today
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(task.id)}
                    className="p-1.5 rounded-lg text-zinc-400 dark:text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default ArchiveView;
