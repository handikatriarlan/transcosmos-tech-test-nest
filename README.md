# Task Management Platform API

NestJS 12 REST API for the Task Management Platform. It provides cookie-session authentication, role-based access control, task and comment management, and product event tracking.

## Repositories & Architecture

| Component | Stack | Default URL | Repository |
| --- | --- | --- | --- |
| **Backend API** (this repo) | NestJS 12, TypeORM, PostgreSQL 18, Mongoose, MongoDB 8 | `http://localhost:3000` | [handikatriarlan/transcosmos-tech-test-nest](https://github.com/handikatriarlan/transcosmos-tech-test-nest) |
| **Frontend Workspace (Folio)** | Next.js 16 (App Router), React 19, Tailwind CSS 4 | `http://localhost:3001` | [handikatriarlan/transcosmos-tech-test-next](https://github.com/handikatriarlan/transcosmos-tech-test-next) |

```text
+-----------------------+       HTTP + Cookie (sid)        +-------------------------+
|   Next.js Frontend    |  ----------------------------->  |      NestJS 12 API      |
| http://localhost:3001 |  <-----------------------------  |  http://localhost:3000  |
+-----------------------+       JSON (/api/* + CSRF)       +------------+------------+
                                                                        |
                                           +----------------------------+----------------------------+
                                           |                                                         |
                                           v                                                         v
                             +---------------------------+                             +---------------------------+
                             |       PostgreSQL 18       |                             |         MongoDB 8         |
                             |     127.0.0.1:5433        |                             |     127.0.0.1:27018       |
                             | users, sessions,          |                             | events (append-only log)  |
                             | tasks, comments           |                             |                           |
                             +---------------------------+                             +---------------------------+
```

- **PostgreSQL 18** (TypeORM migrations) stores users, sessions, tasks, and comments.
- **MongoDB 8** (Mongoose, append-only `events` collection) stores tracked product events.
- **Auth**: `@nestjs/authentication` sessions stored in PostgreSQL (`sid` HttpOnly cookie, scrypt password hashing) plus `@nestjs/authorization` deny-by-default policies.
- **Validation**: Zod via `StandardSchemaValidationPipe`.
- **Docs**: Swagger UI at `/docs`, OpenAPI JSON at `/docs-json`.

---

## Prerequisites

Verify your local toolchain before starting:

```bash
bun --version             # Bun 1.4+ (repo pins bun@1.4.5)
node --version            # Node.js 24+ / 26+ (for compiled output & migrations)
docker compose version    # Docker + Docker Compose v2
```

---

## Step-by-Step Installation & Setup

### 1. Clone both repositories

Place both repositories side by side inside a workspace folder:

```bash
mkdir -p task-management-platform && cd task-management-platform

git clone https://github.com/handikatriarlan/transcosmos-tech-test-nest.git
git clone https://github.com/handikatriarlan/transcosmos-tech-test-next.git
```

### 2. Install backend dependencies & configure `.env`

```bash
cd transcosmos-tech-test-nest
bun install
cp .env.example .env        # Keep existing OBSERVE_* values if already linked
```

#### Environment variables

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
| `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET` | empty | Optional NestJS Observe telemetry (disabled when empty) |

### 3. Start PostgreSQL & MongoDB with Docker

```bash
docker compose up -d
docker compose ps           # Confirm both services report "(healthy)"
```

> **Linux vs. macOS / Windows Docker Desktop note:**
> [docker-compose.yml](./docker-compose.yml) uses `network_mode: host` on ports `5433` (PostgreSQL) and `27018` (MongoDB) so containers avoid bridge/veth issues on Linux hosts and do not collide with a host PostgreSQL on `5432`. The init script ([docker/postgres/init.sql](./docker/postgres/init.sql)) also creates `taskplatform_test` for the e2e suite.
>
> On **macOS or Windows (Docker Desktop)**, `network_mode: host` may not expose container ports on `localhost`. If `localhost:5433` or `localhost:27018` is unreachable, remove `network_mode: host` from both services in `docker-compose.yml` and add standard port mappings (`5433:5433` for Postgres since it runs `-p 5433`, and `27018:27018` for Mongo since it runs `--port 27018`).

To wipe all database volumes and start completely clean:

```bash
docker compose down -v && docker compose up -d
```

### 4. Run migrations & seed dummy data

```bash
bun run db:migrate
bun run db:seed             # Idempotent: safe to run multiple times
```

### 5. Start the API server

```bash
# Development (watch mode, loads .env automatically)
bun run start:dev

# Or production build
bun run build && bun run start:prod
```

### 6. Verify the server is healthy

- **Health check**: open [http://localhost:3000/health](http://localhost:3000/health) or run:
  ```bash
  curl -s http://localhost:3000/health
  ```
  Expect `"status":"ok"` with both PostgreSQL and MongoDB reporting `"up"`.
- **Swagger UI**: open [http://localhost:3000/docs](http://localhost:3000/docs) (OpenAPI JSON at [http://localhost:3000/docs-json](http://localhost:3000/docs-json)).

Next, set up and start the frontend in `../transcosmos-tech-test-next` (see [transcosmos-tech-test-next](https://github.com/handikatriarlan/transcosmos-tech-test-next)).

---

## Dummy / Seeded Accounts & Sample Data

Running `bun run db:seed` ([src/database/seed.ts](./src/database/seed.ts)) is idempotent: it ensures the 3 sample users exist, and when the `tasks` table is empty, inserts 4 sample tasks and 3 sample comments. Public registration (`POST /api/auth/register`) always creates a `MEMBER`.

### Seeded accounts

| Role | Name | Email | Password | What they see & can do |
| --- | --- | --- | --- | --- |
| `ADMIN` | Avery Admin | `admin@example.com` | `Admin123!` | Sees and manages all 4 seeded tasks, reads/posts comments on any task, and has exclusive access to `GET /api/events` & `GET /api/events/summary` |
| `MEMBER` | Morgan Member | `member@example.com` | `Member123!` | Sees 2 seeded tasks (`Finalize Q1 launch checklist` as assignee, `Review onboarding copy` as creator & assignee); can change status on assigned tasks and edit/delete self-created tasks; `403` on `/api/events*` |
| `MEMBER` | Riley Member | `member2@example.com` | `Member123!` | Sees 1 seeded task (`Audit workspace permissions` as assignee); can change `status` on that task only (`403` on non-visible tasks and `/api/events*`) |

### Seeded tasks (4)

| Title | Status | Priority | Creator | Assignee | Due date |
| --- | --- | --- | --- | --- | --- |
| `Finalize Q1 launch checklist` | `IN_PROGRESS` | `HIGH` | Avery Admin | Morgan Member | +3 days |
| `Review onboarding copy` | `TODO` | `MEDIUM` | Morgan Member | Morgan Member | +7 days |
| `Set up weekly metrics digest` | `DONE` | `LOW` | Avery Admin | Avery Admin | -2 days |
| `Audit workspace permissions` | `TODO` | `HIGH` | Avery Admin | Riley Member | +1 day |

### Seeded comments (3)

| Task | Author | Content |
| --- | --- | --- |
| `Finalize Q1 launch checklist` | Morgan Member | `Draft is ready — I am validating the final two items today.` |
| `Finalize Q1 launch checklist` | Avery Admin | `Great. Please flag anything that blocks the launch date.` |
| `Review onboarding copy` | Morgan Member | `Removed jargon from the first paragraph; needs a final read.` |

---

## Quick API & Swagger Walkthrough

### Using Swagger UI in the browser

1. Open [http://localhost:3000/docs](http://localhost:3000/docs).
2. Expand **`POST /api/auth/login`**, click **Try it out**, and execute with `{"email": "admin@example.com", "password": "Admin123!"}`.
3. Your browser automatically stores the `sid` HttpOnly session cookie for `localhost:3000`, so all subsequent Swagger **Try it out** calls are authenticated as `Avery Admin`.

### End-to-end `curl` walkthrough

```bash
# 1. Check API & database health
curl -s http://localhost:3000/health

# 2. Sign in as admin and save the session cookie
curl -s -c /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin123!"}' \
  http://localhost:3000/api/auth/login

# 3. Verify current session
curl -s -b /tmp/admin.cookies http://localhost:3000/api/auth/me

# 4. List tasks & create a new task
curl -s -b /tmp/admin.cookies "http://localhost:3000/api/tasks?page=1&limit=10"

TASK_ID=$(curl -s -b /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -H "Content-Type: application/json" \
  -d '{"title":"Verify API walkthrough","description":"Created via curl","priority":"MEDIUM"}' \
  http://localhost:3000/api/tasks | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.id)")

# 5. Post a comment on the new task
curl -s -b /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -H "Content-Type: application/json" \
  -d '{"content":"Smoke-tested task creation and commenting."}' \
  "http://localhost:3000/api/tasks/${TASK_ID}/comments"

# 6. Send a manual test_event (occurredAt must be a valid recent ISO timestamp)
curl -s -b /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -H "Content-Type: application/json" \
  -d '{"eventName":"test_event","page":"/events","metadata":{"source":"curl"},"occurredAt":"'"$(date -u +%Y-%m-%dT%H:%M:%SZ)"'"}' \
  http://localhost:3000/api/events

# 7. Read event logs and summary (ADMIN only)
curl -s -b /tmp/admin.cookies "http://localhost:3000/api/events?limit=5"
curl -s -b /tmp/admin.cookies "http://localhost:3000/api/events/summary"

# 8. Log out and clean up temp cookie file
curl -s -b /tmp/admin.cookies -H "Origin: http://localhost:3001" \
  -X POST http://localhost:3000/api/auth/logout
rm -f /tmp/admin.cookies
```

---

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

---

## REST API Reference

Base URL: `http://localhost:3000/api` (health and docs are outside the `/api` prefix). Errors use Nest's JSON error shape (`statusCode`, `message`, `error`); validation failures return `400`.

Authentication is cookie-based: `POST /api/auth/login` and `POST /api/auth/register` set the `sid` cookie. Browser clients must send `credentials: "include"`. Mutations are protected by Origin/Fetch-Metadata CSRF checks against `FRONTEND_ORIGIN`, so `curl` requests with an `Origin` header should send `-H "Origin: http://localhost:3001"`. Rate limits: auth login/register 10 requests/min, event ingestion 120 requests/min, default 120 requests/min.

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

---

## Design Decisions & Trade-offs

- **PostgreSQL sessions** (`SessionStore`) keep sessions revocable and consistent with user roles loaded fresh per request; the trade-off is a database lookup per authenticated request.
- **Separate PostgreSQL and MongoDB stores** match the workload split: relational integrity for tasks/comments/users, append-only flexible metadata for events. Events are best-effort; the frontend never blocks UI actions on tracking failures.
- **CSRF via trusted Origin/Fetch Metadata** (`enableCsrfProtection`) instead of a separate token, so the Next client only needs `credentials: "include"`. Non-browser clients without an `Origin` header are allowed, as designed by Nest.
- **Strict updates** (`strictObject`) reject typoed fields with `400`; creates strip unknown fields. The assignee status-only rule requires exactly one key (`status`).
- **`network_mode: host` Compose** avoids bridge/veth issues on Linux hosts and uses non-default ports `5433` and `27018`; see Step 3 for switching to port mappings on macOS/Windows.
- **No email verification, password reset, refresh tokens, or event retention jobs** — out of scope for this exercise.
- **Mongo `events` has no TTL index**; the dashboard's date filters bound what is queried.

---

## Testing

```bash
bun run lint        # oxlint with type-aware rules
bun run test        # unit tests (password hashing, schemas, policies)
bun run test:e2e    # auth, tasks, comments, events e2e
bun run build       # compile TypeScript to dist/
```

E2E tests run sequentially against `TEST_DATABASE_URL` and `TEST_MONGODB_URI`. The global setup migrates the test database and truncates tables before each suite; make sure Docker databases are up. Tests exercise real HTTP requests with Supertest (including CSRF/no-Origin behavior, cookies, and throttling), so expect rate-limit counters to reset with each test app instance.

---

## Troubleshooting

- **CORS / CSRF `403` or missing session cookie in the browser**: Always open the frontend at `http://localhost:3001` (not `http://127.0.0.1:3001`). `FRONTEND_ORIGIN` defaults to `http://localhost:3001`, and browser cookies + CORS origins treat `localhost` and `127.0.0.1` as different sites.
- **Port `3000`, `5433`, or `27018` already in use**: Check running processes (`ss -tlnp` or `lsof -i :3000 -i :5433 -i :27018`) and stop conflicting services or adjust `PORT` / database ports in `.env` and `docker-compose.yml`.
- **Database connection errors or stale schema**: Check `docker compose ps` to ensure both containers are `(healthy)`, then run `bun run db:migrate && bun run db:seed`. For a full reset:
  ```bash
  docker compose down -v && docker compose up -d && bun run db:migrate && bun run db:seed
  ```
- **E2E tests fail with missing `taskplatform_test` database**: That database is created by [docker/postgres/init.sql](./docker/postgres/init.sql) on first container initialization. If your volume pre-dated it, reset with `docker compose down -v && docker compose up -d`.
