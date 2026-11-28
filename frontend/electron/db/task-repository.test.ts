import { describe, it, expect, beforeEach } from 'vitest';
import { LocalDatabase } from './database';
import { TaskRepository } from './task-repository';
import { shouldAutoImportCalendarEvent } from '../services/google-calendar';

describe('TaskRepository lifecycle and rollover engine', () => {
  let db: LocalDatabase;
  let repo: TaskRepository;

  beforeEach(async () => {
    db = await LocalDatabase.open(null);
    repo = new TaskRepository(db);
  });

  it('expires unfinished day-bound tasks on rollover and leaves tomorrow clean', () => {
    const yesterday = '2026-11-27';
    const today = '2026-11-28';

    const dayTask = repo.createTask({
      title: 'Send Friday status update',
      lifecycle: 'day_bound',
      scheduledDate: yesterday,
    });

    const summary = repo.runDailyRollover(today);
    expect(summary.expiredCount).toBe(1);
    expect(summary.carriedOverCount).toBe(0);

    const updated = repo.getTaskById(dayTask.id);
    expect(updated?.status).toBe('expired');
    expect(repo.getTasksForDate(today)).toHaveLength(0);
    expect(repo.getArchiveTasks().some((t) => t.id === dayTask.id)).toBe(true);
  });

  it('carries over unfinished carry-over tasks and tracks carry-over age', () => {
    const twoDaysAgo = '2026-11-26';
    const today = '2026-11-28';

    const carryTask = repo.createTask({
      title: 'Write architecture RFC',
      lifecycle: 'carry_over',
      scheduledDate: twoDaysAgo,
      priority: 1,
    });

    const summary = repo.runDailyRollover(today);
    expect(summary.carriedOverCount).toBe(1);

    const todayTasks = repo.getTasksForDate(today);
    expect(todayTasks).toHaveLength(1);
    expect(todayTasks[0].id).toBe(carryTask.id);
    expect(todayTasks[0].scheduledDate).toBe(today);
    expect(todayTasks[0].carryOverDays).toBe(2);
  });

  it('spawns fresh recurring instances daily without duplicating', () => {
    const template = repo.createRecurringTemplate({
      title: 'Inbox zero triage',
      cadence: 'daily',
      estimatedMinutes: 15,
    });

    const firstRun = repo.runDailyRollover('2026-11-28');
    expect(firstRun.spawnedRecurringCount).toBe(1);

    // Running again on the same day should be idempotent
    const secondRun = repo.runDailyRollover('2026-11-28');
    expect(secondRun.spawnedRecurringCount).toBe(0);

    const tasks = repo.getTasksForDate('2026-11-28');
    expect(tasks).toHaveLength(1);
    expect(tasks[0].recurrenceTemplateId).toBe(template.id);

    // Completing increments streak
    repo.toggleTaskStatus(tasks[0].id);
    const updatedTemplates = repo.getRecurringTemplates();
    expect(updatedTemplates[0].streak).toBe(1);
  });

  it('logs focus sessions and accumulates actualSeconds on the task', () => {
    const task = repo.createTask({
      title: 'Deep work coding',
      lifecycle: 'day_bound',
      scheduledDate: '2026-11-28',
      estimatedMinutes: 30,
    });

    repo.logFocusSession({
      taskId: task.id,
      taskTitle: task.title,
      mode: 'pomodoro',
      durationSeconds: 1500,
      startedAt: '2026-11-28T09:00:00.000Z',
      endedAt: '2026-11-28T09:25:00.000Z',
    });

    const updated = repo.getTaskById(task.id);
    expect(updated?.actualSeconds).toBe(1500);

    const analytics = repo.getAnalytics('2026-11-28');
    expect(analytics.totalFocusMinutesThisWeek).toBe(25);
  });

  it('schedules tasks created from future calendar events on the event date, not today', () => {
    const today = '2026-11-28';
    const decFifth = '2026-12-05';

    repo.upsertCalendarEventsInRange(today, '2026-12-28', [
      {
        id: 'gcal-dec5-demo',
        title: 'Product Launch Review',
        description: 'Review launch checklist',
        startIso: '2026-12-05T14:00:00',
        endIso: '2026-12-05T15:00:00',
        date: decFifth,
        allDay: false,
        htmlLink: '',
        linkedTaskId: null,
        updatedAt: '2026-11-28T10:00:00.000Z',
      },
    ]);

    const task = repo.createTaskFromCalendarEvent('gcal-dec5-demo', 'day_bound');

    expect(task.scheduledDate).toBe(decFifth);
    expect(task.originalDate).toBe(decFifth);
    expect(task.scheduledStart).toBe('14:00');
    expect(task.scheduledEnd).toBe('15:00');
    expect(repo.getTasksForDate(today)).toHaveLength(0);
    expect(repo.getTasksForDate(decFifth)).toHaveLength(1);
    expect(repo.getUpcomingCalendarEvents(today)).toHaveLength(1);
  });

  it('auto-imports only created or accepted calendar events (skips declined/unresponded)', () => {
    expect(
      shouldAutoImportCalendarEvent({
        id: '1',
        creator: { self: true },
        attendees: [{ self: true, responseStatus: 'accepted' }],
      }),
    ).toBe(true);

    expect(
      shouldAutoImportCalendarEvent({
        id: '2',
        creator: { self: false },
        attendees: [{ self: true, responseStatus: 'accepted' }],
      }),
    ).toBe(true);

    expect(
      shouldAutoImportCalendarEvent({
        id: '3',
        creator: { self: false },
        attendees: [{ self: true, responseStatus: 'declined' }],
      }),
    ).toBe(false);

    expect(
      shouldAutoImportCalendarEvent({
        id: '4',
        creator: { self: false },
        attendees: [{ self: true, responseStatus: 'needsAction' }],
      }),
    ).toBe(false);

    expect(
      shouldAutoImportCalendarEvent({
        id: '5',
        status: 'cancelled',
        creator: { self: true },
      }),
    ).toBe(false);
  });
});
