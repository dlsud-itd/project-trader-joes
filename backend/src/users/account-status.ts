import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';
import { type UserRole, users } from '../database/schema.js';

/** How long a looked-up account stays cached before it is read again. */
const CACHE_MS = 30_000;

export type AccountStatus = {
  /** The current email; a manager may have changed it since sign-in. */
  email: string;
  role: UserRole;
  is_active: boolean;
  token_version: number;
};

/**
 * Whether a signed-in account is still on, and its current role. Tokens last
 * a day, so the auth guard checks this on every request: a turned-off
 * account is signed out, and a role change applies, within 30 seconds.
 * Edits on the Team page clear the cached entry so they apply at once.
 */
@Injectable()
export class AccountStatusService {
  private readonly cache = new Map<
    number,
    { status: AccountStatus | null; at: number }
  >();

  constructor(@Inject(DB) private readonly db: Database) {}

  /** Null when the account no longer exists. */
  async get(userId: number): Promise<AccountStatus | null> {
    const hit = this.cache.get(userId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.status;

    const row = await this.db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: {
        email: true,
        role: true,
        is_active: true,
        token_version: true,
      },
    });
    const status = row ?? null;
    this.cache.set(userId, { status, at: Date.now() });
    return status;
  }

  forget(userId: number): void {
    this.cache.delete(userId);
  }
}
