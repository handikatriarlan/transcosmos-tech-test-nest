import { Policy } from '@nestjs/authorization';
import type { AuthUser } from '../auth/auth.types.js';
import { UserRole } from '../common/enums.js';

export interface TaskOwnership {
  creatorId: string;
  assigneeId: string | null;
}

@Policy()
export class TaskPolicy {
  before(user: AuthUser | null): boolean | undefined {
    return user?.role === UserRole.ADMIN ? true : undefined;
  }

  create(user: AuthUser | null): boolean {
    return user !== null;
  }

  view(user: AuthUser, task: TaskOwnership): boolean {
    if (user.role === UserRole.ADMIN) return true;
    return task.creatorId === user.id || task.assigneeId === user.id;
  }

  edit(user: AuthUser, task: TaskOwnership): boolean {
    if (user.role === UserRole.ADMIN) return true;
    return task.creatorId === user.id;
  }

  changeStatus(user: AuthUser, task: TaskOwnership): boolean {
    if (user.role === UserRole.ADMIN) return true;
    return task.creatorId === user.id || task.assigneeId === user.id;
  }

  delete(user: AuthUser, task: TaskOwnership): boolean {
    if (user.role === UserRole.ADMIN) return true;
    return task.creatorId === user.id;
  }
}
