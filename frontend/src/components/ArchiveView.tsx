import { FC, useState } from 'react';
import { CheckCircle2, Flame, RotateCcw, Trash2 } from 'lucide-react';
import { Task } from 'shared/types';
import { formatMinutesShort } from 'utils/task-parser';

interface ArchiveViewProps {
  tasks: Task[];
  onRevive: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const ArchiveView: FC<ArchiveViewProps> = ({ tasks, onRevive, onDelete }) => {
  const [filter, setFilter] = useState<'all' | 'expired' | 'completed'>('all');

  const filtered = tasks.filter((t) => (filter === 'all' ? true : t.status === filter));

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-6 max-w-4xl space-y-6 pb-20 md:pb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Task Log
          </p>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
            History &amp; Missed Tasks
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Completed tasks and expired day-bound items. Revive anything back into Today with one click.
          </p>
        </div>

        <div className="flex items-center bg-zinc-100 dark:bg-zinc-900 rounded-lg p-1 border border-zinc-200 dark:border-zinc-800 text-xs">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'expired', label: 'Missed (Expired)' },
              { id: 'completed', label: 'Completed' },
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
          filtered.map((task) => (
            <div
              key={task.id}
              className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800/80"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {task.status === 'completed' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <Flame className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                  )}
                  <span className="text-sm font-medium text-zinc-900 dark:text-zinc-200 truncate">
                    {task.title}
                  </span>
                </div>
                <div className="flex items-center gap-3 mt-1 text-[11px] text-zinc-500">
                  <span>{task.scheduledDate}</span>
                  <span
                    className={
                      task.status === 'expired'
                        ? 'text-amber-600 dark:text-amber-300/80'
                        : 'text-emerald-600 dark:text-emerald-300/80'
                    }
                  >
                    {task.status === 'expired' ? 'Expired day-bound' : 'Completed'}
                  </span>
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
          ))
        )}
      </div>
    </div>
  );
};

export default ArchiveView;
