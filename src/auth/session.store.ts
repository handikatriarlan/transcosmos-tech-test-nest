import { Injectable } from '@nestjs/common';
import { AuthenticationStorage, type SessionRecord, type SessionStore } from '@nestjs/authentication';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SessionEntity } from '../database/entities/session.entity.js';

function toRecord(entity: SessionEntity): SessionRecord {
  return {
    id: entity.id,
    userId: entity.userId,
    createdAt: entity.createdAt,
    expiresAt: entity.expiresAt,
    lastActiveAt: entity.lastActiveAt,
    mfa: entity.mfa ?? undefined,
    metadata: entity.metadata ?? undefined,
  };
}

@Injectable()
export class PostgresSessionStore implements SessionStore {
  constructor(
    @InjectRepository(SessionEntity) private readonly repo: Repository<SessionEntity>,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const entity = await this.repo.findOne({ where: { id } });
    return entity ? toRecord(entity) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .delete()
      .from(SessionEntity)
      .where('expires_at <= :now', { now: record.createdAt })
      .execute();
    await this.repo.query(
      `INSERT INTO "sessions" ("id", "user_id", "created_at", "expires_at", "last_active_at", "mfa", "metadata")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        record.id,
        record.userId,
        record.createdAt,
        record.expiresAt,
        record.lastActiveAt,
        record.mfa ? JSON.stringify(record.mfa) : null,
        record.metadata ? JSON.stringify(record.metadata) : null,
      ],
    );
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update(SessionEntity)
      .set({ lastActiveAt })
      .where('id = :id AND last_active_at < :lastActiveAt', { id, lastActiveAt })
      .execute();
  }

  async deleteSession(id: string): Promise<boolean> {
    const result = await this.repo.delete({ id });
    return (result.affected ?? 0) > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const entities = await this.repo.find({ where: { userId } });
    return entities.map(toRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.repo.delete({ userId });
  }
}
