import { Controller, Get } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth.types.js';
import { UsersRepository } from './users.repository.js';

@ApiTags('users')
@ApiCookieAuth('sid')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersRepository) {}

  @Get()
  @Can.Anyone()
  @ApiOkResponse({ description: 'Public user directory for task assignment' })
  list(): Promise<AuthUser[]> {
    return this.users.listPublic();
  }
}
