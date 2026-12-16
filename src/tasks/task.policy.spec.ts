import type { AuthUser } from '../auth/auth.types.js';
import { UserRole } from '../common/enums.js';
import { TaskPolicy, type TaskOwnership } from './task.policy.js';

const admin: AuthUser = { id: 'admin', name: 'Admin', email: 'admin@example.com', role: UserRole.ADMIN };
const creator: AuthUser = { id: 'creator', name: 'Creator', email: 'creator@example.com', role: UserRole.MEMBER };
const assignee: AuthUser = { id: 'assignee', name: 'Assignee', email: 'assignee@example.com', role: UserRole.MEMBER };
const outsider: AuthUser = { id: 'outsider', name: 'Outsider', email: 'outsider@example.com', role: UserRole.MEMBER };

const task: TaskOwnership = { creatorId: creator.id, assigneeId: assignee.id };

describe('TaskPolicy', () => {
  const policy = new TaskPolicy();

  it('bypasses checks for admins and denies guests on create', () => {
    expect(policy.before(admin)).toBe(true);
    expect(policy.before(null)).toBeUndefined();
    expect(policy.before(creator)).toBeUndefined();
    expect(policy.create(creator)).toBe(true);
    expect(policy.create(null)).toBe(false);
  });

  it('allows viewing only for admins, creator, and assignee', () => {
    expect(policy.view(admin, task)).toBe(true);
    expect(policy.view(creator, task)).toBe(true);
    expect(policy.view(assignee, task)).toBe(true);
    expect(policy.view(outsider, task)).toBe(false);
  });

  it('allows editing and deleting only for admins and creator', () => {
    expect(policy.edit(admin, task)).toBe(true);
    expect(policy.edit(creator, task)).toBe(true);
    expect(policy.edit(assignee, task)).toBe(false);
    expect(policy.delete(admin, task)).toBe(true);
    expect(policy.delete(creator, task)).toBe(true);
    expect(policy.delete(assignee, task)).toBe(false);
  });

  it('allows status changes for admins, creator, and assignee', () => {
    expect(policy.changeStatus(admin, task)).toBe(true);
    expect(policy.changeStatus(creator, task)).toBe(true);
    expect(policy.changeStatus(assignee, task)).toBe(true);
    expect(policy.changeStatus(outsider, task)).toBe(false);
  });
});
