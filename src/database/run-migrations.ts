import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { envSchema } from '../config/env.js';
import { createDataSource } from './data-source.js';

const envPath = join(import.meta.dirname, '../../.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const env = envSchema.parse(process.env);
const dataSource = createDataSource(env.DATABASE_URL);
const command = process.argv[2] ?? 'migrate';

await dataSource.initialize();
try {
  if (command === 'revert') {
    await dataSource.undoLastMigration();
    console.log('Reverted last migration');
  } else {
    const ran = await dataSource.runMigrations();
    console.log(
      ran.length > 0
        ? `Applied migrations: ${ran.map((migration) => migration.name).join(', ')}`
        : 'No pending migrations',
    );
  }
} finally {
  await dataSource.destroy();
}
