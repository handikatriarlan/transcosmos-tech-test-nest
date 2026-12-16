import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createDataSource } from '../src/database/data-source.js';

export default async function setup(): Promise<void> {
  const envPath = join(import.meta.dirname, '..', '.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is required for e2e tests');
  }
  const dataSource = createDataSource(url);
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
    await dataSource.query(
      'TRUNCATE TABLE "comments", "tasks", "sessions", "users" RESTART IDENTITY CASCADE',
    );
  } finally {
    await dataSource.destroy();
  }
}
