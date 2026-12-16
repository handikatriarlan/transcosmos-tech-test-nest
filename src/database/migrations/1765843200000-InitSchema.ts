import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitSchema1765843200000 implements MigrationInterface {
  name = 'InitSchema1765843200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await queryRunner.query(`CREATE TYPE "user_role" AS ENUM ('ADMIN', 'MEMBER')`);
    await queryRunner.query(`CREATE TYPE "task_status" AS ENUM ('TODO', 'IN_PROGRESS', 'DONE')`);
    await queryRunner.query(`CREATE TYPE "task_priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH')`);

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" varchar(100) NOT NULL,
        "email" varchar(255) NOT NULL,
        "password_hash" text NOT NULL,
        "role" "user_role" NOT NULL DEFAULT 'MEMBER',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "users_email_unique" UNIQUE ("email")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "sessions" (
        "id" text PRIMARY KEY,
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "created_at" timestamptz NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "last_active_at" timestamptz NOT NULL,
        "mfa" jsonb,
        "metadata" jsonb
      )
    `);
    await queryRunner.query(`CREATE INDEX "idx_sessions_user_id" ON "sessions" ("user_id")`);
    await queryRunner.query(`CREATE INDEX "idx_sessions_expires_at" ON "sessions" ("expires_at")`);

    await queryRunner.query(`
      CREATE TABLE "tasks" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "title" varchar(200) NOT NULL,
        "description" text,
        "status" "task_status" NOT NULL DEFAULT 'TODO',
        "priority" "task_priority" NOT NULL DEFAULT 'MEDIUM',
        "due_date" timestamptz,
        "creator_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "assignee_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX "idx_tasks_creator_id" ON "tasks" ("creator_id")`);
    await queryRunner.query(`CREATE INDEX "idx_tasks_assignee_id" ON "tasks" ("assignee_id")`);
    await queryRunner.query(`CREATE INDEX "idx_tasks_status" ON "tasks" ("status")`);
    await queryRunner.query(`CREATE INDEX "idx_tasks_priority" ON "tasks" ("priority")`);
    await queryRunner.query(`CREATE INDEX "idx_tasks_due_date" ON "tasks" ("due_date")`);
    await queryRunner.query(
      `CREATE INDEX "idx_tasks_creator_updated" ON "tasks" ("creator_id", "updated_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tasks_assignee_updated" ON "tasks" ("assignee_id", "updated_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tasks_title_trgm" ON "tasks" USING GIN ("title" gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tasks_description_trgm" ON "tasks" USING GIN ("description" gin_trgm_ops)`,
    );

    await queryRunner.query(`
      CREATE TABLE "comments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "task_id" uuid NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
        "author_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "content" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_comments_task_created" ON "comments" ("task_id", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "comments"`);
    await queryRunner.query(`DROP TABLE "tasks"`);
    await queryRunner.query(`DROP TABLE "sessions"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "task_priority"`);
    await queryRunner.query(`DROP TYPE "task_status"`);
    await queryRunner.query(`DROP TYPE "user_role"`);
  }
}
