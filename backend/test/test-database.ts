/**
 * Keeps the e2e tests off the live database. They create and delete
 * applicants, postings and accounts, so they must run against a database of
 * their own (e.g. a Neon branch), set as TEST_DATABASE_URL.
 */

/** Host and database name, ignoring Neon's "-pooler" host suffix. */
function databaseOf(url: string): string {
  const { hostname, pathname } = new URL(url);
  return `${hostname.replace('-pooler.', '.').toLowerCase()}${pathname}`;
}

/**
 * The database the e2e tests should use, or an error saying why they must
 * not run. `liveUrl` is the app's own DATABASE_URL.
 */
export function pickTestDatabase(
  testUrl: string | undefined,
  liveUrl: string | undefined,
): string {
  if (!testUrl?.trim()) {
    throw new Error(
      'TEST_DATABASE_URL is not set. The e2e tests add and delete data, ' +
        'so they need a database of their own (e.g. a Neon branch). Set ' +
        'TEST_DATABASE_URL in backend/.env, run ' +
        '`DATABASE_URL=<that url> SEED_SAMPLE_ACCOUNTS=true npm run db:migrate` ' +
        'once (the tests sign in with the sample accounts), then run them.',
    );
  }
  if (liveUrl?.trim() && databaseOf(testUrl) === databaseOf(liveUrl)) {
    throw new Error(
      'TEST_DATABASE_URL points at the same database as DATABASE_URL. ' +
        'The e2e tests would change real data, so they will not run.',
    );
  }
  return testUrl.trim();
}
