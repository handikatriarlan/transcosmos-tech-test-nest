import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CommentsService, type CommentView } from './comments.service.js';
import {
  createCommentSchema,
  listCommentsQuerySchema,
  uuidSchema,
  type CreateCommentInput,
  type ListCommentsQuery,
} from './task.schemas.js';
import type { Paginated } from './tasks.service.js';

@ApiTags('tasks')
@ApiCookieAuth('sid')
@Controller('tasks')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get(':id/comments')
  @Can.Anyone()
  @ApiOkResponse({ description: 'Paginated comments for a visible task' })
  list(
    @Param('id', { schema: uuidSchema }) id: string,
    @Query({ schema: listCommentsQuerySchema }) query: ListCommentsQuery,
  ): Promise<Paginated<CommentView>> {
    return this.comments.list(id, query);
  }

  @Post(':id/comments')
  @Can.Anyone()
  @ApiCreatedResponse({ description: 'Comment created' })
  create(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: createCommentSchema }) body: CreateCommentInput,
  ): Promise<CommentView> {
    return this.comments.create(id, body);
  }
}
