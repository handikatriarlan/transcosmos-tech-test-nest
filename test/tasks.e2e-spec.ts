import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './helpers/test-app.js';

const ORIGIN = 'http://localhost:3001';

type Agent = ReturnType<typeof request.agent>;

async function registerAgent(
  app: INestApplication,
  name: string,
  email: string,
): Promise<{ agent: Agent; id: string }> {
  const agent = request.agent(app.getHttpServer());
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ name, email, password: 'password123' })
    .expect(201);
  return { agent, id: res.body.id as string };
}

describe('Tasks and comments (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let admin: Agent;
  let member: Agent;
  let assignee: Agent;
  let outsider: Agent;
  let memberId: string;
  let assigneeId: string;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    await dataSource.query(
      'TRUNCATE TABLE "comments", "tasks", "sessions", "users" RESTART IDENTITY CASCADE',
    );

    const adminFixture = await registerAgent(app, 'Avery Admin', 'admin@example.com');
    admin = adminFixture.agent;
    await dataSource.query(`UPDATE "users" SET role = 'ADMIN' WHERE id = $1`, [adminFixture.id]);

    const memberFixture = await registerAgent(app, 'Morgan Member', 'member@example.com');
    member = memberFixture.agent;
    memberId = memberFixture.id;

    const assigneeFixture = await registerAgent(app, 'Riley Assignee', 'assignee@example.com');
    assignee = assigneeFixture.agent;
    assigneeId = assigneeFixture.id;

    const outsiderFixture = await registerAgent(app, 'Casey Outsider', 'outsider@example.com');
    outsider = outsiderFixture.agent;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "comments", "tasks" RESTART IDENTITY CASCADE');
  });

  const createTask = async (
    agent: Agent,
    overrides: Record<string, unknown> = {},
  ): Promise<Record<string, any>> => {
    const res = await agent
      .post('/api/tasks')
      .set('Origin', ORIGIN)
      .send({ title: 'Default task', ...overrides })
      .expect(201);
    return res.body;
  };

  describe('task CRUD and validation', () => {
    it('creates a task with defaults and relations', async () => {
      const body = await createTask(member, {
        title: '  Ship release notes  ',
        description: 'Draft the announcement',
        priority: 'HIGH',
        dueDate: '2026-12-20T10:00:00.000Z',
        assigneeId,
      });
      expect(body).toMatchObject({
        title: 'Ship release notes',
        description: 'Draft the announcement',
        status: 'TODO',
        priority: 'HIGH',
        dueDate: '2026-12-20T10:00:00.000Z',
        creatorId: memberId,
        assigneeId,
        commentCount: 0,
      });
      expect(body.creator).toMatchObject({ id: memberId, name: 'Morgan Member', role: 'MEMBER' });
      expect(body.assignee).toMatchObject({ id: assigneeId, name: 'Riley Assignee' });
      expect(body.creator).not.toHaveProperty('passwordHash');
      expect(body.assignee).not.toHaveProperty('passwordHash');
    });

    it('validates task input and unknown assignees', async () => {
      await member.post('/api/tasks').send({ title: '   ' }).expect(400);
      await member.post('/api/tasks').send({ title: 'Valid', status: 'BLOCKED' }).expect(400);
      await member.post('/api/tasks').send({ title: 'Valid', dueDate: 'tomorrow' }).expect(400);
      await member.post('/api/tasks').send({ title: 'Valid', assigneeId: 'not-a-uuid' }).expect(400);
      await member
        .post('/api/tasks')
        .send({ title: 'Valid', assigneeId: '11111111-1111-4111-8111-111111111111' })
        .expect(400);
      await member.post('/api/tasks').send({ title: 'Valid', extra: true }).expect(201);
    });

    it('shows task detail with comment count and access checks', async () => {
      const task = await createTask(member, { assigneeId });
      await member
        .post(`/api/tasks/${task.id}/comments`)
        .set('Origin', ORIGIN)
        .send({ content: 'First comment' })
        .expect(201);

      const asCreator = await member.get(`/api/tasks/${task.id}`).expect(200);
      expect(asCreator.body.commentCount).toBe(1);
      await assignee.get(`/api/tasks/${task.id}`).expect(200);
      await admin.get(`/api/tasks/${task.id}`).expect(200);
      await outsider.get(`/api/tasks/${task.id}`).expect(403);
      await request(app.getHttpServer()).post('/api/tasks').send({ title: 'x' }).expect(401);
      await request(app.getHttpServer()).get(`/api/tasks/${task.id}`).expect(401);
      await member.get('/api/tasks/not-a-uuid').expect(400);
      await member.get('/api/tasks/11111111-1111-4111-8111-111111111111').expect(404);
    });

    it('applies update permissions for creator, assignee, admin, and outsider', async () => {
      const task = await createTask(member, { assigneeId });

      const updated = await member
        .patch(`/api/tasks/${task.id}`)
        .set('Origin', ORIGIN)
        .send({
          title: 'Updated title',
          description: null,
          priority: 'LOW',
          dueDate: null,
          assigneeId: null,
          status: 'IN_PROGRESS',
        })
        .expect(200);
      expect(updated.body).toMatchObject({
        title: 'Updated title',
        description: null,
        priority: 'LOW',
        dueDate: null,
        assigneeId: null,
        status: 'IN_PROGRESS',
      });

      await member
        .patch(`/api/tasks/${task.id}`)
        .send({ assigneeId })
        .expect(200);

      const assigneeStatus = await assignee
        .patch(`/api/tasks/${task.id}`)
        .set('Origin', ORIGIN)
        .send({ status: 'DONE' })
        .expect(200);
      expect(assigneeStatus.body.status).toBe('DONE');

      await assignee.patch(`/api/tasks/${task.id}`).send({ title: 'Nope' }).expect(403);
      await assignee
        .patch(`/api/tasks/${task.id}`)
        .send({ status: 'TODO', title: 'Nope' })
        .expect(403);
      await outsider.patch(`/api/tasks/${task.id}`).send({ status: 'TODO' }).expect(403);

      const adminUpdate = await admin
        .patch(`/api/tasks/${task.id}`)
        .send({ title: 'Admin rename', priority: 'HIGH' })
        .expect(200);
      expect(adminUpdate.body).toMatchObject({ title: 'Admin rename', priority: 'HIGH' });

      await member.patch(`/api/tasks/${task.id}`).send({}).expect(400);
      await member.patch(`/api/tasks/${task.id}`).send({ status: 'NOPE' }).expect(400);
      await member
        .patch(`/api/tasks/${task.id}`)
        .send({ assigneeId: '11111111-1111-4111-8111-111111111111' })
        .expect(400);
      await member.patch('/api/tasks/not-a-uuid').send({ title: 'x' }).expect(400);
      await member
        .patch('/api/tasks/11111111-1111-4111-8111-111111111111')
        .send({ title: 'x' })
        .expect(404);
    });

    it('deletes tasks only for creator or admin and cascades comments', async () => {
      const memberTask = await createTask(member, { assigneeId });
      await member
        .post(`/api/tasks/${memberTask.id}/comments`)
        .send({ content: 'Will be removed' })
        .expect(201);

      await outsider.delete(`/api/tasks/${memberTask.id}`).expect(403);
      await assignee.delete(`/api/tasks/${memberTask.id}`).expect(403);

      await member.delete(`/api/tasks/${memberTask.id}`).set('Origin', ORIGIN).expect(204);
      await member.get(`/api/tasks/${memberTask.id}`).expect(404);
      const comments = await dataSource.query('SELECT count(*)::int AS count FROM "comments"');
      expect(comments[0].count).toBe(0);

      const adminTask = await createTask(member, { title: 'Admin deletes this' });
      await admin.delete(`/api/tasks/${adminTask.id}`).set('Origin', ORIGIN).expect(204);
      await member
        .delete('/api/tasks/11111111-1111-4111-8111-111111111111')
        .expect(404);
      await member.delete('/api/tasks/not-a-uuid').expect(400);
    });
  });

  describe('task list scoping, filtering, search, sorting, pagination', () => {
    it('scopes visibility by role and ownership', async () => {
      const t1 = await createTask(member, { title: 'Member own task' });
      const t2 = await createTask(admin, { title: 'Admin assigned task', assigneeId });
      const t3 = await createTask(outsider, { title: 'Outsider own task' });
      const t4 = await createTask(outsider, { title: 'Assigned to member', assigneeId: memberId });

      const titles = (res: request.Response): string[] =>
        res.body.data.map((task: { title: string }) => task.title).sort();

      const adminRes = await admin.get('/api/tasks').expect(200);
      expect(adminRes.body.meta.total).toBe(4);
      expect(titles(adminRes)).toEqual([
        'Admin assigned task',
        'Assigned to member',
        'Member own task',
        'Outsider own task',
      ]);

      const memberRes = await member.get('/api/tasks').expect(200);
      expect(memberRes.body.meta.total).toBe(2);
      expect(titles(memberRes)).toEqual(['Assigned to member', 'Member own task']);
      expect(memberRes.body.data.every((task: { commentCount: number }) => task.commentCount === 0)).toBe(true);

      const assigneeRes = await assignee.get('/api/tasks').expect(200);
      expect(titles(assigneeRes)).toEqual(['Admin assigned task']);

      const outsiderRes = await outsider.get('/api/tasks').expect(200);
      expect(titles(outsiderRes)).toEqual(['Assigned to member', 'Outsider own task']);
      expect([t1.id, t2.id, t3.id, t4.id]).toHaveLength(4);

      await request(app.getHttpServer()).get('/api/tasks').expect(401);
    });

    it('filters, searches, sorts, and paginates deterministically', async () => {
      await createTask(admin, {
        title: 'Alpha report',
        description: 'Quarterly metrics',
        status: 'TODO',
        priority: 'HIGH',
        dueDate: '2026-01-03T00:00:00.000Z',
        assigneeId: memberId,
      });
      await createTask(admin, {
        title: 'Beta launch',
        description: 'alpha rollout',
        status: 'IN_PROGRESS',
        priority: 'LOW',
        dueDate: '2026-01-01T00:00:00.000Z',
        assigneeId,
      });
      await createTask(admin, {
        title: 'Gamma review',
        status: 'TODO',
        priority: 'MEDIUM',
        assigneeId: memberId,
      });
      await createTask(admin, {
        title: 'Delta clean-up 50%',
        description: 'task_with_underscore',
        status: 'DONE',
        priority: 'HIGH',
        dueDate: '2026-01-02T00:00:00.000Z',
      });

      const titlesOf = (res: request.Response): string[] =>
        res.body.data.map((task: { title: string }) => task.title);

      expect(titlesOf(await admin.get('/api/tasks?status=TODO').expect(200)).sort()).toEqual([
        'Alpha report',
        'Gamma review',
      ]);
      expect(titlesOf(await admin.get('/api/tasks?priority=HIGH').expect(200)).sort()).toEqual([
        'Alpha report',
        'Delta clean-up 50%',
      ]);
      expect(titlesOf(await admin.get('/api/tasks?status=TODO&priority=HIGH').expect(200))).toEqual([
        'Alpha report',
      ]);
      expect(titlesOf(await admin.get(`/api/tasks?assigneeId=${memberId}`).expect(200)).sort()).toEqual([
        'Alpha report',
        'Gamma review',
      ]);
      expect(titlesOf(await admin.get('/api/tasks?search=alpha').expect(200)).sort()).toEqual([
        'Alpha report',
        'Beta launch',
      ]);
      expect(titlesOf(await admin.get('/api/tasks?search=50%25').expect(200))).toEqual([
        'Delta clean-up 50%',
      ]);
      expect(titlesOf(await admin.get('/api/tasks?search=task_with').expect(200))).toEqual([
        'Delta clean-up 50%',
      ]);
      expect(titlesOf(await admin.get('/api/tasks?sortBy=title&sortOrder=asc').expect(200))).toEqual([
        'Alpha report',
        'Beta launch',
        'Delta clean-up 50%',
        'Gamma review',
      ]);

      const priorityDesc = await admin.get('/api/tasks?sortBy=priority&sortOrder=desc').expect(200);
      expect(priorityDesc.body.data.map((task: { priority: string }) => task.priority)).toEqual([
        'HIGH',
        'HIGH',
        'MEDIUM',
        'LOW',
      ]);

      const dueAsc = await admin.get('/api/tasks?sortBy=dueDate&sortOrder=asc').expect(200);
      expect(titlesOf(dueAsc)).toEqual([
        'Beta launch',
        'Delta clean-up 50%',
        'Alpha report',
        'Gamma review',
      ]);

      const page1 = await admin.get('/api/tasks?page=1&limit=2&sortBy=title&sortOrder=asc').expect(200);
      expect(page1.body.meta).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });
      expect(titlesOf(page1)).toEqual(['Alpha report', 'Beta launch']);
      const page2 = await admin.get('/api/tasks?page=2&limit=2&sortBy=title&sortOrder=asc').expect(200);
      expect(titlesOf(page2)).toEqual(['Delta clean-up 50%', 'Gamma review']);
      const page3 = await admin.get('/api/tasks?page=3&limit=2').expect(200);
      expect(page3.body.data).toEqual([]);
      expect(page3.body.meta).toEqual({ page: 3, limit: 2, total: 4, totalPages: 2 });

      await admin.get('/api/tasks?page=0').expect(400);
      await admin.get('/api/tasks?limit=101').expect(400);
      await admin.get('/api/tasks?sortBy=passwordHash').expect(400);
      await admin.get('/api/tasks?status=INVALID').expect(400);
      await admin.get('/api/tasks?assigneeId=nope').expect(400);
    });
  });

  describe('comments', () => {
    it('creates and lists comments with visibility, validation, search, sort, pagination', async () => {
      const task = await createTask(member, { assigneeId });

      const created = await member
        .post(`/api/tasks/${task.id}/comments`)
        .set('Origin', ORIGIN)
        .send({ content: '  Alpha note  ' })
        .expect(201);
      expect(created.body).toMatchObject({ taskId: task.id, content: 'Alpha note' });
      expect(created.body.author).toMatchObject({ id: memberId, name: 'Morgan Member' });
      expect(created.body.author).not.toHaveProperty('passwordHash');

      await assignee
        .post(`/api/tasks/${task.id}/comments`)
        .send({ content: 'Beta note' })
        .expect(201);
      await admin
        .post(`/api/tasks/${task.id}/comments`)
        .send({ content: 'Alpha second' })
        .expect(201);

      await dataSource.query(`UPDATE "comments" SET created_at = $1 WHERE content = $2`, [
        new Date('2026-01-01T00:00:00.000Z'),
        'Alpha note',
      ]);
      await dataSource.query(`UPDATE "comments" SET created_at = $1 WHERE content = $2`, [
        new Date('2026-01-02T00:00:00.000Z'),
        'Beta note',
      ]);
      await dataSource.query(`UPDATE "comments" SET created_at = $1 WHERE content = $2`, [
        new Date('2026-01-03T00:00:00.000Z'),
        'Alpha second',
      ]);

      const contents = (res: request.Response): string[] =>
        res.body.data.map((comment: { content: string }) => comment.content);

      const ascending = await member.get(`/api/tasks/${task.id}/comments`).expect(200);
      expect(ascending.body.meta).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });
      expect(contents(ascending)).toEqual(['Alpha note', 'Beta note', 'Alpha second']);

      const descending = await assignee
        .get(`/api/tasks/${task.id}/comments?sortOrder=desc`)
        .expect(200);
      expect(contents(descending)).toEqual(['Alpha second', 'Beta note', 'Alpha note']);

      const searched = await member
        .get(`/api/tasks/${task.id}/comments?search=ALPHA`)
        .expect(200);
      expect(contents(searched)).toEqual(['Alpha note', 'Alpha second']);

      const page1 = await member
        .get(`/api/tasks/${task.id}/comments?page=1&limit=2`)
        .expect(200);
      expect(page1.body.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect(contents(page1)).toEqual(['Alpha note', 'Beta note']);

      const page2 = await member
        .get(`/api/tasks/${task.id}/comments?page=2&limit=2`)
        .expect(200);
      expect(contents(page2)).toEqual(['Alpha second']);

      await outsider.get(`/api/tasks/${task.id}/comments`).expect(403);
      await outsider
        .post(`/api/tasks/${task.id}/comments`)
        .send({ content: 'Not allowed' })
        .expect(403);

      await member
        .post(`/api/tasks/${task.id}/comments`)
        .send({ content: '   ' })
        .expect(400);
      await member
        .post(`/api/tasks/${task.id}/comments`)
        .send({ content: 'x'.repeat(2001) })
        .expect(400);
      await member.get('/api/tasks/not-a-uuid/comments').expect(400);
      await member
        .get('/api/tasks/11111111-1111-4111-8111-111111111111/comments')
        .expect(404);
      await member
        .post('/api/tasks/11111111-1111-4111-8111-111111111111/comments')
        .send({ content: 'Missing task' })
        .expect(404);
      await request(app.getHttpServer()).get(`/api/tasks/${task.id}/comments`).expect(401);
    });
  });
});
