import { pickTestDatabase } from './test-database.js';

const LIVE =
  'postgresql://u:p@ep-cool-1234-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

describe('pickTestDatabase', () => {
  it('refuses to run without a test database', () => {
    expect(() => pickTestDatabase(undefined, LIVE)).toThrow(
      'TEST_DATABASE_URL is not set',
    );
  });

  it('refuses the live database, even through the other Neon host', () => {
    const direct = LIVE.replace('-pooler', '');
    expect(() => pickTestDatabase(direct, LIVE)).toThrow('same database');
  });

  it('uses a separate database', () => {
    const branch = LIVE.replace('ep-cool-1234', 'ep-test-9999');
    expect(pickTestDatabase(branch, LIVE)).toBe(branch);
    const local = 'postgres://postgres:postgres@localhost:5432/talentflow_test';
    expect(pickTestDatabase(local, LIVE)).toBe(local);
  });
});
