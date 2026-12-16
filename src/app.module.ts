import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createObserveModule } from '@nestjs/observe';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv, type Env } from './config/env.js';
import { buildDataSourceOptions } from './database/data-source.js';
import { EventsModule } from './events/events.module.js';
import { HealthModule } from './health/health.module.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        ...buildDataSourceOptions(config.get('DATABASE_URL', { infer: true })),
      }),
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        uri: config.get('MONGODB_URI', { infer: true }),
      }),
    }),
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'transcosmos-tech-test-nest',
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const frontendOrigin = config.get('FRONTEND_ORIGIN', { infer: true });
        const nodeEnv = config.get('NODE_ENV', { infer: true });
        return {
          password: nodeEnv === 'test' ? { logN: 10 } : undefined,
          session: {
            absoluteTtl: config.get('SESSION_ABSOLUTE_TTL', { infer: true }) as Duration,
            idleTtl: config.get('SESSION_IDLE_TTL', { infer: true }) as Duration,
            cookie: { secure: config.get('SESSION_COOKIE_SECURE', { infer: true }) },
            trustedOrigins: [frontendOrigin],
            metadata: (request) => ({
              userAgent: request.headers['user-agent'],
              ip: request.ip,
            }),
          },
        };
      },
    }),
    AuthorizationModule.forRoot(),
    RateLimitModule,
    HealthModule,
    UsersModule,
    AuthModule,
    TasksModule,
    EventsModule,
  ],
})
export class AppModule {}
