import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PasswordHasher, SignInService } from '@nestjs/authentication';
import { UsersRepository } from '../users/users.repository.js';
import type { AuthUser } from './auth.types.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly signInService: SignInService,
  ) {}

  async register(input: RegisterInput): Promise<AuthUser> {
    const passwordHash = await this.hasher.hash(input.password);
    const user = await this.users.createUser({
      name: input.name,
      email: input.email,
      passwordHash,
    });
    await this.signInService.signIn(user.id, { method: 'password' });
    return user;
  }

  async login(input: LoginInput): Promise<AuthUser> {
    const user = await this.users.findByEmailWithPassword(input.email);
    const valid = await this.hasher.verify(input.password, user?.passwordHash);
    if (!valid || !user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (this.hasher.needsRehash(user.passwordHash)) {
      await this.users.updatePasswordHash(user.id, await this.hasher.hash(input.password));
    }
    await this.signInService.signIn(user.id, { method: 'password' });
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  async logout(): Promise<void> {
    await this.signInService.signOut();
  }
}
