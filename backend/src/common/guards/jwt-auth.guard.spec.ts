import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type {
  AccountStatus,
  AccountStatusService,
} from '../../users/account-status.js';
import type { AuthUser, JwtPayload } from '../types/auth-user.js';
import { JwtAuthGuard, SignOutReason } from './jwt-auth.guard.js';

const TEST_SECRET = 'test-secret';
const WRONG_SECRET = 'wrong-secret';

type MockRequest = {
  headers: { authorization?: string };
  user?: AuthUser;
};

describe('JwtAuthGuard', () => {
  const jwt = new JwtService({ secret: TEST_SECRET });
  const reflector = new Reflector();
  /** What the database says about the account; changed per test. */
  let account: AccountStatus | null = {
    email: 'a@b.com',
    role: 'recruiter',
    is_active: true,
    token_version: 0,
  };
  const accounts = {
    get: async () => account,
  } as unknown as AccountStatusService;
  const guard = new JwtAuthGuard(jwt, reflector, accounts);

  const recruiter: JwtPayload = {
    sub: 5,
    email: 'a@b.com',
    role: 'recruiter',
  };

  function contextFor(authorization?: string) {
    const request: MockRequest = { headers: { authorization } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => () => undefined,
      getClass: () => class {},
    } as unknown as ExecutionContext;
    return { context, request };
  }

  /** Makes the guard treat the route as @Public() (true) or private (false). */
  const markPublic = (isPublic: boolean) =>
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(isPublic);

  afterEach(() => {
    vi.restoreAllMocks();
    account = {
      email: 'a@b.com',
      role: 'recruiter',
      is_active: true,
      token_version: 0,
    };
  });

  it('lets a public route through with no token', async () => {
    markPublic(true);
    const { context, request } = contextFor();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('rejects a private route with no token', async () => {
    markPublic(false);
    const { context } = contextFor();

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('accepts a valid token and attaches the user', async () => {
    markPublic(false);
    const token = await jwt.signAsync(recruiter);
    const { context, request } = contextFor(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: recruiter.sub,
      email: recruiter.email,
      role: recruiter.role,
    });
  });

  it('rejects a fake token', async () => {
    markPublic(false);
    const forged = await new JwtService({ secret: WRONG_SECRET }).signAsync({
      sub: 1,
      email: 'evil@b.com',
      role: 'manager',
    });
    const { context, request } = contextFor(`Bearer ${forged}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(request.user).toBeUndefined();
  });

  it('signs out a turned-off account', async () => {
    markPublic(false);
    account = {
      email: 'a@b.com',
      role: 'recruiter',
      is_active: false,
      token_version: 0,
    };
    const token = await jwt.signAsync(recruiter);
    const { context, request } = contextFor(`Bearer ${token}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      'This account is turned off.',
    );
    expect(request.user).toBeUndefined();
  });

  it('uses the current role, not the one in the token', async () => {
    markPublic(false);
    account = {
      email: 'a@b.com',
      role: 'manager',
      is_active: true,
      token_version: 0,
    };
    const token = await jwt.signAsync(recruiter);
    const { context, request } = contextFor(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user?.role).toBe('manager');
  });

  it('uses the current email, not the one in the token', async () => {
    markPublic(false);
    account = {
      email: 'new@b.com',
      role: 'recruiter',
      is_active: true,
      token_version: 0,
    };
    const token = await jwt.signAsync(recruiter);
    const { context, request } = contextFor(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user?.email).toBe('new@b.com');
  });

  /** The `reason` the API sends with the 401, for the app's sign-out note. */
  const reasonFor = async (token: string) => {
    markPublic(false);
    const { context } = contextFor(`Bearer ${token}`);
    const err = await guard.canActivate(context).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnauthorizedException);
    return ((err as UnauthorizedException).getResponse() as { reason: string })
      .reason;
  };

  it('says why it signed someone out', async () => {
    const expired = await jwt.signAsync(recruiter, { expiresIn: -10 });
    expect(await reasonFor(expired)).toBe(SignOutReason.EXPIRED);

    const token = await jwt.signAsync(recruiter);
    account = { ...account!, is_active: false };
    expect(await reasonFor(token)).toBe(SignOutReason.TURNED_OFF);

    account = { ...account, is_active: true, token_version: 1 };
    expect(await reasonFor(token)).toBe(SignOutReason.PASSWORD_CHANGED);
  });

  it('signs out tokens made before the last password change', async () => {
    markPublic(false);
    account = {
      email: 'a@b.com',
      role: 'recruiter',
      is_active: true,
      token_version: 1,
    };
    // An older token: no version, so it counts as 0.
    const token = await jwt.signAsync(recruiter);
    const { context, request } = contextFor(`Bearer ${token}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      'Your password was changed.',
    );
    expect(request.user).toBeUndefined();
  });

  it('accepts a token made with the current version', async () => {
    markPublic(false);
    account = {
      email: 'a@b.com',
      role: 'recruiter',
      is_active: true,
      token_version: 2,
    };
    const token = await jwt.signAsync({ ...recruiter, tv: 2 });
    const { context } = contextFor(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });
});
