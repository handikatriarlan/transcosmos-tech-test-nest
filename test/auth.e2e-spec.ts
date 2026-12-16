import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { createTestApp, resetDatabase } from './helpers/test-app.js';

const FRONTEND_ORIGIN = 'http://localhost:3001';
const MEMBER = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'password123',
};

describe('Auth, users, ops (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(app);
  });

  it('reports healthy PostgreSQL and MongoDB', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.details.postgres.status).toBe('up');
    expect(res.body.details.mongodb.status).toBe('up');
  });

  it('exposes OpenAPI document', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(res.body.info.title).toBe('Task Management Platform API');
    expect(res.body.paths).toHaveProperty('/api/auth/login');
  });

  it('registers a member, sets an HttpOnly cookie, and persists a session', async () => {
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post('/api/auth/register')
      .set('Origin', FRONTEND_ORIGIN)
      .send(MEMBER)
      .expect(201);

    expect(res.body).toMatchObject({
      name: MEMBER.name,
      email: MEMBER.email,
      role: 'MEMBER',
    });
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(res.headers['set-cookie']?.join(';')).toContain('HttpOnly');

    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body).toEqual(res.body);

    const sessions = await dataSource.query('SELECT user_id FROM "sessions"');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].user_id).toBe(res.body.id);
  });

  it('rejects duplicate email registrations regardless of case', async () => {
    await request(app.getHttpServer()).post('/api/auth/register').send(MEMBER).expect(201);
    const duplicate = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ ...MEMBER, name: 'Another Name', email: 'ADA@example.com' })
      .expect(409);
    expect(duplicate.body.message).toBe('An account with this email already exists');
  });

  it('validates registration input', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name: '', email: 'not-an-email', password: 'short' })
      .expect(400);
  });

  it('logs in with uniform errors, exposes current user, and logs out', async () => {
    await request(app.getHttpServer()).post('/api/auth/register').send(MEMBER).expect(201);

    const wrongPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: MEMBER.email, password: 'wrong-password' })
      .expect(401);
    expect(wrongPassword.body.message).toBe('Invalid email or password');

    const unknownEmail = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: MEMBER.password })
      .expect(401);
    expect(unknownEmail.body.message).toBe('Invalid email or password');

    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .send({ email: 'ADA@example.com', password: MEMBER.password })
      .expect(200);
    expect(login.body.email).toBe(MEMBER.email);
    expect(login.body).not.toHaveProperty('passwordHash');

    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.id).toBe(login.body.id);

    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  it('protects /api/users and returns a public user directory', async () => {
    await request(app.getHttpServer()).get('/api/users').expect(401);

    const first = request.agent(app.getHttpServer());
    await first
      .post('/api/auth/register')
      .send({ name: 'Zoe Member', email: 'zoe@example.com', password: 'password123' })
      .expect(201);
    const second = request.agent(app.getHttpServer());
    await second
      .post('/api/auth/register')
      .send({ name: 'Alice Member', email: 'alice@example.com', password: 'password123' })
      .expect(201);

    const res = await first.get('/api/users').expect(200);
    expect(res.body.map((user: { name: string }) => user.name)).toEqual([
      'Alice Member',
      'Zoe Member',
    ]);
    for (const user of res.body) {
      expect(user).not.toHaveProperty('passwordHash');
    }
  });

  it('enforces CSRF trusted origins and CORS credentials', async () => {
    const preflight = await request(app.getHttpServer())
      .options('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(FRONTEND_ORIGIN);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .set('Origin', 'http://evil.example')
      .send({ ...MEMBER, email: 'evil@example.com' })
      .expect(403);

    const usersAfterRejected = await dataSource.query('SELECT count(*)::int AS count FROM "users"');
    expect(usersAfterRejected[0].count).toBe(0);

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .set('Origin', FRONTEND_ORIGIN)
      .send({ ...MEMBER, email: 'trusted@example.com' })
      .expect(201);
  });

  it('rate limits repeated login attempts', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong-password' });
      statuses.push(res.status);
    }
    expect(statuses).toContain(429);
  });
});
