import { FC, FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  Circle,
  Pause,
  Play,
  PlayCircle,
  Plus,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Task, TaskLifecycle, TaskPriority, TaskStatus, UpdateTaskInput } from 'shared/types';
import { computeScheduledEnd, findScheduleConflicts, parseTimeToMinutes } from 'utils/schedule-utils';
import { formatMinutesShort, getTodayDateString } from 'utils/task-parser';
import { SELECTABLE_TASK_STATUSES } from 'utils/task-status';

interface TaskDetailDrawerProps {
  task: Task | null;
  googleConnected: boolean;
  dayTasks?: Task[];
  onClose: () => void;
  onUpdate: (id: string, input: UpdateTaskInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onStartTimer: (task: Task) => void;
  onAddSubtask: (taskId: string, title: string) => Promise<void>;
  onToggleSubtask: (subtaskId: string) => Promise<void>;
  onDeleteSubtask: (subtaskId: string) => Promise<void>;
  onPushToCalendar: (taskId: string) => Promise<string | null>;
}

const TaskDetailDrawer: FC<TaskDetailDrawerProps> = ({
  task,
  googleConnected,
  dayTasks = [],
  onClose,
  onUpdate,
  onDelete,
  onStartTimer,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onPushToCalendar,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<TaskStatus>('pending');
  const [lifecycle, setLifecycle] = useState<TaskLifecycle>('day_bound');
  const [priority, setPriority] = useState<TaskPriority>(2);
  const [estimatedMinutes, setEstimatedMinutes] = useState(30);
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledStart, setScheduledStart] = useState('');
  const [scheduledEnd, setScheduledEnd] = useState('');
  const [category, setCategory] = useState('Work');
  const [newSubtask, setNewSubtask] = useState('');
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);
  const [pushing, setPushing] = useState(false);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setNotes(task.notes);
    setStatus(task.status);
    setLifecycle(task.lifecycle);
    setPriority(task.priority);
    setEstimatedMinutes(task.estimatedMinutes);
    setScheduledDate(task.scheduledDate);
    setScheduledStart(task.scheduledStart ?? '');
    setScheduledEnd(task.scheduledEnd ?? '');
    setCategory(task.category);
    setCalendarMessage(null);
  }, [task]);

  if (!task) {
    return null;
  }

  const handleSave = async () => {
    await onUpdate(task.id, {
      title,
      notes,
      lifecycle,
      priority,
      estimatedMinutes,
      scheduledDate,
      scheduledStart: scheduledStart || null,
      scheduledEnd: scheduledEnd || null,
      category,
    });
  };

  const handleAddSubtaskSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSubtask.trim()) return;
    await onAddSubtask(task.id, newSubtask.trim());
    setNewSubtask('');
  };

  const handleCalendarPush = async () => {
    setPushing(true);
    setCalendarMessage(null);
    await handleSave();
    const err = await onPushToCalendar(task.id);
    setCalendarMessage(err ? err : 'Synced to Google Calendar');
    setPushing(false);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#12141a] border-l border-zinc-200 dark:border-zinc-800 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onStartTimer(task)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Focus Now
            </button>
            <button
              type="button"
              disabled={!googleConnected || pushing}
              onClick={handleCalendarPush}
              title={
                googleConnected
                  ? 'Block time on Google Calendar'
                  : 'Connect Google Calendar in Settings first'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-800 dark:text-zinc-200 text-xs font-medium transition-colors"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              {pushing ? 'Syncing...' : task.googleEventId ? 'Update Event' : 'Time-Block'}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {calendarMessage && (
            <div className="text-xs px-3 py-2 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-700 dark:text-indigo-200">
              {calendarMessage}
            </div>
          )}

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
              Task Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleSave}
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 outline-none"
            />
          </div>

          {/* Task Status */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500">
                Status
              </label>
              {status === 'expired' && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                  Expired
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SELECTABLE_TASK_STATUSES.map((opt) => {
                const isSelected = status === opt.id;
                const iconMap = {
                  pending: Circle,
                  in_progress: PlayCircle,
                  completed: Check,
                  sidelined: Pause,
                  cancelled: XCircle,
                } as const;
                const activeStyleMap = {
                  pending:
                    'bg-zinc-200/80 dark:bg-zinc-800 border-zinc-400 dark:border-zinc-600 text-zinc-900 dark:text-zinc-100',
                  in_progress:
                    'bg-sky-500/15 border-sky-500/50 text-sky-700 dark:text-sky-200',
                  completed:
                    'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-200',
                  sidelined:
                    'bg-violet-500/15 border-violet-500/50 text-violet-700 dark:text-violet-200',
                  cancelled:
                    'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-200',
                } as const;
                const Icon = iconMap[opt.id];
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setStatus(opt.id);
                      void onUpdate(task.id, { status: opt.id });
                    }}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? activeStyleMap[opt.id]
                        : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{opt.label}</span>
                    </div>
                    <div className="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lifecycle Behavior */}
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
              Lifecycle Rule
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'day_bound', label: 'Day-Bound', hint: 'Expires tonight' },
                  { id: 'carry_over', label: 'Carry-Over', hint: 'Rolls to tomorrow' },
                  { id: 'recurring', label: 'Recurring', hint: 'Fresh each cycle' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setLifecycle(opt.id);
                    void onUpdate(task.id, { lifecycle: opt.id });
                  }}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    lifecycle === opt.id
                      ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-700 dark:text-indigo-200'
                      : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">{opt.hint}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Priority, Estimate, Category */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => {
                  const p = Number(e.target.value) as TaskPriority;
                  setPriority(p);
                  void onUpdate(task.id, { priority: p });
                }}
                className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
              >
                <option value={1}>P1 Urgent</option>
                <option value={2}>P2 High</option>
                <option value={3}>P3 Medium</option>
                <option value={4}>P4 Low</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                Estimate (min)
              </label>
              <input
                type="number"
                min={5}
                max={480}
                step={5}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                onBlur={handleSave}
                className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                Category
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                onBlur={handleSave}
                className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
              />
            </div>
          </div>

          {/* Schedule Date & Time Block */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                Date
              </label>
              <input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                onBlur={handleSave}
                className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                Start Time
              </label>
              <input
                type="time"
                value={scheduledStart}
                onChange={(e) => setScheduledStart(e.target.value)}
                onBlur={handleSave}
                className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
                End Time
              </label>
              <input
                type="time"
                value={scheduledEnd}
                onChange={(e) => setScheduledEnd(e.target.value)}
                onBlur={handleSave}
                className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2 py-2 text-xs text-zinc-800 dark:text-zinc-200 outline-none"
              />
            </div>
          </div>

          {/* Live Schedule Clash Warning (only for upcoming/ongoing slots — still allows saving) */}
          {(() => {
            const endComputed = computeScheduledEnd(
              scheduledStart,
              estimatedMinutes,
              scheduledEnd || null,
            );
            const endMin = parseTimeToMinutes(endComputed);
            if (!scheduledStart || !endComputed || endMin === null || scheduledDate !== task.scheduledDate) {
              return null;
            }
            const todayStr = getTodayDateString();
            const now = new Date();
            const currentMin = now.getHours() * 60 + now.getMinutes();
            if (scheduledDate < todayStr || (scheduledDate === todayStr && endMin <= currentMin)) {
              return null;
            }
            const liveConflicts = findScheduleConflicts(
              scheduledStart,
              endComputed,
              dayTasks,
              [],
              task.id,
            );
            if (liveConflicts.length === 0) {
              return null;
            }
            return (
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">Time clash detected:</p>
                  {liveConflicts.map((c, idx) => (
                    <p key={`${c.title}-${idx}`} className="text-[11px]">
                      • {c.title} ({c.start}–{c.end})
                    </p>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Tracked Time Info */}
          <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400">
            <span>Tracked Focus Time</span>
            <span className="font-mono text-zinc-900 dark:text-zinc-200">
              {formatMinutesShort(Math.round(task.actualSeconds / 60))} /{' '}
              {formatMinutesShort(task.estimatedMinutes)}
            </span>
          </div>

          {/* Subtasks */}
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-2">
              Subtasks ({task.subtasks.filter((s) => s.completed).length}/{task.subtasks.length})
            </label>
            <div className="space-y-1.5 mb-2">
              {task.subtasks.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800/70"
                >
                  <button
                    type="button"
                    onClick={() => onToggleSubtask(sub.id)}
                    className="flex items-center gap-2 text-xs text-left flex-1"
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center ${
                        sub.completed
                          ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                          : 'border-zinc-400 dark:border-zinc-600'
                      }`}
                    >
                      {sub.completed && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span
                      className={
                        sub.completed
                          ? 'line-through text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-800 dark:text-zinc-200'
                      }
                    >
                      {sub.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSubtask(sub.id)}
                    className="text-zinc-400 hover:text-rose-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddSubtaskSubmit} className="flex gap-2">
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                placeholder="Add a step..."
                className="flex-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 rounded-lg px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-200 outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1.5">
              Notes &amp; Links
            </label>
            <textarea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={handleSave}
              placeholder="Paste PR links, meeting notes, or context..."
              className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 rounded-lg p-3 text-xs text-zinc-900 dark:text-zinc-200 outline-none resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <button
            type="button"
            onClick={async () => {
              await onDelete(task.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs text-rose-500 hover:text-rose-400"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Task
          </button>
          <button
            type="button"
            onClick={async () => {
              await handleSave();
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold"
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default TaskDetailDrawer;
