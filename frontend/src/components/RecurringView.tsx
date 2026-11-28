import { FC, FormEvent, useState } from 'react';
import { Flame, Pause, Play, Plus, Repeat, Trash2 } from 'lucide-react';
import { CreateRecurringTemplateInput, RecurrenceCadence, RecurringTemplate } from 'shared/types';
import { formatMinutesShort } from 'utils/task-parser';

interface RecurringViewProps {
  templates: RecurringTemplate[];
  onCreate: (input: CreateRecurringTemplateInput) => Promise<void>;
  onToggle: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const RecurringView: FC<RecurringViewProps> = ({ templates, onCreate, onToggle, onDelete }) => {
  const [title, setTitle] = useState('');
  const [cadence, setCadence] = useState<RecurrenceCadence>('weekdays');
  const [estimatedMinutes, setEstimatedMinutes] = useState(20);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onCreate({ title: title.trim(), cadence, estimatedMinutes });
    setTitle('');
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-6 max-w-4xl space-y-6 pb-20 md:pb-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          Automated Daily Habits
        </p>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
          Daily &amp; Recurring Tasks
        </h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          These spawn fresh every morning automatically — independent of whether yesterday&apos;s instance was finished.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#161820] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-wrap items-center gap-3 shadow-xs"
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Morning standup prep, Inbox zero triage, Review PRs..."
          className="flex-1 min-w-[220px] bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 outline-none"
        />
        <select
          value={cadence}
          onChange={(e) => setCadence(e.target.value as RecurrenceCadence)}
          className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
        >
          <option value="daily">Every Day</option>
          <option value="weekdays">Weekdays (Mon–Fri)</option>
          <option value="weekly">Weekly</option>
        </select>
        <input
          type="number"
          min={5}
          max={240}
          step={5}
          value={estimatedMinutes}
          onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
          className="w-20 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
          title="Estimated minutes"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Routine
        </button>
      </form>

      <div className="space-y-2.5">
        {templates.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 text-center text-xs text-zinc-500">
            No recurring templates yet. Create your daily workday routines above.
          </div>
        ) : (
          templates.map((tpl) => (
            <div
              key={tpl.id}
              className={`flex items-center justify-between gap-4 px-4 py-3 rounded-xl border transition-colors ${
                tpl.active
                  ? 'bg-white dark:bg-[#161820] border-zinc-200 dark:border-zinc-800/80'
                  : 'bg-zinc-100/60 dark:bg-zinc-900/40 border-zinc-200/70 dark:border-zinc-800/40 opacity-60'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Repeat className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" />
                  <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                    {tpl.title}
                  </span>
                </div>
                <div className="flex items-center gap-3 mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="capitalize px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                    {tpl.cadence}
                  </span>
                  <span>{formatMinutesShort(tpl.estimatedMinutes)}</span>
                  <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300">
                    <Flame className="w-3 h-3" />
                    {tpl.streak}d streak
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggle(tpl.id)}
                  className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300"
                  title={tpl.active ? 'Pause routine' : 'Resume routine'}
                >
                  {tpl.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(tpl.id)}
                  className="p-2 rounded-lg text-zinc-400 dark:text-zinc-500 hover:text-rose-500 hover:bg-rose-500/10"
                  title="Delete routine"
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

export default RecurringView;
