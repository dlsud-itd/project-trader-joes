import { maySeedSampleAccounts } from './seed.js';

describe('maySeedSampleAccounts', () => {
  it('seeds a database on this computer', () => {
    expect(
      maySeedSampleAccounts(
        'postgres://u:p@localhost:5432/talentflow',
        undefined,
      ),
    ).toBe(true);
    expect(maySeedSampleAccounts('postgres://u:p@127.0.0.1/t', 'false')).toBe(
      true,
    );
  });

  it('never seeds a hosted database unless asked on purpose', () => {
    const neon = 'postgresql://u:p@ep-x-pooler.aws.neon.tech/neondb';
    expect(maySeedSampleAccounts(neon, undefined)).toBe(false);
    expect(maySeedSampleAccounts(neon, 'false')).toBe(false);
    expect(maySeedSampleAccounts(neon, 'true')).toBe(true);
    expect(maySeedSampleAccounts('', undefined)).toBe(false);
  });
});
