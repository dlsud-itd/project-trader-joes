import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import { pickTestDatabase } from './test-database.js';

// Runs before every e2e file, before the tests load .env themselves.
// dotenv never overwrites a variable that is already set, so the app the
// tests start uses the test database, not the one in .env.
const fileEnv = existsSync('.env') ? parse(readFileSync('.env')) : {};
process.env.DATABASE_URL = pickTestDatabase(
  process.env.TEST_DATABASE_URL ?? fileEnv.TEST_DATABASE_URL,
  fileEnv.DATABASE_URL ?? process.env.DATABASE_URL,
);
