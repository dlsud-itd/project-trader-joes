import { HttpException, HttpStatus } from '@nestjs/common';
import { LoginThrottle, loginKey } from './login-throttle.js';

const MINUTE_MS = 60_000;
const KEY = loginKey('203.0.113.5', 'Ana@Example.com');

describe('LoginThrottle', () => {
  let throttle: LoginThrottle;

  const failTimes = (n: number, key = KEY) => {
    for (let i = 0; i < n; i++) throttle.recordFailure(key);
  };
  const statusOf = (key = KEY): number | null => {
    try {
      throttle.assertAllowed(key);
      return null;
    } catch (err) {
      return (err as HttpException).getStatus();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    throttle = new LoginThrottle();
  });

  afterEach(() => vi.useRealTimers());

  it('builds one key per address and email, ignoring case', () => {
    expect(KEY).toBe('203.0.113.5|ana@example.com');
    expect(loginKey(undefined, 'a@b.co')).toBe('unknown|a@b.co');
  });

  it('allows four wrong passwords, then pauses sign-in (429)', () => {
    failTimes(4);
    expect(statusOf()).toBeNull();

    throttle.recordFailure(KEY);
    expect(statusOf()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(() => throttle.assertAllowed(KEY)).toThrow(
      'Too many sign-in attempts. Try again in 15 minutes.',
    );
  });

  it('only pauses that email from that address', () => {
    failTimes(5);
    expect(statusOf(loginKey('203.0.113.5', 'juan@example.com'))).toBeNull();
    expect(statusOf(loginKey('198.51.100.7', 'ana@example.com'))).toBeNull();
  });

  it('lets sign-in through again after 15 minutes', () => {
    failTimes(5);
    vi.advanceTimersByTime(15 * MINUTE_MS);
    expect(statusOf()).toBeNull();
    // The old failures no longer count.
    throttle.recordFailure(KEY);
    expect(statusOf()).toBeNull();
  });

  it('starts counting again after a correct password', () => {
    failTimes(4);
    throttle.recordSuccess(KEY);
    failTimes(4);
    expect(statusOf()).toBeNull();
  });

  it('forgets failures older than the 15-minute window', () => {
    failTimes(4);
    vi.advanceTimersByTime(16 * MINUTE_MS);
    throttle.recordFailure(KEY);
    expect(statusOf()).toBeNull();
  });
});
