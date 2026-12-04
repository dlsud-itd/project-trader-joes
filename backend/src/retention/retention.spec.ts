import { isRetentionOn, monthsBefore } from './retention.js';

describe('monthsBefore', () => {
  it('goes back whole calendar months', () => {
    expect(
      monthsBefore(new Date('2027-12-04T03:00:00Z'), 12).toISOString(),
    ).toBe('2026-12-04T03:00:00.000Z');
  });

  it('uses the last day when the month is shorter', () => {
    expect(
      monthsBefore(new Date('2028-02-29T00:00:00Z'), 12).toISOString(),
    ).toBe('2027-02-28T00:00:00.000Z');
    expect(
      monthsBefore(new Date('2027-03-31T00:00:00Z'), 1).toISOString(),
    ).toBe('2027-02-28T00:00:00.000Z');
  });
});

describe('isRetentionOn', () => {
  it('is on unless set to false', () => {
    expect(isRetentionOn(undefined)).toBe(true);
    expect(isRetentionOn('true')).toBe(true);
    expect(isRetentionOn(' FALSE ')).toBe(false);
  });
});
