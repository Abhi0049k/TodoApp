export interface ScheduleTaskLike {
  id: string;
  title: string;
  status: string;
  estimatedMinutes: number;
  scheduledStart: string | null;
  scheduledEnd: string | null;
}

export interface ScheduleEventLike {
  title: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
}

export interface TimeInterval {
  startMin: number;
  endMin: number;
  title: string;
  source: 'task' | 'calendar';
}

export interface ScheduleConflict {
  title: string;
  source: 'task' | 'calendar';
  start: string;
  end: string;
}

export interface FreeSlot {
  start: string;
  end: string;
  durationMinutes: number;
}

/**
 * Parses a 24-hour HH:MM string into minutes since midnight.
 */
export function parseTimeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) {
    return null;
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

/**
 * Formats minutes since midnight into a zero-padded HH:MM string.
 */
export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Computes a valid HH:MM end time from scheduledStart and estimatedMinutes when explicitEnd is absent.
 */
export function computeScheduledEnd(
  scheduledStart: string | null | undefined,
  estimatedMinutes: number,
  explicitEnd?: string | null,
): string | null {
  const startMin = parseTimeToMinutes(scheduledStart);
  if (startMin === null) {
    return null;
  }
  const endMin = parseTimeToMinutes(explicitEnd);
  if (endMin !== null && endMin > startMin) {
    return formatMinutesToTime(endMin);
  }
  const duration = estimatedMinutes > 0 ? estimatedMinutes : 30;
  return formatMinutesToTime(startMin + duration);
}

/**
 * Extracts a HH:MM time interval from an ISO timestamp event, ignoring all-day or 0-min reminders.
 */
export function extractEventTimeRange(event: ScheduleEventLike): TimeInterval | null {
  if (event.allDay) {
    return null;
  }
  const startMatch = /T(\d{2}:\d{2})/.exec(event.startIso);
  const endMatch = /T(\d{2}:\d{2})/.exec(event.endIso);
  const startMin = parseTimeToMinutes(startMatch?.[1]);
  const endMin = parseTimeToMinutes(endMatch?.[1]);
  if (startMin === null || endMin === null || endMin <= startMin) {
    return null;
  }
  return { startMin, endMin, title: event.title, source: 'calendar' };
}

/**
 * Extracts a HH:MM time interval from an active time-blocked task.
 */
export function extractTaskTimeRange(
  task: ScheduleTaskLike,
  excludeTaskId?: string,
): TimeInterval | null {
  if (excludeTaskId && task.id === excludeTaskId) {
    return null;
  }
  if (
    task.status === 'completed' ||
    task.status === 'expired' ||
    task.status === 'cancelled' ||
    task.status === 'sidelined'
  ) {
    return null;
  }
  const startMin = parseTimeToMinutes(task.scheduledStart);
  if (startMin === null) {
    return null;
  }
  const computedEnd = computeScheduledEnd(
    task.scheduledStart,
    task.estimatedMinutes,
    task.scheduledEnd,
  );
  const endMin = parseTimeToMinutes(computedEnd);
  if (endMin === null || endMin <= startMin) {
    return null;
  }
  return { startMin, endMin, title: task.title, source: 'task' };
}

/**
 * Collects all busy intervals for a day from tasks and calendar events.
 */
function collectBusyIntervals(
  tasks: ScheduleTaskLike[],
  events: ScheduleEventLike[],
  excludeTaskId?: string,
): TimeInterval[] {
  const intervals: TimeInterval[] = [];
  for (const task of tasks) {
    const interval = extractTaskTimeRange(task, excludeTaskId);
    if (interval) {
      intervals.push(interval);
    }
  }
  for (const event of events) {
    const interval = extractEventTimeRange(event);
    if (interval) {
      intervals.push(interval);
    }
  }
  return intervals;
}

/**
 * Finds all tasks and calendar events overlapping a candidate [start, end) time window.
 */
export function findScheduleConflicts(
  start: string,
  end: string,
  tasks: ScheduleTaskLike[],
  events: ScheduleEventLike[],
  excludeTaskId?: string,
): ScheduleConflict[] {
  const startMin = parseTimeToMinutes(start);
  const endMin = parseTimeToMinutes(end);
  if (startMin === null || endMin === null || endMin <= startMin) {
    return [];
  }
  const busy = collectBusyIntervals(tasks, events, excludeTaskId);
  return busy
    .filter((item) => startMin < item.endMin && item.startMin < endMin)
    .sort((a, b) => a.startMin - b.startMin)
    .map((item) => ({
      title: item.title,
      source: item.source,
      start: formatMinutesToTime(item.startMin),
      end: formatMinutesToTime(item.endMin),
    }));
}

/**
 * Computes free time windows within [dayStart, dayEnd] after merging all busy blocks.
 */
export function computeFreeSlots(
  tasks: ScheduleTaskLike[],
  events: ScheduleEventLike[],
  dayStart: string = '09:00',
  dayEnd: string = '18:00',
  minSlotMinutes: number = 15,
): FreeSlot[] {
  const windowStart = parseTimeToMinutes(dayStart) ?? 9 * 60;
  const windowEnd = parseTimeToMinutes(dayEnd) ?? 18 * 60;
  if (windowEnd <= windowStart) {
    return [];
  }

  const clipped = collectBusyIntervals(tasks, events)
    .map((item) => ({
      startMin: Math.max(windowStart, item.startMin),
      endMin: Math.min(windowEnd, item.endMin),
    }))
    .filter((item) => item.endMin > item.startMin)
    .sort((a, b) => a.startMin - b.startMin);

  const merged: { startMin: number; endMin: number }[] = [];
  for (const block of clipped) {
    const prev = merged[merged.length - 1];
    if (prev && block.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, block.endMin);
    } else {
      merged.push({ ...block });
    }
  }

  const free: FreeSlot[] = [];
  let cursor = windowStart;
  for (const block of merged) {
    if (block.startMin - cursor >= minSlotMinutes) {
      free.push({
        start: formatMinutesToTime(cursor),
        end: formatMinutesToTime(block.startMin),
        durationMinutes: block.startMin - cursor,
      });
    }
    cursor = Math.max(cursor, block.endMin);
  }
  if (windowEnd - cursor >= minSlotMinutes) {
    free.push({
      start: formatMinutesToTime(cursor),
      end: formatMinutesToTime(windowEnd),
      durationMinutes: windowEnd - cursor,
    });
  }
  return free;
}

/**
 * Recommends untimed tasks that fit cleanly inside a free gap between time-bound blocks.
 * Prioritizes pinned Must-Dos, higher priority (P1->P4), and tighter duration fits.
 */
export function recommendTasksForGap<
  T extends { estimatedMinutes: number; priority: number; isTopThree?: boolean },
>(untimedTasks: T[], gapMinutes: number, maxSuggestions: number = 3): T[] {
  if (gapMinutes < 15 || untimedTasks.length === 0) {
    return [];
  }
  return untimedTasks
    .filter((t) => (t.estimatedMinutes > 0 ? t.estimatedMinutes : 15) <= gapMinutes)
    .sort((a, b) => {
      const topDiff = Number(Boolean(b.isTopThree)) - Number(Boolean(a.isTopThree));
      if (topDiff !== 0) return topDiff;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return b.estimatedMinutes - a.estimatedMinutes;
    })
    .slice(0, maxSuggestions);
}

/**
 * Generates an inclusive array of YYYY-MM-DD dates capped at maxDays.
 */
export function enumerateDateRange(
  startDate: string,
  endDate: string,
  maxDays: number = 14,
): string[] {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [];
  }
  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && dates.length < maxDays) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}
