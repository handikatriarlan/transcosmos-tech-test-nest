import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth.types.js';
import { UserRole } from '../common/enums.js';
import { User } from '../database/entities/user.entity.js';

function toAuthUser(user: Pick<User, 'id' | 'name' | 'email' | 'role'>): AuthUser {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

@Injectable()
export class UsersRepository {
  constructor(@InjectRepository(User) private readonly repo: Repository<User>) {}

  async findById(id: string): Promise<AuthUser | null> {
    const user = await this.repo
      .createQueryBuilder('user')
      .select(['user.id', 'user.name', 'user.email', 'user.role'])
      .where('user.id = :id', { id })
      .getOne();
    return user ? toAuthUser(user) : null;
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.repo.findOne({ where: { email: email.toLowerCase() } });
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role?: UserRole;
  }): Promise<AuthUser> {
    try {
      const user = this.repo.create({
        name: input.name,
        email: input.email.toLowerCase(),
        passwordHash: input.passwordHash,
        role: input.role ?? UserRole.MEMBER,
      });
      const saved = await this.repo.save(user);
      return toAuthUser(saved);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === '23505'
      ) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.repo.update({ id }, { passwordHash });
  }

  async listPublic(): Promise<AuthUser[]> {
    const users = await this.repo.find({
      select: { id: true, name: true, email: true, role: true },
      order: { name: 'ASC' },
    });
    return users.map(toAuthUser);
  }
}
