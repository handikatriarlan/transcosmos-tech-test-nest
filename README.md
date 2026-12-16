# Task Management Platform API

NestJS 12 REST API for the Task Management Platform. It handles cookie-session authentication, role-based access control, tasks, comments, and product event tracking.

- **PostgreSQL 18** (TypeORM migrations) stores users, sessions, tasks, and comments.
- **MongoDB 8** (Mongoose, append-only `events` collection) stores tracked product events.
- **Auth**: `@nestjs/authentication` sessions stored in PostgreSQL (`sid` HttpOnly cookie, scrypt password hashing) plus `@nestjs/authorization` deny-by-default policies.
- **Validation**: Zod via `StandardSchemaValidationPipe`.
- **Docs**: Swagger UI at `/docs`, OpenAPI JSON at `/docs-json`.

The frontend lives in the sibling repository `../transcosmos-tech-test-next` and expects this API at `http://localhost:3000/api`.

## Prerequisites

- [Bun](https://bun.sh) 1.4+ (the repo pins `bun@1.4.5`) and Node.js 26+ for compiled output.
- Docker with Docker Compose.

## Setup

```bash
bun install
cp .env.example .env        # keep existing OBSERVE_* values if already linked
docker compose up -d        # wait for both containers to become healthy
bun run db:migrate
bun run db:seed             # idempotent; safe to re-run
bun run start:dev           # http://localhost:3000 (production: bun run build && bun run start:prod)
```

The Compose file runs Postgres on `127.0.0.1:5433` (database `taskplatform`) and Mongo on `127.0.0.1:27018` with `network_mode: host`, because bridge networking is unavailable in this environment and port 5432 is often already in use. The init script also creates `taskplatform_test` for the e2e suite. If your Docker host supports bridge networking, you can switch to port mappings `5433:5432` and `27018:27017` and drop `network_mode: host`.

Telemetry through `ObserveModule` is optional: when `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` are empty, nothing is sent. Do not overwrite existing keys in `.env`.

### Environment variables

| Variable | Default / example | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode |
| `PORT` | `3000` | API port |
| `DATABASE_URL` | `postgresql://taskplatform:taskplatform@localhost:5433/taskplatform` | Main PostgreSQL database |
| `TEST_DATABASE_URL` | `postgresql://taskplatform:taskplatform@localhost:5433/taskplatform_test` | Database used by e2e tests |
| `MONGODB_URI` | `mongodb://taskplatform:taskplatform@localhost:27018/taskplatform?authSource=admin` | Main event store |
| `TEST_MONGODB_URI` | `mongodb://taskplatform:taskplatform@localhost:27018/taskplatform_test?authSource=admin` | Event store used by e2e tests |
| `FRONTEND_ORIGIN` | `http://localhost:3001` | CORS origin and trusted CSRF origin |
| `SESSION_ABSOLUTE_TTL` | `14d` | Maximum session lifetime |
| `SESSION_IDLE_TTL` | `3d` | Session idle expiry |
| `SESSION_COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET` | empty | Optional NestJS Observe telemetry |

## Seeded accounts

| Role | Name | Email | Password |
| --- | --- | --- | --- |
| `ADMIN` | Avery Admin | `admin@example.com` | `Admin123!` |
| `MEMBER` | Morgan Member | `member@example.com` | `Member123!` |
| `MEMBER` | Riley Member | `member2@example.com` | `Member123!` |

The seed also inserts four sample tasks and three comments on a fresh database. Public registration always creates a `MEMBER`.

## Scripts

| Command | Description |
| --- | --- |
| `bun run start:dev` | Watch-mode server with `.env` loaded |
| `bun run build` | Compile to `dist/` |
| `bun run start:prod` | Run compiled server (`node dist/main`) |
| `bun run lint` | oxlint with type-aware rules |
| `bun run test` | Unit tests (Vitest) |
| `bun run test:e2e` | E2E tests against `taskplatform_test` |
| `bun run db:migrate` | Build and run pending migrations |
| `bun run db:revert` | Build and revert the last migration |
| `bun run db:seed` | Build and seed idempotently |
| `bun run format` | Prettier for `src/` and `test/` |

Bun loads `.env` when running package scripts, so `bun run start:prod` picks it up automatically. If you invoke `node dist/main` outside Bun, provide the environment variables yourself.

## API overview

Base URL: `http://localhost:3000/api` (health is outside the prefix). Errors use Nest's JSON error shape (`statusCode`, `message`, `error`); validation failures return `400`.

Authentication is cookie-based: `POST /auth/login` and `POST /auth/register` set the `sid` cookie. Browser clients must send `credentials: "include"`. Mutations are protected by Origin/Fetch-Metadata CSRF checks against `FRONTEND_ORIGIN`, so curl requests should send `-H "Origin: http://localhost:3001"`. Rate limits: auth login/register 10 requests/min, event ingestion 120 requests/min, default 120 requests/min.

| Area | Endpoint | Access | Notes |
| --- | --- | --- | --- |
| Auth | `POST /api/auth/register` | Public | `{ name, email, password }`; creates `MEMBER`, signs in, duplicate email → `409` |
| Auth | `POST /api/auth/login` | Public | `{ email, password }`; uniform `401` on bad credentials |
| Auth | `POST /api/auth/logout` | Signed in | Clears session and cookie |
| Auth | `GET /api/auth/me` | Signed in | Current user `{ id, name, email, role }` |
| Users | `GET /api/users` | Signed in | Directory sorted by name |
| Tasks | `GET /api/tasks` | Signed in | Query: `page`, `limit` (default 10, max 100), `search` (ILIKE, trigram index), `status`, `priority`, `assigneeId`, `sortBy` (`createdAt`, `updatedAt` default, `dueDate`, `priority`, `title`), `sortOrder` (`asc`, `desc` default) |
| Tasks | `POST /api/tasks` | Signed in | `{ title, description?, status?, priority?, dueDate? (ISO or null), assigneeId? (UUID or null) }` |
| Tasks | `GET /api/tasks/:id` | Visible to caller | Non-visible member task → `403`; missing → `404`; invalid UUID → `400` |
| Tasks | `PATCH /api/tasks/:id` | Policy-checked | Strict body: known keys only, at least one; assignee may send only `status`; creator/admin edit |
| Tasks | `DELETE /api/tasks/:id` | Creator or admin | `204` |
| Comments | `GET /api/tasks/:id/comments` | Visible task | Query: `page`, `limit` (default 20, max 100), `search`, `sortOrder` (`asc` default, `desc`) |
| Comments | `POST /api/tasks/:id/comments` | Visible task | `{ content }` (1–2000 chars) |
| Events | `POST /api/events` | Signed in | `{ eventName, page, metadata?, occurredAt }`; identity (`userId`, `role`) is taken from the session |
| Events | `GET /api/events` | `ADMIN` only | Filters: `eventName`, `userId`, `from`, `to` (ISO, inclusive), `page`, `limit` (default 20, max 100), `sortOrder` |
| Events | `GET /api/events/summary` | `ADMIN` only | `{ total, byEventName }` with every event name (0 when absent), same filters minus pagination |
| Health | `GET /health` | Public | Terminus check for PostgreSQL and MongoDB |
| Docs | `GET /docs`, `GET /docs-json` | Public | Swagger UI and OpenAPI document |

List responses use the envelope `{ data, meta: { page, limit, total, totalPages } }`. Task statuses are `TODO`, `IN_PROGRESS`, `DONE`; priorities are `LOW`, `MEDIUM`, `HIGH`.

### Roles and task visibility

- `ADMIN` can see and manage every task and is the only role allowed to read events or the summary.
- `MEMBER` sees only tasks they created or are assigned to.
- A member creator can edit and delete their task. A member assignee can change `status` only (request body must contain only `status`).
- Task detail, comments, and mutations return `403` for member tasks that are not visible and `404` when the task does not exist.
- Authentication is required for every endpoint not explicitly marked public; policies deny by default.

### Event ingestion rules

Fixed event names: `user_registered`, `user_logged_in`, `user_logged_out`, `page_view`, `task_search`, `task_created`, `task_updated`, `task_status_changed`, `task_deleted`, `comment_created`, `test_event`.

- `page` must start with `/` and be at most 255 characters.
- `metadata` is optional; keys max 60 chars, scalar values (string ≤ 500, finite number, boolean, null) or arrays of scalars (≤ 20 items), total JSON ≤ 2 KB.
- `occurredAt` is an ISO datetime accepted between 30 days in the past and 5 minutes in the future.
- Client-supplied `userId` or `role` cannot override the session identity; the server records `userId`, `role`, `userAgent`, and `receivedAt` itself.

## Design decisions and trade-offs

- **PostgreSQL sessions** (`SessionStore`) keep sessions revocable and consistent with user roles loaded fresh per request; the trade-off is a database lookup per authenticated request.
- **Separate PostgreSQL and MongoDB stores** match the workload split: relational integrity for tasks/comments/users, append-only flexible metadata for events. Events are best-effort; the frontend never blocks UI actions on tracking failures.
- **CSRF via trusted Origin/Fetch Metadata** (`enableCsrfProtection`) instead of a separate token, so the Next client only needs `credentials: "include"`. Non-browser clients without an `Origin` header are allowed, as designed by Nest.
- **Strict updates** (`strictObject`) reject typoed fields with `400`; creates strip unknown fields. The assignee status-only rule requires exactly one key (`status`).
- **`network_mode: host` Compose** avoids bridge/veth issues on this host and uses non-default ports `5433` and `27018`; see Setup for switching to port mappings on other hosts.
- **No email verification, password reset, refresh tokens, or event retention jobs** — out of scope for this exercise.
- **Mongo `events` has no TTL index**; the dashboard's date filters bound what is queried.

## Testing

```bash
bun run test        # unit tests (password hashing, schemas, policies)
bun run test:e2e    # auth, tasks, comments, events e2e
bun run lint
bun run build
```

E2E tests run sequentially against `TEST_DATABASE_URL` and `TEST_MONGODB_URI`. The global setup migrates the test database and truncates tables before each suite; make sure Docker databases are up. Tests exercise real HTTP requests with Supertest (including CSRF/no-Origin behavior, cookies, and throttling), so expect rate-limit counters to reset with each test app instance.

## Manual event verification

```bash
# Sign in as admin (save cookie)
curl -s -c /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin123!"}' \
  http://localhost:3000/api/auth/login

# Send a test event
curl -s -b /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -H "Content-Type: application/json" \
  -d '{"eventName":"test_event","page":"/events","metadata":{"source":"curl"},"occurredAt":"'"$(date -u +%Y-%m-%dT%H:%M:%SZ)"'"}' \
  http://localhost:3000/api/events

# Read events and summary (admin only)
curl -s -b /tmp/admin.cookies "http://localhost:3000/api/events?limit=5"
curl -s -b /tmp/admin.cookies "http://localhost:3000/api/events/summary"
```

Swagger UI at [http://localhost:3000/docs](http://localhost:3000/docs) documents the same contract.
