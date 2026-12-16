import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticationContext, type AuthenticatedUser } from '@nestjs/authentication';
import { AuthorizationService } from '@nestjs/authorization';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import type { AuthUser } from '../auth/auth.types.js';
import { TaskPriority, TaskStatus, UserRole } from '../common/enums.js';
import { Comment } from '../database/entities/comment.entity.js';
import { Task } from '../database/entities/task.entity.js';
import { User } from '../database/entities/user.entity.js';
import { UsersRepository } from '../users/users.repository.js';
import { TaskPolicy } from './task.policy.js';
import type {
  CreateTaskInput,
  ListTasksQuery,
  UpdateTaskInput,
} from './task.schemas.js';

export interface TaskView {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
  creatorId: string;
  assigneeId: string | null;
  createdAt: Date;
  updatedAt: Date;
  creator: AuthUser;
  assignee: AuthUser | null;
  commentCount: number;
}

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function toPublicUser(user: Pick<User, 'id' | 'name' | 'email' | 'role'>): AuthUser {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

function toTaskView(task: Task, commentCount: number): TaskView {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    creatorId: task.creatorId,
    assigneeId: task.assigneeId,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    creator: toPublicUser(task.creator),
    assignee: task.assignee ? toPublicUser(task.assignee) : null,
    commentCount,
  };
}

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    private readonly users: UsersRepository,
    private readonly authz: AuthorizationService,
    private readonly authContext: AuthenticationContext,
  ) {}

  private baseQuery(): SelectQueryBuilder<Task> {
    return this.tasks
      .createQueryBuilder('task')
      .leftJoin('task.creator', 'creator')
      .addSelect(['creator.id', 'creator.name', 'creator.email', 'creator.role'])
      .leftJoin('task.assignee', 'assignee')
      .addSelect(['assignee.id', 'assignee.name', 'assignee.email', 'assignee.role']);
  }

  private async toViews(tasks: Task[]): Promise<TaskView[]> {
    if (tasks.length === 0) return [];
    const ids = tasks.map((task) => task.id);
    const rows = await this.tasks.manager
      .getRepository(Comment)
      .createQueryBuilder('comment')
      .select('comment.taskId', 'taskId')
      .addSelect('COUNT(*)::int', 'count')
      .where('comment.taskId IN (:...ids)', { ids })
      .groupBy('comment.taskId')
      .getRawMany<{ taskId: string; count: number }>();
    const counts = new Map(rows.map((row) => [row.taskId, Number(row.count)]));
    return tasks.map((task) => toTaskView(task, counts.get(task.id) ?? 0));
  }

  async findTaskEntity(id: string): Promise<Task | null> {
    return this.baseQuery().where('task.id = :id', { id }).getOne();
  }

  async list(query: ListTasksQuery): Promise<Paginated<TaskView>> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    const qb = this.baseQuery();

    if (user.role !== UserRole.ADMIN) {
      qb.andWhere('(task.creatorId = :userId OR task.assigneeId = :userId)', {
        userId: user.id,
      });
    }
    if (query.status) qb.andWhere('task.status = :status', { status: query.status });
    if (query.priority) qb.andWhere('task.priority = :priority', { priority: query.priority });
    if (query.assigneeId) qb.andWhere('task.assigneeId = :assigneeId', { assigneeId: query.assigneeId });
    if (query.search) {
      qb.andWhere(
        `(task.title ILIKE :search ESCAPE '\\' OR task.description ILIKE :search ESCAPE '\\')`,
        { search: `%${escapeLike(query.search)}%` },
      );
    }

    const direction = query.sortOrder === 'asc' ? 'ASC' : 'DESC';
    switch (query.sortBy) {
      case 'title':
        qb.addSelect('LOWER(task.title)', 'task_title_sort').orderBy('task_title_sort', direction);
        break;
      case 'priority':
        qb.addSelect(
          `CASE task.priority WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 ELSE 1 END`,
          'task_priority_sort',
        ).orderBy('task_priority_sort', direction);
        break;
      case 'dueDate':
        qb.orderBy('task.dueDate', direction, 'NULLS LAST');
        break;
      case 'createdAt':
        qb.orderBy('task.createdAt', direction);
        break;
      default:
        qb.orderBy('task.updatedAt', direction);
    }
    qb.addOrderBy('task.id', direction);

    const [rows, total] = await qb
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();

    return {
      data: await this.toViews(rows),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getById(id: string): Promise<TaskView> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    const task = await this.findTaskEntity(id);
    if (!task) throw new NotFoundException('Task not found');
    await this.authz.authorize(TaskPolicy, 'view', user, task);
    const [view] = await this.toViews([task]);
    return view;
  }

  private async assertAssigneeExists(assigneeId: string): Promise<void> {
    const assignee = await this.users.findById(assigneeId);
    if (!assignee) throw new BadRequestException('Assignee not found');
  }

  async create(input: CreateTaskInput): Promise<TaskView> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    if (input.assigneeId) await this.assertAssigneeExists(input.assigneeId);

    const task = this.tasks.create({
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      creatorId: user.id,
      assigneeId: input.assigneeId ?? null,
    });
    const saved = await this.tasks.save(task);
    const created = await this.findTaskEntity(saved.id);
    if (!created) throw new NotFoundException('Task not found');
    return (await this.toViews([created]))[0];
  }

  async update(id: string, input: UpdateTaskInput): Promise<TaskView> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    const task = await this.findTaskEntity(id);
    if (!task) throw new NotFoundException('Task not found');

    const keys = Object.keys(input);
    const onlyStatus = keys.length === 1 && keys[0] === 'status';
    if (onlyStatus) {
      await this.authz.authorize(TaskPolicy, 'changeStatus', user, task);
    } else {
      await this.authz.authorize(TaskPolicy, 'edit', user, task);
    }

    if (input.assigneeId !== undefined && input.assigneeId !== null) {
      await this.assertAssigneeExists(input.assigneeId);
    }

    const patch: Partial<Task> = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.description !== undefined) patch.description = input.description;
    if (input.status !== undefined) patch.status = input.status;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.dueDate !== undefined) {
      patch.dueDate = input.dueDate === null ? null : new Date(input.dueDate);
    }
    if (input.assigneeId !== undefined) patch.assigneeId = input.assigneeId;

    await this.tasks.update({ id }, patch);
    const updated = await this.findTaskEntity(id);
    if (!updated) throw new NotFoundException('Task not found');
    return (await this.toViews([updated]))[0];
  }

  async remove(id: string): Promise<void> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    const task = await this.findTaskEntity(id);
    if (!task) throw new NotFoundException('Task not found');
    await this.authz.authorize(TaskPolicy, 'delete', user, task);
    const result = await this.tasks.delete({ id });
    if ((result.affected ?? 0) === 0) throw new NotFoundException('Task not found');
  }
}
