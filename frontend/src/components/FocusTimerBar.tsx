import { FC, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Coffee,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Square,
  Timer,
} from 'lucide-react';
import { FocusTimerState } from 'hooks/useFocusTimer';
import { Task, TimerMode } from 'shared/types';
import { formatDuration } from 'utils/task-parser';

interface FocusTimerBarProps {
  timer: FocusTimerState;
  pendingTasks: Task[];
  onSetMode: (mode: TimerMode) => void;
  onSelectPreset: (minutes: number) => void;
  onSelectTask: (task: Task | null) => void;
  onStart: () => void;
  onTogglePause: () => void;
  onStopAndLog: () => void;
  onMarkFinishedComplete: (taskId: string) => void;
  onToggleSubtask: (subtaskId: string) => void;
  onExtendMinutes: (minutes: number) => void;
  onStartBreak: () => void;
  onDismissPrompt: () => void;
}

const PRESETS = [15, 25, 45, 60];

const MODE_HELP: Record<TimerMode, string> = {
  pomodoro: 'Focused work block followed by a short break',
  countdown: 'Fixed countdown timebox for the selected task',
  stopwatch: 'Counts up to track actual time spent',
};

const FocusTimerBar: FC<FocusTimerBarProps> = ({
  timer,
  pendingTasks,
  onSetMode,
  onSelectPreset,
  onSelectTask,
  onStart,
  onTogglePause,
  onStopAndLog,
  onMarkFinishedComplete,
  onToggleSubtask,
  onExtendMinutes,
  onStartBreak,
  onDismissPrompt,
}) => {
  const [zenOpen, setZenOpen] = useState(false);

  const displaySeconds = timer.isRunning
    ? timer.mode === 'stopwatch'
      ? timer.elapsedSeconds
      : timer.remainingSeconds
    : timer.mode === 'stopwatch'
      ? 0
      : timer.totalTargetSeconds;

  const progressPercent =
    timer.mode === 'stopwatch' || timer.totalTargetSeconds === 0
      ? timer.isRunning
        ? 100
        : 0
      : Math.min(
          100,
          Math.max(
            0,
            ((timer.totalTargetSeconds - timer.remainingSeconds) / timer.totalTargetSeconds) * 100,
          ),
        );

  const activeTaskLive =
    pendingTasks.find((t) => t.id === timer.activeTask?.id) ?? timer.activeTask;

  if (timer.finishedPromptTask) {
    return (
      <div className="min-h-16 bg-emerald-50 dark:bg-emerald-950/90 border-t border-emerald-300 dark:border-emerald-500/40 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div className="truncate">
            <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              Focus session complete!
            </div>
            <div className="text-xs text-emerald-700 dark:text-emerald-300/80 truncate">
              Finished block for &ldquo;{timer.finishedPromptTask.title}&rdquo;
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onMarkFinishedComplete(timer.finishedPromptTask!.id);
              onDismissPrompt();
              setZenOpen(false);
            }}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold"
          >
            Mark Done
          </button>
          <button
            type="button"
            onClick={() => onExtendMinutes(10)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            10m
          </button>
          <button
            type="button"
            onClick={onStartBreak}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-medium"
          >
            <Coffee className="w-3.5 h-3.5" />
            Break
          </button>
          <button
            type="button"
            onClick={onDismissPrompt}
            className="px-2 py-1.5 text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Zen Focus Fullscreen Overlay */}
      {zenOpen && (
        <div className="fixed inset-0 z-50 bg-[#0b0d12]/95 backdrop-blur-md flex flex-col items-center justify-center p-6">
          <button
            type="button"
            onClick={() => setZenOpen(false)}
            className="absolute top-6 right-6 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-xs text-zinc-300"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            Exit Zen Mode
          </button>

          <p className="text-xs uppercase tracking-widest text-indigo-400 font-semibold">
            {timer.isBreak ? 'Recharge Break' : `${timer.mode} Focus`}
          </p>
          <h2 className="text-2xl font-bold text-zinc-100 mt-1 text-center max-w-lg">
            {timer.isBreak
              ? 'Step away from the screen for a few minutes'
              : activeTaskLive?.title ?? 'Deep Focus Session'}
          </h2>

          {/* Circular Progress Ring */}
          <div className="relative w-64 h-64 my-8 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="rgba(63,63,70,0.4)"
                strokeWidth="6"
              />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke={timer.isBreak ? '#34d399' : '#6366f1'}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 52}
                strokeDashoffset={2 * Math.PI * 52 * (1 - progressPercent / 100)}
                className="transition-all duration-1000"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-5xl font-bold text-zinc-100 tabular-nums">
                {formatDuration(displaySeconds)}
              </span>
              <span className="text-xs text-zinc-400 mt-1">
                {timer.isRunning ? (timer.isPaused ? 'Paused' : 'Focusing') : 'Ready'}
              </span>
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-3">
            {!timer.isRunning ? (
              <button
                type="button"
                onClick={onStart}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Focus
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold"
                >
                  {timer.isPaused ? (
                    <>
                      <Play className="w-4 h-4 fill-current" /> Resume
                    </>
                  ) : (
                    <>
                      <Pause className="w-4 h-4 fill-current" /> Pause
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onStopAndLog}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop &amp; Log
                </button>
                {activeTaskLive && (
                  <button
                    type="button"
                    onClick={() => {
                      onMarkFinishedComplete(activeTaskLive.id);
                      onStopAndLog();
                      setZenOpen(false);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Complete Task
                  </button>
                )}
              </>
            )}
          </div>

          {/* Subtasks inside Zen Mode */}
          {activeTaskLive && activeTaskLive.subtasks.length > 0 && (
            <div className="mt-8 w-full max-w-md bg-zinc-900/70 border border-zinc-800 rounded-xl p-4 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                Checklist
              </div>
              {activeTaskLive.subtasks.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onToggleSubtask(sub.id)}
                  className="w-full flex items-center gap-2.5 text-left text-xs py-1 text-zinc-200 hover:text-white"
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center ${
                      sub.completed
                        ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                        : 'border-zinc-600'
                    }`}
                  >
                    {sub.completed && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span className={sub.completed ? 'line-through text-zinc-500' : ''}>
                    {sub.title}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Persistent Focus Dock */}
      <div className="relative bg-white dark:bg-[#12141a] border-t border-zinc-200 dark:border-zinc-800/90">
        {timer.isRunning && (
          <div
            className={`h-0.5 transition-all duration-1000 ${
              timer.isBreak ? 'bg-emerald-400' : 'bg-indigo-500'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        )}

        <div className="min-h-14 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
          {/* Left: Task Selector or Active Task */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1 max-w-md">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                timer.isRunning
                  ? timer.isBreak
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-indigo-500/20 text-indigo-400'
                  : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-500'
              }`}
            >
              {timer.isBreak ? <Coffee className="w-4 h-4" /> : <Timer className="w-4 h-4" />}
            </div>

            {timer.isRunning ? (
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {timer.isBreak ? 'Recharge Break' : activeTaskLive?.title ?? 'Deep Focus Session'}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {timer.isPaused ? 'Paused · synced to Menu Bar' : 'Focusing · live in Menu Bar'}
                </div>
              </div>
            ) : (
              <select
                value={activeTaskLive?.id ?? ''}
                onChange={(e) => {
                  const found = pendingTasks.find((t) => t.id === e.target.value) ?? null;
                  onSelectTask(found);
                }}
                aria-label="Select task to focus on"
                className="flex-1 min-w-0 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 outline-none truncate"
              >
                <option value="">Free Focus Session (or pick a task)...</option>
                {pendingTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.estimatedMinutes}m)
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Middle: Mode + Presets */}
          <div className="hidden lg:flex items-center gap-2">
            <div
              className="flex items-center bg-zinc-100 dark:bg-zinc-900 rounded-lg p-0.5 border border-zinc-200 dark:border-zinc-800"
              title={MODE_HELP[timer.mode]}
            >
              {(
                [
                  { id: 'pomodoro', label: 'Pomodoro' },
                  { id: 'countdown', label: 'Countdown' },
                  { id: 'stopwatch', label: 'Stopwatch' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={timer.isRunning}
                  onClick={() => onSetMode(m.id)}
                  title={MODE_HELP[m.id]}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    timer.mode === m.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300 disabled:opacity-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {!timer.isRunning && timer.mode !== 'stopwatch' && (
              <div className="flex items-center gap-1">
                {PRESETS.map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => onSelectPreset(min)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
                      timer.presetMinutes === min
                        ? 'bg-indigo-500/20 text-indigo-500 dark:text-indigo-300 border border-indigo-500/30'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {min}m
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Clock + Action Controls */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`font-mono text-lg font-bold tabular-nums ${
                timer.isRunning
                  ? 'text-indigo-500 dark:text-indigo-300'
                  : 'text-zinc-800 dark:text-zinc-300'
              }`}
            >
              {formatDuration(displaySeconds)}
            </span>

            {!timer.isRunning ? (
              <button
                type="button"
                onClick={onStart}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="p-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white transition-colors"
                  title={timer.isPaused ? 'Resume' : 'Pause'}
                >
                  {timer.isPaused ? (
                    <Play className="w-4 h-4 fill-current" />
                  ) : (
                    <Pause className="w-4 h-4 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onStopAndLog}
                  className="p-2 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors"
                  title="Stop & log elapsed time"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setZenOpen(true)}
              title="Open Zen Focus Mode"
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

export default FocusTimerBar;
