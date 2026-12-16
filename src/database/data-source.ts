import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { Comment } from './entities/comment.entity.js';
import { SessionEntity } from './entities/session.entity.js';
import { Task } from './entities/task.entity.js';
import { User } from './entities/user.entity.js';
import { InitSchema1765843200000 } from './migrations/1765843200000-InitSchema.js';

export const entities = [User, SessionEntity, Task, Comment];
export const migrations = [InitSchema1765843200000];

export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities,
    migrations,
    synchronize: false,
    logging: false,
  };
}

export function createDataSource(url: string): DataSource {
  return new DataSource(buildDataSourceOptions(url));
}
