export enum UserRole {
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
}

export enum TaskStatus {
  TODO = 'TODO',
  IN_PROGRESS = 'IN_PROGRESS',
  DONE = 'DONE',
}

export enum TaskPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

export const EVENT_NAMES = [
  'user_registered',
  'user_logged_in',
  'user_logged_out',
  'page_view',
  'task_search',
  'task_created',
  'task_updated',
  'task_status_changed',
  'task_deleted',
  'comment_created',
  'test_event',
] as const;

export type EventName = (typeof EVENT_NAMES)[number];
