import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TaskPolicy } from './task.policy.js';
import {
  createTaskSchema,
  listTasksQuerySchema,
  updateTaskSchema,
  uuidSchema,
  type CreateTaskInput,
  type ListTasksQuery,
  type UpdateTaskInput,
} from './task.schemas.js';
import { TasksService, type Paginated, type TaskView } from './tasks.service.js';

@ApiTags('tasks')
@ApiCookieAuth('sid')
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @Can.Anyone()
  @ApiOkResponse({ description: 'Paginated tasks visible to the current user' })
  list(@Query({ schema: listTasksQuerySchema }) query: ListTasksQuery): Promise<Paginated<TaskView>> {
    return this.tasks.list(query);
  }

  @Get(':id')
  @Can.Anyone()
  @ApiOkResponse({ description: 'Task detail' })
  getById(@Param('id', { schema: uuidSchema }) id: string): Promise<TaskView> {
    return this.tasks.getById(id);
  }

  @Post()
  @Can(TaskPolicy, 'create')
  @ApiCreatedResponse({ description: 'Task created' })
  create(@Body({ schema: createTaskSchema }) body: CreateTaskInput): Promise<TaskView> {
    return this.tasks.create(body);
  }

  @Patch(':id')
  @Can.Anyone()
  @ApiOkResponse({ description: 'Task updated' })
  update(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateTaskSchema }) body: UpdateTaskInput,
  ): Promise<TaskView> {
    return this.tasks.update(id, body);
  }

  @Delete(':id')
  @Can.Anyone()
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Task deleted' })
  async remove(@Param('id', { schema: uuidSchema }) id: string): Promise<void> {
    await this.tasks.remove(id);
  }
}
