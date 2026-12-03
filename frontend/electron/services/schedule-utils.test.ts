import { describe, expect, it } from 'vitest';
import {
  computeFreeSlots,
  computeScheduledEnd,
  enumerateDateRange,
  findScheduleConflicts,
  ScheduleEventLike,
  ScheduleTaskLike,
} from './schedule-utils';

describe('schedule-utils', () => {
  const sampleTasks: ScheduleTaskLike[] = [
    {
      id: 't1',
      title: 'Session - Docker',
      status: 'pending',
      estimatedMinutes: 50,
      scheduledStart: '09:10',
      scheduledEnd: '10:00',
    },
    {
      id: 't2',
      title: 'Completed Task',
      status: 'completed',
      estimatedMinutes: 60,
      scheduledStart: '11:00',
      scheduledEnd: '12:00',
    },
    {
      id: 't3',
      title: 'No Explicit End Task',
      status: 'pending',
      estimatedMinutes: 45,
      scheduledStart: '14:00',
      scheduledEnd: null,
    },
  ];

  const sampleEvents: ScheduleEventLike[] = [
    {
      title: 'Office',
      startIso: '2026-11-30T00:00:00',
      endIso: '2026-11-30T23:59:59',
      allDay: true,
    },
    {
      title: 'GreytHR Signin',
      startIso: '2026-11-30T08:30:00+05:30',
      endIso: '2026-11-30T08:30:00+05:30',
      allDay: false,
    },
    {
      title: 'Daily Standup',
      startIso: '2026-11-30T09:00:00+05:30',
      endIso: '2026-11-30T09:15:00+05:30',
      allDay: false,
    },
    {
      title: 'Team Sync',
      startIso: '2026-11-30T13:00:00+05:30',
      endIso: '2026-11-30T13:50:00+05:30',
      allDay: false,
    },
  ];

  it('computes scheduledEnd automatically when explicitEnd is omitted', () => {
    expect(computeScheduledEnd('10:00', 50)).toBe('10:50');
    expect(computeScheduledEnd('15:45', 45)).toBe('16:30');
    expect(computeScheduledEnd('10:00', 30, '11:15')).toBe('11:15');
    expect(computeScheduledEnd('10:00', 30, '09:30')).toBe('10:30');
    expect(computeScheduledEnd(null, 30)).toBeNull();
  });

  it('detects conflicts across both tasks and calendar events', () => {
    const conflicts = findScheduleConflicts('09:05', '09:45', sampleTasks, sampleEvents);
    expect(conflicts.map((c) => c.title)).toEqual(['Daily Standup', 'Session - Docker']);

    const implicitEndConflict = findScheduleConflicts('14:30', '15:00', sampleTasks, sampleEvents);
    expect(implicitEndConflict).toHaveLength(1);
    expect(implicitEndConflict[0].title).toBe('No Explicit End Task');
    expect(implicitEndConflict[0].end).toBe('14:45');
  });

  it('ignores completed tasks, all-day events, zero-minute reminders, and touching edges', () => {
    expect(findScheduleConflicts('11:00', '12:00', sampleTasks, sampleEvents)).toEqual([]);
    expect(findScheduleConflicts('10:00', '11:00', sampleTasks, sampleEvents)).toEqual([]);
    expect(findScheduleConflicts('08:20', '08:50', sampleTasks, sampleEvents)).toEqual([]);
    expect(findScheduleConflicts('09:10', '10:00', sampleTasks, [], 't1')).toEqual([]);
  });

  it('computes merged free slots within a workday', () => {
    const free = computeFreeSlots(sampleTasks, sampleEvents, '09:00', '18:00', 15);
    expect(free).toEqual([
      { start: '10:00', end: '13:00', durationMinutes: 180 },
      { start: '14:45', end: '18:00', durationMinutes: 195 },
    ]);
  });

  it('enumerates multi-day date ranges up to the max cap', () => {
    expect(enumerateDateRange('2026-11-30', '2026-12-04')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
    expect(enumerateDateRange('2026-12-05', '2026-12-01')).toEqual([]);
    expect(enumerateDateRange('2026-11-01', '2026-11-30', 14)).toHaveLength(14);
  });

  it('treats in_progress tasks as active blockers and ignores sidelined/cancelled tasks', () => {
    const statusTasks: ScheduleTaskLike[] = [
      {
        id: 'ip',
        title: 'Active Work',
        status: 'in_progress',
        estimatedMinutes: 60,
        scheduledStart: '10:00',
        scheduledEnd: '11:00',
      },
      {
        id: 'sl',
        title: 'Sidelined Work',
        status: 'sidelined',
        estimatedMinutes: 60,
        scheduledStart: '11:00',
        scheduledEnd: '12:00',
      },
      {
        id: 'cn',
        title: 'Cancelled Work',
        status: 'cancelled',
        estimatedMinutes: 60,
        scheduledStart: '12:00',
        scheduledEnd: '13:00',
      },
    ];

    expect(findScheduleConflicts('10:15', '10:45', statusTasks, [])).toHaveLength(1);
    expect(findScheduleConflicts('11:15', '11:45', statusTasks, [])).toEqual([]);
    expect(findScheduleConflicts('12:15', '12:45', statusTasks, [])).toEqual([]);
  });
});
