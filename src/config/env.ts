import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().min(1).optional(),
  MONGODB_URI: z.string().min(1),
  TEST_MONGODB_URI: z.string().min(1).optional(),
  FRONTEND_ORIGIN: z.url().default('http://localhost:3001'),
  SESSION_ABSOLUTE_TTL: z.string().min(1).default('14d'),
  SESSION_IDLE_TTL: z.string().min(1).default('3d'),
  SESSION_COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  OBSERVE_APP_KEY: z.string().optional(),
  OBSERVE_APP_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  return envSchema.parse(config);
}
