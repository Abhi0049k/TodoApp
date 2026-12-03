import { FC, useCallback, useEffect, useRef, useState } from 'react';
import {
  BellOff,
  Check,
  CheckCircle2,
  Coffee,
  Lock,
  Moon,
  Pause,
  Play,
  Shield,
  Square,
  Unlock,
} from 'lucide-react';
import { FocusTimerState } from 'hooks/useFocusTimer';
import {
  clearNativeFocusNotification,
  enterNativeFocusMode,
  exitNativeFocusMode,
  isAndroidNative,
  onFocusNotificationAction,
  requestAndroidDndPermission,
  setNativeDimMode,
  updateNativeFocusNotification,
} from 'services/focus-mode';
import { Task, TimerMode } from 'shared/types';
import { formatDuration, formatMinutesShort } from 'utils/task-parser';

interface FocusModeOverlayProps {
  open: boolean;
  pendingTasks: Task[];
  completedCount: number;
  timer: FocusTimerState;
  onExit: () => void;
  onSelectTask: (task: Task | null) => void;
  onToggleTaskStatus: (id: string) => Promise<void>;
  onSetMode: (mode: TimerMode) => void;
  onSelectPreset: (minutes: number) => void;
  onStart: (task: Task | null) => void;
  onTogglePause: () => void;
  onStopAndLog: () => void;
  onStartBreak: () => void;
}

const PRESETS = [15, 25, 45, 60];

