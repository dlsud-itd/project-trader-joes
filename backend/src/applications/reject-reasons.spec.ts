import { moveDetail, REASON_PATTERN } from './reject-reasons.js';

describe('moveDetail', () => {
  it('writes the reason, or nothing', () => {
    expect(moveDetail('Position filled')).toBe('Reason: Position filled.');
    expect(moveDetail(null)).toBeNull();
  });

  it('can be read back with the dashboard pattern', () => {
    const detail = moveDetail('Did not show up')!;
    expect(new RegExp(REASON_PATTERN).exec(detail)?.[1]).toBe(
      'Did not show up',
    );
  });
});
