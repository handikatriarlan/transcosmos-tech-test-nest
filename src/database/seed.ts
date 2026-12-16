import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PasswordHasher } from '@nestjs/authentication';
import { TaskPriority, TaskStatus, UserRole } from '../common/enums.js';
import { envSchema } from '../config/env.js';
import { createDataSource } from './data-source.js';
import { Comment } from './entities/comment.entity.js';
import { Task } from './entities/task.entity.js';
import { User } from './entities/user.entity.js';

const envPath = join(import.meta.dirname, '../../.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const env = envSchema.parse(process.env);
const dataSource = createDataSource(env.DATABASE_URL);
const hasher = new PasswordHasher();

async function ensureUser(
  email: string,
  name: string,
  password: string,
  role: UserRole,
): Promise<User> {
  const repository = dataSource.getRepository(User);
  const existing = await repository.findOne({ where: { email } });
  if (existing) return existing;

  const user = repository.create({
    email,
    name,
    role,
    passwordHash: await hasher.hash(password),
  });
  return repository.save(user);
}

await dataSource.initialize();
try {
  const admin = await ensureUser(
    'admin@example.com',
    'Avery Admin',
    'Admin123!',
    UserRole.ADMIN,
  );
  const member = await ensureUser(
    'member@example.com',
    'Morgan Member',
    'Member123!',
    UserRole.MEMBER,
  );
  const secondMember = await ensureUser(
    'member2@example.com',
    'Riley Member',
    'Member123!',
    UserRole.MEMBER,
  );

  const taskRepository = dataSource.getRepository(Task);
  const existingTasks = await taskRepository.count();
  if (existingTasks === 0) {
    const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000);

    const tasks = await taskRepository.save([
      taskRepository.create({
        title: 'Finalize Q1 launch checklist',
        description:
          'Confirm owners, deadlines, and rollout notes for the Q1 workspace launch.',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        dueDate: daysFromNow(3),
        creatorId: admin.id,
        assigneeId: member.id,
      }),
      taskRepository.create({
        title: 'Review onboarding copy',
        description: 'Tighten the welcome email and first-run checklist language.',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueDate: daysFromNow(7),
        creatorId: member.id,
        assigneeId: member.id,
      }),
      taskRepository.create({
        title: 'Set up weekly metrics digest',
        description: 'Collect task completion and event tracking totals for Monday standup.',
        status: TaskStatus.DONE,
        priority: TaskPriority.LOW,
        dueDate: daysFromNow(-2),
        creatorId: admin.id,
        assigneeId: admin.id,
      }),
      taskRepository.create({
        title: 'Audit workspace permissions',
        description: 'Double-check member visibility and admin-only event tracking access.',
        status: TaskStatus.TODO,
        priority: TaskPriority.HIGH,
        dueDate: daysFromNow(1),
        creatorId: admin.id,
        assigneeId: secondMember.id,
      }),
    ]);

    const commentRepository = dataSource.getRepository(Comment);
    await commentRepository.save([
      commentRepository.create({
        taskId: tasks[0].id,
        authorId: member.id,
        content: 'Draft is ready — I am validating the final two items today.',
      }),
      commentRepository.create({
        taskId: tasks[0].id,
        authorId: admin.id,
        content: 'Great. Please flag anything that blocks the launch date.',
      }),
      commentRepository.create({
        taskId: tasks[1].id,
        authorId: member.id,
        content: 'Removed jargon from the first paragraph; needs a final read.',
      }),
    ]);
  }

  console.log('Seed complete: users, tasks, and comments are ready');
  console.log('Admin:  admin@example.com / Admin123!');
  console.log('Member: member@example.com / Member123!');
  console.log('Member: member2@example.com / Member123!');
} finally {
  await dataSource.destroy();
}
