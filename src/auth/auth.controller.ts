import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from './auth.types.js';
import { loginSchema, registerSchema, type LoginInput, type RegisterInput } from './auth.schemas.js';
import { AuthService } from './auth.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  @ApiCreatedResponse({ description: 'Account created and signed in' })
  register(@Body({ schema: registerSchema }) body: RegisterInput): Promise<AuthUser> {
    return this.auth.register(body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  @ApiOkResponse({ description: 'Signed in' })
  login(@Body({ schema: loginSchema }) body: LoginInput): Promise<AuthUser> {
    return this.auth.login(body);
  }

  @Can.Anyone()
  @HttpCode(204)
  @Post('logout')
  @ApiCookieAuth('sid')
  @ApiNoContentResponse({ description: 'Session ended' })
  async logout(): Promise<void> {
    await this.auth.logout();
  }

  @Can.Anyone()
  @Get('me')
  @ApiCookieAuth('sid')
  @ApiOkResponse({ description: 'Current authenticated user' })
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}
