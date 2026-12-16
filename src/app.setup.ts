import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import helmet from 'helmet';

export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);
  const frontendOrigin = config.get<string>('FRONTEND_ORIGIN', 'http://localhost:3001');

  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'validator.swagger.io'],
        },
      },
    }),
  );
  app.enableCors({ origin: frontendOrigin, credentials: true });
  app.enableCsrfProtection({ trustedOrigins: [frontendOrigin] });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Task Management Platform API')
    .setDescription('REST API for authentication, tasks, comments, and event tracking.')
    .setVersion('1.0')
    .addCookieAuth(
      'sid',
      {
        type: 'apiKey',
        in: 'cookie',
        description: 'Session cookie (`__Host-sid` when `SESSION_COOKIE_SECURE=true`).',
      },
      'sid',
    )
    .addTag('auth')
    .addTag('users')
    .addTag('tasks')
    .addTag('events')
    .addTag('health')
    .build();
  const documentFactory = () => SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, documentFactory);
}
