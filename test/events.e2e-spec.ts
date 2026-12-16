import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { EVENT_NAMES } from '../src/common/enums.js';
import { createTestApp } from './helpers/test-app.js';

const ORIGIN = 'http://localhost:3001';
const BASE_TIME = Date.now();
const at = (minutesFromBase: number): string =>
  new Date(BASE_TIME + minutesFromBase * 60_000).toISOString();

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

describe('Event tracking (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let mongo: Connection;
  let admin: Agent;
  let adminId: string;
  let member: Agent;
  let memberId: string;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    mongo = app.get<Connection>(getConnectionToken());
    await dataSource.query(
      'TRUNCATE TABLE "comments", "tasks", "sessions", "users" RESTART IDENTITY CASCADE',
    );

    const adminFixture = await registerAgent(app, 'Avery Admin', 'admin@example.com');
    admin = adminFixture.agent;
    adminId = adminFixture.id;
    await dataSource.query(`UPDATE "users" SET role = 'ADMIN' WHERE id = $1`, [adminId]);

    const memberFixture = await registerAgent(app, 'Morgan Member', 'member@example.com');
    member = memberFixture.agent;
    memberId = memberFixture.id;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await mongo.db?.collection('events').deleteMany({});
  });

  const ingest = async (
    agent: Agent,
    eventName: string,
    overrides: Record<string, unknown> = {},
  ): Promise<Record<string, any>> => {
    const res = await agent
      .post('/api/events')
      .set('Origin', ORIGIN)
      .send({
        eventName,
        page: '/tasks',
        metadata: {},
        occurredAt: at(0),
        ...overrides,
      })
      .expect(201);
    return res.body;
  };

  it('stores server-derived identity, request metadata, and creates indexes', async () => {
    const occurredAt = at(-5);
    const res = await member
      .post('/api/events')
      .set('Origin', ORIGIN)
      .set('User-Agent', 'event-test-agent')
      .send({
        eventName: 'task_created',
        page: '/tasks/abc',
        metadata: { taskId: 'abc', count: 2, flagged: true },
        occurredAt,
        userId: 'spoofed-user-id',
        role: 'ADMIN',
      })
      .expect(201);

    expect(res.body).toMatchObject({
      eventName: 'task_created',
      userId: memberId,
      role: 'MEMBER',
      page: '/tasks/abc',
      metadata: { taskId: 'abc', count: 2, flagged: true },
      occurredAt,
    });
    expect(res.body).not.toHaveProperty('_id');
    expect(typeof res.body.receivedAt).toBe('string');

    const stored = await mongo.db?.collection('events').findOne({ eventName: 'task_created' });
    expect(stored?._id.toString()).toBe(res.body.id);
    expect(stored).toMatchObject({
      eventName: 'task_created',
      userId: memberId,
      role: 'MEMBER',
      page: '/tasks/abc',
    });
    expect(stored?.userAgent).toBe('event-test-agent');

    const indexes = await mongo.db?.collection('events').indexes();
    const names = (indexes ?? []).map((index) => index.name);
    expect(names).toEqual(
      expect.arrayContaining(['eventName_1_occurredAt_-1', 'userId_1_occurredAt_-1', 'occurredAt_-1']),
    );
  });

  it('rejects unauthenticated and invalid event payloads', async () => {
    await request(app.getHttpServer())
      .post('/api/events')
      .send({ eventName: 'page_view', page: '/tasks', occurredAt: at(0) })
      .expect(401);

    const badPayloads: Record<string, unknown>[] = [
      { eventName: 'not_real', page: '/tasks', occurredAt: at(0) },
      { eventName: 'page_view', page: 'tasks', occurredAt: at(0) },
      { eventName: 'page_view', page: '/tasks', occurredAt: at(60) },
      { eventName: 'page_view', page: '/tasks', occurredAt: at(-40 * 24 * 60) },
      { eventName: 'page_view', page: '/tasks', occurredAt: 'not-a-date' },
      { eventName: 'page_view', page: '/tasks', occurredAt: at(0), metadata: { nested: { a: 1 } } },
      {
        eventName: 'page_view',
        page: '/tasks',
        occurredAt: at(0),
        metadata: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((key) => [key, 'x'.repeat(480)])),
      },
      {
        eventName: 'page_view',
        page: '/tasks',
        occurredAt: at(0),
        metadata: { ['k'.repeat(61)]: 'value' },
      },
    ];
    for (const payload of badPayloads) {
      await member.post('/api/events').set('Origin', ORIGIN).send(payload).expect(400);
    }
    const count = await mongo.db?.collection('events').countDocuments();
    expect(count).toBe(0);
  });

  it('allows admins to list events with filters, sorting, and pagination', async () => {
    await ingest(member, 'page_view', { page: '/tasks', occurredAt: at(-120) });
    await ingest(member, 'task_created', {
      page: '/tasks',
      occurredAt: at(-60),
      metadata: { taskId: 't1' },
    });
    await ingest(member, 'task_search', {
      page: '/tasks',
      occurredAt: at(-30),
      metadata: { q: 'alpha' },
    });
    await ingest(admin, 'test_event', { page: '/events', occurredAt: at(-10) });

    const defaultList = await admin.get('/api/events').expect(200);
    expect(defaultList.body.meta).toEqual({ page: 1, limit: 20, total: 4, totalPages: 1 });
    expect(defaultList.body.data.map((event: { eventName: string }) => event.eventName)).toEqual([
      'test_event',
      'task_search',
      'task_created',
      'page_view',
    ]);
    expect(defaultList.body.data[0]).toMatchObject({ userId: adminId, role: 'ADMIN', page: '/events' });

    const ascending = await admin.get('/api/events?sortOrder=asc').expect(200);
    expect(ascending.body.data.map((event: { eventName: string }) => event.eventName)).toEqual([
      'page_view',
      'task_created',
      'task_search',
      'test_event',
    ]);

    const byName = await admin.get('/api/events?eventName=task_created').expect(200);
    expect(byName.body.data).toHaveLength(1);
    expect(byName.body.data[0].metadata).toEqual({ taskId: 't1' });

    const byUser = await admin.get(`/api/events?userId=${memberId}`).expect(200);
    expect(byUser.body.meta.total).toBe(3);

    const byRange = await admin
      .get(`/api/events?from=${encodeURIComponent(at(-60))}&to=${encodeURIComponent(at(-30))}`)
      .expect(200);
    expect(byRange.body.meta.total).toBe(2);
    expect(byRange.body.data.map((event: { eventName: string }) => event.eventName).sort()).toEqual([
      'task_created',
      'task_search',
    ]);

    const page2 = await admin
      .get('/api/events?page=2&limit=2&sortOrder=asc')
      .expect(200);
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 4, totalPages: 2 });
    expect(page2.body.data.map((event: { eventName: string }) => event.eventName)).toEqual([
      'task_search',
      'test_event',
    ]);

    await admin.get('/api/events?eventName=bad').expect(400);
    await admin.get('/api/events?userId=not-a-uuid').expect(400);
    await admin.get('/api/events?page=0').expect(400);
    await admin.get('/api/events?limit=101').expect(400);
    await admin.get('/api/events?from=not-a-date').expect(400);
    await admin
      .get(`/api/events?from=${encodeURIComponent(at(-10))}&to=${encodeURIComponent(at(-60))}`)
      .expect(400);
  });

  it('summarizes events and enforces admin-only access', async () => {
    await ingest(member, 'page_view', { occurredAt: at(-120) });
    await ingest(member, 'page_view', { occurredAt: at(-110) });
    await ingest(member, 'task_created', { occurredAt: at(-60) });
    await ingest(admin, 'test_event', { page: '/events', occurredAt: at(-10) });

    const summary = await admin.get('/api/events/summary').expect(200);
    expect(summary.body.total).toBe(4);
    expect(Object.keys(summary.body.byEventName).sort()).toEqual([...EVENT_NAMES].sort());
    expect(summary.body.byEventName).toMatchObject({
      page_view: 2,
      task_created: 1,
      test_event: 1,
      task_deleted: 0,
    });

    const filtered = await admin.get('/api/events/summary?eventName=page_view').expect(200);
    expect(filtered.body.total).toBe(2);
    expect(filtered.body.byEventName.page_view).toBe(2);
    expect(filtered.body.byEventName.test_event).toBe(0);

    const byRange = await admin
      .get(`/api/events/summary?from=${encodeURIComponent(at(-90))}`)
      .expect(200);
    expect(byRange.body.total).toBe(2);
    expect(byRange.body.byEventName).toMatchObject({ task_created: 1, test_event: 1, page_view: 0 });

    await admin
      .get(`/api/events/summary?from=${encodeURIComponent(at(-10))}&to=${encodeURIComponent(at(-60))}`)
      .expect(400);

    await member.get('/api/events').expect(403);
    await member.get('/api/events/summary').expect(403);
    await request(app.getHttpServer()).get('/api/events').expect(401);
    await request(app.getHttpServer()).get('/api/events/summary').expect(401);
  });
});
