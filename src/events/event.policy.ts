import { Policy } from '@nestjs/authorization';
import type { AuthUser } from '../auth/auth.types.js';
import { UserRole } from '../common/enums.js';

@Policy()
export class EventPolicy {
  before(user: AuthUser | null): boolean | undefined {
    return user?.role === UserRole.ADMIN ? true : undefined;
  }

  ingest(user: AuthUser | null): boolean {
    return user !== null;
  }

  view(user: AuthUser | null): boolean {
    return user?.role === UserRole.ADMIN;
  }
}
