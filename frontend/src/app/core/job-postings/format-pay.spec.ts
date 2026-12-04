import { formatPay } from './job-postings.models';

describe('formatPay', () => {
  it('shows a range, one end, or the same amount once', () => {
    expect(formatPay(25000, 35000)).toBe('₱25,000 – ₱35,000 a month');
    expect(formatPay(25000, null)).toBe('From ₱25,000 a month');
    expect(formatPay(null, 35000)).toBe('Up to ₱35,000 a month');
    expect(formatPay(30000, 30000)).toBe('₱30,000 a month');
  });

  it('gives null when the posting has no pay', () => {
    expect(formatPay(null, null)).toBeNull();
    expect(formatPay(undefined, undefined)).toBeNull();
  });

  it('treats 0 as a real amount', () => {
    expect(formatPay(0, 5000)).toBe('₱0 – ₱5,000 a month');
  });
});
