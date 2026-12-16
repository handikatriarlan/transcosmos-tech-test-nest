import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthenticationContext, type AuthenticatedUser } from '@nestjs/authentication';
import { AuthorizationService } from '@nestjs/authorization';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types.js';
import { Comment } from '../database/entities/comment.entity.js';
import { Task } from '../database/entities/task.entity.js';
import { TaskPolicy } from './task.policy.js';
import type {
  CreateCommentInput,
  ListCommentsQuery,
} from './task.schemas.js';
import type { Paginated } from './tasks.service.js';

export interface CommentView {
  id: string;
  taskId: string;
  content: string;
  createdAt: Date;
  author: AuthUser;
}

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(Comment) private readonly comments: Repository<Comment>,
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    private readonly authz: AuthorizationService,
    private readonly authContext: AuthenticationContext,
  ) {}

  private async requireVisibleTask(taskId: string, user: AuthUser): Promise<void> {
    const task = await this.tasks.findOne({
      where: { id: taskId },
      select: { id: true, creatorId: true, assigneeId: true },
    });
    if (!task) throw new NotFoundException('Task not found');
    await this.authz.authorize(TaskPolicy, 'view', user, task);
  }

  private toView(comment: Comment): CommentView {
    return {
      id: comment.id,
      taskId: comment.taskId,
      content: comment.content,
      createdAt: comment.createdAt,
      author: {
        id: comment.author.id,
        name: comment.author.name,
        email: comment.author.email,
        role: comment.author.role,
      },
    };
  }

  async list(taskId: string, query: ListCommentsQuery): Promise<Paginated<CommentView>> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    await this.requireVisibleTask(taskId, user);

    const qb = this.comments
      .createQueryBuilder('comment')
      .leftJoin('comment.author', 'author')
      .addSelect(['author.id', 'author.name', 'author.email', 'author.role'])
      .where('comment.taskId = :taskId', { taskId });

    if (query.search) {
      const escaped = query.search.replace(/[\\%_]/g, '\\$&');
      qb.andWhere(`comment.content ILIKE :search ESCAPE '\\'`, {
        search: `%${escaped}%`,
      });
    }

    const direction = query.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const [rows, total] = await qb
      .orderBy('comment.createdAt', direction)
      .addOrderBy('comment.id', direction)
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();

    return {
      data: rows.map((comment) => this.toView(comment)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async create(taskId: string, input: CreateCommentInput): Promise<CommentView> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    await this.requireVisibleTask(taskId, user);

    const comment = this.comments.create({
      taskId,
      authorId: user.id,
      content: input.content,
    });
    const saved = await this.comments.save(comment);
    const created = await this.comments
      .createQueryBuilder('comment')
      .leftJoin('comment.author', 'author')
      .addSelect(['author.id', 'author.name', 'author.email', 'author.role'])
      .where('comment.id = :id', { id: saved.id })
      .getOneOrFail();
    return this.toView(created);
  }
}
