import { useCallback, useEffect, useRef, useState } from 'react';
import { desktopApi } from 'services/desktop-bridge';
import { Task, TimerMode } from 'shared/types';
import { formatDuration } from 'utils/task-parser';

export interface FocusTimerState {
  activeTask: Task | null;
  mode: TimerMode;
  presetMinutes: number;
  isRunning: boolean;
  isPaused: boolean;
  isBreak: boolean;
  remainingSeconds: number;
  elapsedSeconds: number;
  totalTargetSeconds: number;
  finishedPromptTask: Task | null;
}

function playCompletionChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 pleasant chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.48);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

export function useFocusTimer(
  pomodoroFocusMinutes: number,
  pomodoroBreakMinutes: number,
  onSessionLogged: () => void,
) {
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [mode, setMode] = useState<TimerMode>('pomodoro');
  const [presetMinutes, setPresetMinutes] = useState(pomodoroFocusMinutes || 25);
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isBreak, setIsBreak] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState((pomodoroFocusMinutes || 25) * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [totalTargetSeconds, setTotalTargetSeconds] = useState((pomodoroFocusMinutes || 25) * 60);
  const [finishedPromptTask, setFinishedPromptTask] = useState<Task | null>(null);

  const startedAtRef = useRef<string | null>(null);

  const syncTray = useCallback(
    (running: boolean, paused: boolean, title: string, seconds: number) => {
      void desktopApi.updateTrayTimer({
        active: running,
        isPaused: paused,
        title,
        formattedTime: formatDuration(seconds),
      });
    },
    [],
  );

  const selectPresetMinutes = useCallback(
    (minutes: number) => {
      setPresetMinutes(minutes);
      if (!isRunning) {
        setTotalTargetSeconds(minutes * 60);
        setRemainingSeconds(minutes * 60);
      }
    },
    [isRunning],
  );

  const startForTask = useCallback(
    (task: Task | null, chosenMode: TimerMode = mode, customMinutes?: number) => {
      const targetMinutes =
        customMinutes ??
        (chosenMode === 'pomodoro'
          ? presetMinutes
          : task
            ? Math.max(5, task.estimatedMinutes || presetMinutes)
            : presetMinutes);
      const targetSec = targetMinutes * 60;

      setActiveTask(task);
      setMode(chosenMode);
      setIsBreak(false);
      setIsRunning(true);
      setIsPaused(false);
      setElapsedSeconds(0);
      setTotalTargetSeconds(targetSec);
      setRemainingSeconds(chosenMode === 'stopwatch' ? 0 : targetSec);
      setFinishedPromptTask(null);
      startedAtRef.current = new Date().toISOString();
      syncTray(
        true,
        false,
        task?.title ?? 'Deep Focus',
        chosenMode === 'stopwatch' ? 0 : targetSec,
      );
    },
    [mode, presetMinutes, syncTray],
  );

  const togglePause = useCallback(() => {
    if (!isRunning) {
      return;
    }
    setIsPaused((prev) => {
      const next = !prev;
      const displaySec = mode === 'stopwatch' ? elapsedSeconds : remainingSeconds;
      syncTray(true, next, activeTask?.title ?? 'Deep Focus', displaySec);
      return next;
    });
  }, [activeTask, elapsedSeconds, isRunning, mode, remainingSeconds, syncTray]);

  const stopAndLog = useCallback(async () => {
    if (isRunning && !isBreak && elapsedSeconds >= 10 && startedAtRef.current) {
      await desktopApi.logFocusSession({
        taskId: activeTask?.id ?? null,
        taskTitle: activeTask?.title ?? 'Deep Focus Session',
        mode,
        durationSeconds: elapsedSeconds,
        startedAt: startedAtRef.current,
        endedAt: new Date().toISOString(),
      });
      onSessionLogged();
    }
    setIsRunning(false);
    setIsPaused(false);
    setIsBreak(false);
    setElapsedSeconds(0);
    setRemainingSeconds(presetMinutes * 60);
    setTotalTargetSeconds(presetMinutes * 60);
    startedAtRef.current = null;
    syncTray(false, false, '', 0);
  }, [activeTask, elapsedSeconds, isBreak, isRunning, mode, onSessionLogged, presetMinutes, syncTray]);

  const extendMinutes = useCallback(
    (extraMinutes: number) => {
      const task = finishedPromptTask ?? activeTask;
      startForTask(task, 'countdown', extraMinutes);
    },
    [activeTask, finishedPromptTask, startForTask],
  );

  const startBreak = useCallback(() => {
    const breakSec = pomodoroBreakMinutes * 60;
    setFinishedPromptTask(null);
    setIsBreak(true);
    setIsRunning(true);
    setIsPaused(false);
    setElapsedSeconds(0);
    setTotalTargetSeconds(breakSec);
    setRemainingSeconds(breakSec);
    syncTray(true, false, 'Break', breakSec);
  }, [pomodoroBreakMinutes, syncTray]);

  const dismissPrompt = useCallback(() => {
    setFinishedPromptTask(null);
  }, []);

  useEffect(() => {
    return desktopApi.onTrayTimerToggle(() => {
      togglePause();
    });
  }, [togglePause]);

  useEffect(() => {
    if (!isRunning || isPaused) {
      return;
    }
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      if (mode === 'stopwatch') {
        setRemainingSeconds((prev) => {
          const next = prev + 1;
          syncTray(true, false, activeTask?.title ?? 'Deep Focus', next);
          return next;
        });
      } else {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            playCompletionChime();
            void (async () => {
              if (!isBreak && startedAtRef.current) {
                await desktopApi.logFocusSession({
                  taskId: activeTask?.id ?? null,
                  taskTitle: activeTask?.title ?? 'Deep Focus Session',
                  mode,
                  durationSeconds: totalTargetSeconds,
                  startedAt: startedAtRef.current,
                  endedAt: new Date().toISOString(),
                });
                onSessionLogged();
                await desktopApi.notify(
                  'Focus Session Complete',
                  activeTask
                    ? `Finished timer for "${activeTask.title}". Mark it complete or take a break.`
                    : 'Great focus session! Time for a short break.',
                );
                if (activeTask) {
                  setFinishedPromptTask(activeTask);
                }
              } else if (isBreak) {
                await desktopApi.notify('Break Over', 'Ready to jump back into your next task?');
              }
              setIsRunning(false);
              setIsPaused(false);
              setIsBreak(false);
              startedAtRef.current = null;
              syncTray(false, false, '', 0);
            })();
            return 0;
          }
          const next = prev - 1;
          syncTray(true, false, isBreak ? 'Break' : activeTask?.title ?? 'Deep Focus', next);
          return next;
        });
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [
    activeTask,
    isBreak,
    isPaused,
    isRunning,
    mode,
    onSessionLogged,
    syncTray,
    totalTargetSeconds,
  ]);

  return {
    state: {
      activeTask,
      mode,
      presetMinutes,
      isRunning,
      isPaused,
      isBreak,
      remainingSeconds,
      elapsedSeconds,
      totalTargetSeconds,
      finishedPromptTask,
    } as FocusTimerState,
    setMode,
    setActiveTask,
    selectPresetMinutes,
    startForTask,
    togglePause,
    stopAndLog,
    extendMinutes,
    startBreak,
    dismissPrompt,
  };
}
