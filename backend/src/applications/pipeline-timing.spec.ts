import type { RequirementMatch } from '../database/schema.js';
import { isScoreOutdated } from './pipeline-timing.js';

const scored = (...requirements: string[]) => ({
  status: 'completed' as const,
  requirement_matches: requirements.map(
    (requirement) => ({ requirement }) as RequirementMatch,
  ),
});

describe('isScoreOutdated', () => {
  it('is false while the requirements are the same', () => {
    expect(isScoreOutdated(scored('Angular', 'SQL'), 'Angular\n SQL \n')).toBe(
      false,
    );
  });

  it('is true once a requirement is added, removed, or reworded', () => {
    expect(isScoreOutdated(scored('Angular'), 'Angular\nSQL')).toBe(true);
    expect(isScoreOutdated(scored('Angular', 'SQL'), 'Angular')).toBe(true);
    expect(isScoreOutdated(scored('Angular'), 'React')).toBe(true);
  });

  it('is false with no finished score', () => {
    expect(isScoreOutdated(null, 'Angular')).toBe(false);
    expect(
      isScoreOutdated(
        { status: 'failed', requirement_matches: null },
        'Angular',
      ),
    ).toBe(false);
  });
});