const FocusModeOverlay: FC<FocusModeOverlayProps> = ({
  open,
  pendingTasks,
  completedCount,
  timer,
  onExit,
  onSelectTask,
  onToggleTaskStatus,
  onSetMode,
  onSelectPreset,
  onStart,
  onTogglePause,
  onStopAndLog,
  onStartBreak,
}) => {
  const [dndEnabled, setDndEnabled] = useState(false);
  const [dndGranted, setDndGranted] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [autoDimEnabled, setAutoDimEnabled] = useState(true);
  const [isStandby, setIsStandby] = useState(false);
  const [burnInShift, setBurnInShift] = useState({ x: 0, y: 0 });
  const [holdProgress, setHoldProgress] = useState(0);
  const holdIntervalRef = useRef<number | null>(null);
  const standbyTimerRef = useRef<number | null>(null);

  const resetStandbyTimer = useCallback(() => {
    setIsStandby(false);
    void setNativeDimMode(false);
    if (standbyTimerRef.current) {
      clearTimeout(standbyTimerRef.current);
      standbyTimerRef.current = null;
    }
    if (open && autoDimEnabled) {
      standbyTimerRef.current = window.setTimeout(() => {
        setIsStandby(true);
        void setNativeDimMode(true);
      }, 5000);
    }
  }, [open, autoDimEnabled]);

  useEffect(() => {
    if (!open) {
      setIsStandby(false);
      if (standbyTimerRef.current) clearTimeout(standbyTimerRef.current);
      return;
    }
    resetStandbyTimer();
    return () => {
      if (standbyTimerRef.current) clearTimeout(standbyTimerRef.current);
      void setNativeDimMode(false);
    };
  }, [open, autoDimEnabled, resetStandbyTimer]);

  // Subtle OLED burn-in protection shift every 60s while in Standby
  useEffect(() => {
    if (!isStandby) {
      setBurnInShift({ x: 0, y: 0 });
      return;
    }
    const id = window.setInterval(() => {
      setBurnInShift({
        x: Math.floor(Math.random() * 17) - 8,
        y: Math.floor(Math.random() * 25) - 12,
      });
    }, 60_000);
    return () => clearInterval(id);
  }, [isStandby]);

  useEffect(() => {
    if (!open) return;
    const activate = async () => {
      const res = await enterNativeFocusMode();
      setDndEnabled(Boolean(res.dndEnabled));
      setDndGranted(Boolean(res.dndGranted));
      setPinned(Boolean(res.pinned));
    };
    void activate();

    // Re-apply DND + Pinning when returning from Android Do Not Disturb Settings
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void activate();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      void exitNativeFocusMode();
    };
  }, [open]);

  // Handle interactive button taps directly from the Android Lock-Screen Focus Notification
  useEffect(() => {
    if (!open || !isAndroidNative) {
      return;
    }
    return onFocusNotificationAction((evt) => {
      if (evt.action === 'complete' && evt.taskId) {
        void onToggleTaskStatus(evt.taskId);
      } else if (evt.action === 'toggle_pause') {
        onTogglePause();
      } else if (evt.action === 'exit') {
        void exitNativeFocusMode();
        onExit();
      }
    });
  }, [open, onToggleTaskStatus, onTogglePause, onExit]);

  // Push live Done/Pending summary + active timer to the Android Lock-Screen Focus Notification
  const notifMinuteBucket = Math.floor(
    (timer.mode === 'stopwatch' ? timer.elapsedSeconds : timer.remainingSeconds) / 10,
  );
  useEffect(() => {
    if (!isAndroidNative) {
      return;
    }
    if (!open) {
      void clearNativeFocusNotification();
      return;
    }
    const currentTask =
      pendingTasks.find((t) => t.id === timer.activeTask?.id) ??
      timer.activeTask ??
      pendingTasks[0] ??
      null;
    const secs = timer.isRunning
      ? timer.mode === 'stopwatch'
        ? timer.elapsedSeconds
        : timer.remainingSeconds
      : timer.mode === 'stopwatch'
        ? 0
        : timer.totalTargetSeconds;
    const timerLabel = timer.isRunning
      ? `${timer.isPaused ? 'Paused ' : ''}${formatDuration(secs)}`
      : '';
    void updateNativeFocusNotification({
      doneCount: completedCount,
      pendingCount: pendingTasks.length,
      activeTaskId: currentTask?.id ?? '',
      activeTaskTitle: currentTask?.title ?? '',
      timerLabel,
      isRunning: timer.isRunning,
      isPaused: timer.isPaused,
      pendingTitles: pendingTasks.slice(0, 4).map((t) => t.title),
    });
  }, [
    open,
    completedCount,
    pendingTasks,
    timer.activeTask,
    timer.isRunning,
    timer.isPaused,
    timer.mode,
    timer.totalTargetSeconds,
    notifMinuteBucket,
  ]);

  if (!open) {
    return null;
  }

  const activeTask =
    pendingTasks.find((t) => t.id === timer.activeTask?.id) ?? timer.activeTask ?? pendingTasks[0] ?? null;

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

  const startHoldExit = () => {
    const startTime = Date.now();
    const duration = 1200;
    holdIntervalRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startTime) / duration) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        if (holdIntervalRef.current) clearInterval(holdIntervalRef.current);
        holdIntervalRef.current = null;
        setHoldProgress(0);
        void exitNativeFocusMode().then(() => onExit());
      }
    }, 30);
  };

  const cancelHoldExit = () => {
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
    setHoldProgress(0);
  };

  // Pure Black OLED Standby Display (auto-dimmed after 5s of inactivity)
  if (isStandby) {
    return (
      <div
        onClick={resetStandbyTimer}
        onTouchStart={resetStandbyTimer}
        className="fixed inset-0 z-50 bg-black text-zinc-300 flex flex-col items-center justify-center p-8 select-none cursor-pointer"
      >
        <div
          className="flex flex-col items-center text-center transition-transform duration-1000"
          style={{ transform: `translate(${burnInShift.x}px, ${burnInShift.y}px)` }}
        >
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-zinc-600 mb-3">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
            {timer.isBreak ? 'Break' : timer.isRunning ? 'Focusing' : 'Focus Standby'}
          </div>
          <div className="font-mono text-7xl font-light tracking-tight text-zinc-200 tabular-nums">
            {formatDuration(displaySeconds)}
          </div>
          {activeTask && (
            <div className="text-sm text-zinc-500 mt-4 max-w-xs truncate">{activeTask.title}</div>
          )}
          <div className="text-[11px] text-zinc-700 mt-10">Tap anywhere to wake</div>
        </div>
      </div>
    );
  }

  return (
    <div
      onPointerDown={resetStandbyTimer}
      className="fixed inset-0 z-50 bg-[#08090d] text-zinc-100 flex flex-col overflow-hidden select-none"
    >
      {/* Top Distraction-Free Status Bar */}
      <header className="px-5 pt-4 pb-3 border-b border-zinc-800/70 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
            Focus Mode
          </span>
          {dndEnabled && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-medium text-indigo-300">
              <BellOff className="w-3 h-3" />
              DND
            </span>
          )}
          {pinned && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-medium text-amber-300">
              <Lock className="w-3 h-3" />
              Pinned
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAutoDimEnabled((prev) => !prev)}
            title="Auto-dim to OLED Standby after 5 seconds of inactivity"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
              autoDimEnabled
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                : 'bg-zinc-900 border-zinc-800 text-zinc-500'
            }`}
          >
            <Moon className="w-3 h-3" />
            5s Dim
          </button>

          {/* Hold to Exit button */}
          <button
            type="button"
            onPointerDown={startHoldExit}
            onPointerUp={cancelHoldExit}
            onPointerLeave={cancelHoldExit}
            onPointerCancel={cancelHoldExit}
            className="relative overflow-hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700/80 text-xs font-medium text-zinc-300 active:scale-95 transition-transform"
          >
            <span
              className="absolute inset-y-0 left-0 bg-rose-500/30 transition-all duration-75"
              style={{ width: `${holdProgress}%` }}
            />
            <Unlock className="w-3.5 h-3.5 relative z-10" />
            <span className="relative z-10">Hold to Exit</span>
          </button>
        </div>
      </header>

      {/* Optional 1-time Android DND permission helper */}
      {isAndroidNative && !dndGranted && (
        <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-amber-200">
            <Shield className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Allow Do Not Disturb access to silence all phone notifications automatically.</span>
          </div>
          <button
            type="button"
            onClick={() => void requestAndroidDndPermission()}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[11px] font-semibold"
          >
            Allow
          </button>
        </div>
      )}

      {/* Main Scrollable Content: Timer + Today's Tasks ONLY */}
      <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col items-center gap-6">
        {/* Pomodoro / Timer Section */}
        <div className="w-full max-w-md flex flex-col items-center">
          {/* Mode selector */}
          <div className="flex items-center bg-zinc-900/90 rounded-lg p-0.5 border border-zinc-800 mb-4">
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
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  timer.mode === m.id
                    ? 'bg-indigo-500 text-white'
                    : 'text-zinc-400 hover:text-zinc-200 disabled:opacity-40'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Circular Progress Ring */}
          <div className="relative w-52 h-52 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="rgba(63,63,70,0.35)"
                strokeWidth="5.5"
              />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke={timer.isBreak ? '#34d399' : '#6366f1'}
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 52}
                strokeDashoffset={2 * Math.PI * 52 * (1 - progressPercent / 100)}
                className="transition-all duration-1000"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
              <span className="font-mono text-4xl font-bold text-white tabular-nums">
                {formatDuration(displaySeconds)}
              </span>
              <span className="text-[11px] text-indigo-300 mt-1 line-clamp-2">
                {timer.isBreak
                  ? 'Recharge Break'
                  : activeTask?.title ?? 'Select a task below'}
              </span>
            </div>
          </div>

          {/* Duration Presets */}
          {!timer.isRunning && timer.mode !== 'stopwatch' && (
            <div className="flex items-center gap-2 mt-4">
              {PRESETS.map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => onSelectPreset(min)}
                  className={`px-3 py-1 rounded-lg text-xs font-mono transition-colors ${
                    timer.presetMinutes === min
                      ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                      : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                  }`}
                >
                  {min}m
                </button>
              ))}
            </div>
          )}

          {/* Primary Timer Controls */}
          <div className="flex items-center gap-3 mt-5">
            {!timer.isRunning ? (
              <button
                type="button"
                onClick={() => onStart(activeTask)}
                className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold shadow-lg shadow-indigo-500/20"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Focus
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold"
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
                  className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop
                </button>
              </>
            )}

            {!timer.isRunning && (
              <button
                type="button"
                onClick={onStartBreak}
                className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium"
              >
                <Coffee className="w-3.5 h-3.5 text-emerald-400" />
                Break
              </button>
            )}
          </div>
        </div>

        {/* Today's Pending Tasks ONLY */}
        <div className="w-full max-w-md space-y-2.5 pb-6">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold uppercase tracking-wider text-zinc-400">
              Today&apos;s Focus List ({pendingTasks.length} left)
            </span>
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {completedCount} done
            </span>
          </div>

          {pendingTasks.length === 0 ? (
            <div className="p-6 rounded-xl bg-zinc-900/60 border border-zinc-800 text-center text-xs text-zinc-400">
              All tasks for today are complete! Great work.
            </div>
          ) : (
            <div className="space-y-2">
              {pendingTasks.map((task) => {
                const selected = activeTask?.id === task.id;
                return (
                  <div
                    key={task.id}
                    onClick={() => onSelectTask(task)}
                    className={`flex items-center gap-3 px-3.5 py-3 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-indigo-500/15 border-indigo-500/50'
                        : 'bg-zinc-900/70 border-zinc-800/80 hover:border-zinc-700'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label="Complete task"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onToggleTaskStatus(task.id);
                      }}
                      className="w-5 h-5 rounded-md border border-zinc-500 hover:border-emerald-400 flex items-center justify-center shrink-0"
                    >
                      <Check className="w-3 h-3 opacity-0 hover:opacity-100 text-emerald-400" />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-zinc-100 truncate">{task.title}</div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        {formatMinutesShort(task.estimatedMinutes)}
                        {task.scheduledStart ? ` · ${task.scheduledStart}` : ''}
                      </div>
                    </div>
                    {selected && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/25 text-indigo-300 shrink-0">
                        Active
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default FocusModeOverlay;
