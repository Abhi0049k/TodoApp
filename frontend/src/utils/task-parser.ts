import { CreateTaskInput, RecurrenceCadence, TaskLifecycle, TaskPriority } from 'shared/types';

/**
 * Generates a UUID v4 safely even in non-secure HTTP Android WebViews where crypto.randomUUID may be undefined.
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatReadableDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatMinutesShort(minutes: number): string {
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function formatIsoTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/**
 * Parses quick-capture natural shorthand:
 * - #tag -> adds tag
 * - !p1 .. !p4 or !urgent !high !low -> sets priority
 * - 30m / 1h / 90m -> sets estimatedMinutes
 * - @today / @day-bound -> day_bound
 * - @carry / @carry-over -> carry_over
 * - @daily / @weekdays / @weekly -> recurring
 * - 14:00 -> sets scheduledStart
 */
export function parseQuickTaskInput(
  raw: string,
  defaultLifecycle: TaskLifecycle,
  scheduledDate: string,
): CreateTaskInput {
  let text = raw.trim();
  const tags: string[] = [];
  let priority: TaskPriority = 2;
  let estimatedMinutes = 30;
  let lifecycle: TaskLifecycle = defaultLifecycle;
  let recurrenceRule: RecurrenceCadence | null =
    defaultLifecycle === 'recurring' ? 'daily' : null;
  let scheduledStart: string | null = null;

  // Tags: #work
  text = text.replace(/#([a-zA-Z0-9_-]+)/g, (_match, tag: string) => {
    tags.push(tag.toLowerCase());
    return '';
  });

  // Priority: !p1..!p4 or !urgent/!high/!med/!low
  text = text.replace(/!(p[1-4]|urgent|high|medium|med|low)\b/gi, (_match, p: string) => {
    const lower = p.toLowerCase();
    if (lower === 'p1' || lower === 'urgent') priority = 1;
    else if (lower === 'p2' || lower === 'high') priority = 2;
    else if (lower === 'p3' || lower === 'medium' || lower === 'med') priority = 3;
    else priority = 4;
    return '';
  });

  // Lifecycle tokens
  text = text.replace(
    /@(today-only|today|day-bound|carry-over|carry|daily|weekdays|weekly)\b/gi,
    (_match, token: string) => {
      const lower = token.toLowerCase();
      if (lower === 'today-only' || lower === 'today' || lower === 'day-bound') {
        lifecycle = 'day_bound';
        recurrenceRule = null;
      } else if (lower === 'carry-over' || lower === 'carry') {
        lifecycle = 'carry_over';
        recurrenceRule = null;
      } else {
        lifecycle = 'recurring';
        recurrenceRule = lower as RecurrenceCadence;
      }
      return '';
    },
  );

  // Duration: 45m, 1h, 2h
  text = text.replace(/\b(\d{1,3})(m|min|h|hr)\b/gi, (_match, num: string, unit: string) => {
    const val = Number(num);
    estimatedMinutes = unit.toLowerCase().startsWith('h') ? val * 60 : val;
    return '';
  });

  // Start time: 09:30 or 14:00
  text = text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/, (_match, h: string, m: string) => {
    scheduledStart = `${h.padStart(2, '0')}:${m}`;
    return '';
  });

  const cleanTitle = text.replace(/\s+/g, ' ').trim();
  return {
    title: cleanTitle || raw.trim(),
    lifecycle,
    priority,
    tags,
    estimatedMinutes,
    scheduledDate,
    scheduledStart,
    recurrenceRule,
  };
}
