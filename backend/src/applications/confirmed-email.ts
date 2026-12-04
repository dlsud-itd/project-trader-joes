import { eq } from 'drizzle-orm';
import type { AuthUser } from '../common/types/auth-user.js';
import type { Database } from '../database/database.module.js';
import { users } from '../database/schema.js';

/**
 * The applicant's email, but only once they confirmed it. Applications are
 * matched on email, so an unconfirmed account (anyone can type any email)
 * must not see or answer the applications sent with it.
 */
export async function confirmedEmail(
  db: Database,
  applicant: AuthUser,
): Promise<string | null> {
  const account = await db.query.users.findFirst({
    where: eq(users.id, applicant.id),
    columns: { email: true, email_verified_at: true },
  });
  return account?.email_verified_at ? account.email : null;
}
