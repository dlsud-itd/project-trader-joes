import bcrypt from 'bcryptjs';
import { count } from 'drizzle-orm';
import { pathToFileURL } from 'node:url';
import type { Database } from './database.module.js';
import { SALT_ROUNDS } from '../users/users.constants.js';
import { users } from './schema.js';

/**
 * Whether the sample accounts may be added to this database. Their
 * passwords are in the public README, so only a database on this computer
 * gets them, or one where SEED_SAMPLE_ACCOUNTS=true was set on purpose (e.g.
 * a test database for the e2e tests). Never the live one.
 */
export function maySeedSampleAccounts(
  databaseUrl: string,
  flag: string | undefined,
): boolean {
  if (flag?.trim().toLowerCase() === 'true') return true;
  try {
    const host = new URL(databaseUrl).hostname;
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host);
  } catch {
    return false;
  }
}

/** The sample accounts listed in the root README, with hashed passwords. */
async function sampleAccounts(): Promise<(typeof users.$inferInsert)[]> {
  return [
    {
      email: 'manager@talentflow.dev',
      password_hash: await bcrypt.hash('Manager123!', SALT_ROUNDS),
      first_name: 'Maria',
      last_name: 'Santos',
      role: 'manager',
    },
    {
      email: 'recruiter@talentflow.dev',
      password_hash: await bcrypt.hash('Recruiter123!', SALT_ROUNDS),
      first_name: 'Juan',
      last_name: 'Reyes',
      role: 'recruiter',
    },
    {
      email: 'applicant@talentflow.dev',
      password_hash: await bcrypt.hash('Applicant123!', SALT_ROUNDS),
      first_name: 'Ana',
      last_name: 'Cruz',
      role: 'applicant',
    },
  ];
}

/**
 * Inserts the sample accounts when the database is empty. Runs on every
 * API start, so it does nothing once any user exists; that keeps it from
 * bringing back sample accounts the team removed on purpose.
 */
export async function seedDatabase(db: Database): Promise<boolean> {
  const [{ total }] = await db.select({ total: count() }).from(users);
  if (total > 0) return false;
  await db.insert(users).values(await sampleAccounts());
  return true;
}

/**
 * Adds any sample account that is missing, e.g. one added to the list after
 * the database was first seeded. Existing accounts are left as they are.
 * Only `npm run db:seed` calls this. Returns how many were added.
 */
export async function addMissingSampleAccounts(db: Database): Promise<number> {
  const added = await db
    .insert(users)
    .values(await sampleAccounts())
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  return added.length;
}

/* Allows `npm run db:seed` to run this file directly. */
const isRunDirectly =
  !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isRunDirectly) {
  const { config } = await import('dotenv');
  config();
  const { createPool } = await import('./database.module.js');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const schema = await import('./schema.js');
  const url = process.env.DATABASE_URL ?? '';
  if (!maySeedSampleAccounts(url, process.env.SEED_SAMPLE_ACCOUNTS)) {
    console.error(
      'Not adding sample accounts: this is not a local database. Their ' +
        'passwords are public. Set SEED_SAMPLE_ACCOUNTS=true only for a test database.',
    );
    process.exitCode = 1;
  } else {
    const pool = createPool(url);
    const added = await addMissingSampleAccounts(drizzle(pool, { schema }));
    console.log(
      added
        ? `Added ${added} missing sample account(s).`
        : 'Every sample account is already there.',
    );
    await pool.end();
  }
}
