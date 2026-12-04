import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

const MINUTE_MS = 60_000;
/** Wrong passwords allowed for one email from one address... */
const MAX_FAILURES = 5;
/** ...within this long, before sign-in is paused. */
const WINDOW_MS = 15 * MINUTE_MS;
/** How long sign-in stays paused after too many wrong passwords. */
const LOCK_MS = 15 * MINUTE_MS;
/** Above this many tracked keys, old ones are cleared out. */
const MAX_TRACKED = 10_000;

type Attempts = {
  failures: number;
  windowStart: number;
  /** 0 when not locked. */
  lockedUntil: number;
};

/** One email from one IP address, e.g. "203.0.113.5|ana@example.com". */
export function loginKey(ip: string | undefined, email: string): string {
  return `${ip ?? 'unknown'}|${email.trim().toLowerCase()}`;
}

/**
 * Slows down password guessing (security audit, Sprint 7): after 5 wrong
 * passwords for the same email from the same address within 15 minutes,
 * sign-in answers 429 for 15 minutes. Other addresses can still sign in to
 * that account, so this can't be used to lock someone out everywhere.
 * Kept in memory, so it resets when the API restarts; that is enough for
 * the single Render instance without adding a package.
 */
@Injectable()
export class LoginThrottle {
  private readonly attempts = new Map<string, Attempts>();

  /** Throws 429 while this key is paused. */
  assertAllowed(key: string, what = 'sign-in attempts'): void {
    const now = Date.now();
    const lockedUntil = this.attempts.get(key)?.lockedUntil ?? 0;
    if (lockedUntil <= now) return;
    const minutes = Math.ceil((lockedUntil - now) / MINUTE_MS);
    const unit = minutes === 1 ? 'minute' : 'minutes';
    throw new HttpException(
      `Too many ${what}. Try again in ${minutes} ${unit}.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const entry = this.attempts.get(key);
    // A pause that has ended also starts a fresh count.
    const hasLockEnded = !!entry?.lockedUntil && entry.lockedUntil <= now;
    const isNewWindow =
      !entry || hasLockEnded || now - entry.windowStart > WINDOW_MS;
    const failures = isNewWindow ? 1 : entry.failures + 1;
    this.forgetOld(now);
    this.attempts.set(key, {
      failures,
      windowStart: isNewWindow ? now : entry.windowStart,
      lockedUntil: failures >= MAX_FAILURES ? now + LOCK_MS : 0,
    });
  }

  /** A correct password starts the count again. */
  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }

  /** Keeps memory bounded by dropping keys that no longer matter. */
  private forgetOld(now: number): void {
    if (this.attempts.size < MAX_TRACKED) return;
    for (const [key, entry] of this.attempts) {
      const isStale = now - entry.windowStart > WINDOW_MS;
      if (isStale && entry.lockedUntil <= now) this.attempts.delete(key);
    }
  }
}
