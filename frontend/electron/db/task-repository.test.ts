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

  it('shows expired recurring/day-bound and carried-forward tasks when viewing a past date', () => {
    const pastDate = '2026-01-10';
    const nextDate = '2026-01-11';

    repo.createTask({
      title: 'Missed habit',
      lifecycle: 'recurring',
      scheduledDate: pastDate,
    });
    repo.createTask({
      title: 'Rolled carry-over',
      lifecycle: 'carry_over',
      scheduledDate: pastDate,
    });

    repo.runDailyRollover(nextDate);

    // Viewing pastDate still shows both the expired habit and the carried-forward task
    const pastView = repo.getTasksForDate(pastDate);
    expect(pastView.some((t) => t.title === 'Missed habit' && t.status === 'expired')).toBe(true);
    expect(
      pastView.some((t) => t.title === 'Rolled carry-over' && t.scheduledDate === nextDate),
    ).toBe(true);
  });

  it('revives and rolls forward an expired day-bound task when converted to carry_over', () => {
    const pastDate = '2026-01-10';
    const task = repo.createTask({
      title: 'Prep session',
      lifecycle: 'day_bound',
      scheduledDate: pastDate,
    });

    repo.runDailyRollover('2026-01-11');
    expect(repo.getTaskById(task.id)?.status).toBe('expired');

    // Simulate TaskDetailDrawer sending the unchanged past scheduledDate alongside lifecycle:'carry_over'
    const converted = repo.updateTask(task.id, {
      lifecycle: 'carry_over',
      scheduledDate: pastDate,
    });
    expect(converted.lifecycle).toBe('carry_over');
    expect(converted.status).toBe('pending');
    expect(converted.originalDate).toBe(pastDate);
    expect(converted.scheduledDate > pastDate).toBe(true);
  });

  it('merges cloud updates with +00:00 timestamps over older Z timestamps', () => {
    const task = repo.createTask({
      title: 'Sync test task',
      lifecycle: 'day_bound',
      scheduledDate: '2026-12-01',
    });
    const newerCloudIso = new Date(Date.now() + 5000).toISOString().replace('Z', '+00:00');
    repo.mergeCloudSnapshot({
      tasks: [{ ...task, status: 'completed', updatedAt: newerCloudIso }],
      recurringTemplates: [],
      focusSessions: [],
    });
    expect(repo.getTaskById(task.id)?.status).toBe('completed');
  });

  it('computes 7-day dailyCompletedCounts in analytics', () => {
    const day = '2026-11-30';
    const t = repo.createTask({
      title: 'Finish review',
      lifecycle: 'day_bound',
      scheduledDate: day,
    });
    repo.toggleTaskStatus(t.id);

    const analytics = repo.getAnalytics('2026-12-01');
    expect(analytics.dailyCompletedCounts).toHaveLength(7);
    const nov30 = analytics.dailyCompletedCounts?.find((d) => d.date === day);
    expect(nov30?.count).toBe(1);
    expect(analytics.totalCompletedThisWeek).toBe(1);
  });

  it('clears scheduledStart and scheduledEnd to untimed and reopens completed tasks', () => {
    const task = repo.createTask({
      title: 'Timed task',
      lifecycle: 'day_bound',
      scheduledDate: '2026-12-04',
      scheduledStart: '10:00',
      scheduledEnd: '10:50',
      estimatedMinutes: 50,
    });
    repo.updateTask(task.id, { status: 'completed' });
    expect(repo.getTaskById(task.id)?.status).toBe('completed');

    const updated = repo.updateTask(task.id, {
      status: 'pending',
      scheduledStart: null,
      scheduledEnd: null,
      notes: 'Moved to untimed',
    });
    expect(updated.status).toBe('pending');
    expect(updated.completedAt).toBeNull();
    expect(updated.scheduledStart).toBeNull();
    expect(updated.scheduledEnd).toBeNull();
    expect(updated.notes).toBe('Moved to untimed');
  });

  it('supports in_progress, sidelined, and cancelled statuses across updates, archive, and rollover', () => {
    const inProgCarry = repo.createTask({
      title: 'Carry-over in progress',
      lifecycle: 'carry_over',
      scheduledDate: '2026-12-01',
    });
    const inProgDayBound = repo.createTask({
      title: 'Day-bound in progress',
      lifecycle: 'day_bound',
      scheduledDate: '2026-12-01',
    });
    const sidelinedTask = repo.createTask({
      title: 'Sidelined idea',
      lifecycle: 'carry_over',
      scheduledDate: '2026-12-01',
    });
    const cancelledTask = repo.createTask({
      title: 'Cancelled task',
      lifecycle: 'day_bound',
      scheduledDate: '2026-12-01',
    });

    repo.updateTask(inProgCarry.id, { status: 'in_progress' });
    repo.updateTask(inProgDayBound.id, { status: 'in_progress' });
    repo.updateTask(sidelinedTask.id, { status: 'sidelined' });
    repo.updateTask(cancelledTask.id, { status: 'cancelled' });

    // Completing then cancelling clears completedAt
    repo.updateTask(cancelledTask.id, { status: 'completed' });
    expect(repo.getTaskById(cancelledTask.id)?.completedAt).not.toBeNull();
    const reCancelled = repo.updateTask(cancelledTask.id, { status: 'cancelled' });
    expect(reCancelled.status).toBe('cancelled');
    expect(reCancelled.completedAt).toBeNull();

    // Rollover to next day
    const summary = repo.runDailyRollover('2026-12-02');
    expect(summary.carriedOverCount).toBe(1);
    expect(summary.expiredCount).toBe(1);

    // Carry-over in_progress rolls forward keeping in_progress
    const rolled = repo.getTaskById(inProgCarry.id)!;
    expect(rolled.scheduledDate).toBe('2026-12-02');
    expect(rolled.status).toBe('in_progress');

    // Day-bound in_progress expires
    expect(repo.getTaskById(inProgDayBound.id)?.status).toBe('expired');

    // Sidelined and cancelled stay untouched on original date
    expect(repo.getTaskById(sidelinedTask.id)?.status).toBe('sidelined');
    expect(repo.getTaskById(sidelinedTask.id)?.scheduledDate).toBe('2026-12-01');
    expect(repo.getTaskById(cancelledTask.id)?.status).toBe('cancelled');
    expect(repo.getTaskById(cancelledTask.id)?.scheduledDate).toBe('2026-12-01');

    // Archive includes sidelined, cancelled, expired — excludes in_progress
    const archiveIds = repo.getArchiveTasks().map((t) => t.id);
    expect(archiveIds).toContain(sidelinedTask.id);
    expect(archiveIds).toContain(cancelledTask.id);
    expect(archiveIds).toContain(inProgDayBound.id);
    expect(archiveIds).not.toContain(inProgCarry.id);
  });
});
