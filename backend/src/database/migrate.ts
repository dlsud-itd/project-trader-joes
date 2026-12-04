import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { createPool } from './database.module.js';
import * as schema from './schema.js';
import { maySeedSampleAccounts, seedDatabase } from './seed.js';

/**
 * Applies pending SQL migrations from /drizzle. On an empty local database
 * (or with SEED_SAMPLE_ACCOUNTS=true) it also adds the sample accounts.
 * Runs before the server starts in production, where it never seeds.
 */
config();

const pool = createPool(process.env.DATABASE_URL ?? '');
const db = drizzle(pool, { schema });

try {
  await migrate(db, { migrationsFolder: resolve(process.cwd(), 'drizzle') });
  console.log('Migrations applied.');
  // Offers accepted before the Hired stage existed (migration 0018) move
  // there now. Not in the migration itself: Postgres won't use a new enum
  // value in the transaction that added it. Nothing matches after the
  // first run, since accepting now moves straight to Hired.
  await db.execute(
    sql`update applications set kanban_stage = 'Hired'
        where kanban_stage = 'Offer' and offer_response = 'accepted'`,
  );
  const url = process.env.DATABASE_URL ?? '';
  if (
    maySeedSampleAccounts(url, process.env.SEED_SAMPLE_ACCOUNTS) &&
    (await seedDatabase(db))
  ) {
    console.log('Seeded sample data.');
  }
} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
