import { TaskStatus } from 'shared/types';

export interface TaskStatusOption {
  id: Exclude<TaskStatus, 'expired'>;
  label: string;
  shortLabel: string;
  hint: string;
}

export const SELECTABLE_TASK_STATUSES: readonly TaskStatusOption[] = [
  {
    id: 'pending',
    label: 'Pending',
    shortLabel: 'Pending',
    hint: 'Queued to start',
  },
  {
    id: 'in_progress',
    label: 'In Progress',
    shortLabel: 'In Progress',
    hint: 'Actively working',
  },
  {
    id: 'completed',
    label: 'Completed',
    shortLabel: 'Done',
    hint: 'Finished',
  },
  {
    id: 'sidelined',
    label: 'Sidelined',
    shortLabel: 'Sidelined',
    hint: 'Paused / on hold',
  },
  {
    id: 'cancelled',
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    hint: 'Dropped / won’t do',
  },
] as const;

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
  sidelined: 'Sidelined',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

/**
 * Returns true if the task is still actively open (pending or in progress).
 */
export function isActiveTaskStatus(status: TaskStatus): boolean {
  return status === 'pending' || status === 'in_progress';
}

/**
 * Returns true if the task is closed/inactive and belongs in archive/history.
 */
export function isArchivedTaskStatus(status: TaskStatus): boolean {
  return (
    status === 'completed' ||
    status === 'expired' ||
    status === 'cancelled' ||
    status === 'sidelined'
  );
}
