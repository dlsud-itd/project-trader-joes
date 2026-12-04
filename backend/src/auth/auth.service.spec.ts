import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { User } from '../database/schema.js';
import type { PublicUser, UsersService } from '../users/users.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { AccountStatusService } from '../users/account-status.js';
import { AuthService } from './auth.service.js';
import { LoginThrottle } from './login-throttle.js';

describe('AuthService', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  let storedUser: User;
  let users: Pick<
    UsersService,
    'findByEmail' | 'create' | 'findAuthById' | 'setPassword' | 'confirmEmail'
  >;
  let passwordReset: ReturnType<typeof vi.fn>;
  let emailConfirmation: ReturnType<typeof vi.fn>;
  let accountExists: ReturnType<typeof vi.fn>;
  let forget: ReturnType<typeof vi.fn>;
  let service: AuthService;

  beforeAll(async () => {
    storedUser = {
      id: 7,
      email: 'manager@talentflow.dev',
      password_hash: await bcrypt.hash('Manager123!', 4),
      first_name: 'Maria',
      last_name: 'Santos',
      role: 'manager',
      is_active: true,
      email_verified_at: new Date(),
      token_version: 0,
      created_at: new Date(),
      updated_at: new Date(),
    };
  });

  beforeEach(() => {
    users = {
      findByEmail: vi.fn(async (email: string) =>
        email === storedUser.email ? storedUser : undefined,
      ),
      create: vi.fn(
        async (input) => ({ id: 9, ...input }) as unknown as PublicUser,
      ),
      findAuthById: vi.fn(async (id: number) =>
        id === storedUser.id ? storedUser : undefined,
      ),
      setPassword: vi.fn(async (_id: number, password: string) => {
        storedUser = {
          ...storedUser,
          password_hash: await bcrypt.hash(password, 4),
          token_version: storedUser.token_version + 1,
        };
        return storedUser.token_version;
      }),
      confirmEmail: vi.fn(async () => undefined),
    };
    passwordReset = vi.fn().mockResolvedValue('sent');
    emailConfirmation = vi.fn().mockResolvedValue('sent');
    accountExists = vi.fn().mockResolvedValue('sent');
    forget = vi.fn();
    service = new AuthService(
      users as UsersService,
      jwt,
      new LoginThrottle(),
      {
        passwordReset,
        emailConfirmation,
        accountExists,
      } as unknown as NotificationsService,
      {
        getOrThrow: () => 'test-secret',
        get: (_key: string, fallback: unknown) => fallback,
      } as unknown as ConfigService,
      { forget } as unknown as AccountStatusService,
    );
  });

  it('returns a token and the user without the password hash', async () => {
    const result = await service.login({
      email: 'manager@talentflow.dev',
      password: 'Manager123!',
    });

    expect(result.user).toEqual({
      id: 7,
      email: 'manager@talentflow.dev',
      first_name: 'Maria',
      last_name: 'Santos',
      role: 'manager',
      email_verified_at: storedUser.email_verified_at,
    });
    expect(result.user).not.toHaveProperty('password_hash');

    const payload = await jwt.verifyAsync(result.token);
    expect(payload).toMatchObject({
      sub: 7,
      role: 'manager',
      tv: storedUser.token_version,
    });
  });

  it('rejects a wrong password', async () => {
    await expect(
      service.login({ email: 'manager@talentflow.dev', password: 'nope' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refuses a turned-off account, but only after the right password', async () => {
    storedUser.is_active = false;
    try {
      await expect(
        service.login({
          email: 'manager@talentflow.dev',
          password: 'Manager123!',
        }),
      ).rejects.toThrow('This account is turned off.');
      await expect(
        service.login({ email: 'manager@talentflow.dev', password: 'wrong1' }),
      ).rejects.toThrow('Invalid email or password');
    } finally {
      storedUser.is_active = true;
    }
  });

  it('only lets each sign-in page in its own kind of account', async () => {
    const asManager = {
      email: 'manager@talentflow.dev',
      password: 'Manager123!',
    };
    await expect(
      service.login({ ...asManager, portal: 'applicant' }),
    ).rejects.toThrow('This sign-in is for applicants.');
    await expect(
      service.login({ ...asManager, portal: 'staff' }),
    ).resolves.toHaveProperty('token');

    storedUser.role = 'applicant';
    try {
      await expect(
        service.login({ ...asManager, portal: 'staff' }),
      ).rejects.toThrow('This is the staff sign-in.');
      // A wrong password still gets the usual message, so nothing leaks.
      await expect(
        service.login({ ...asManager, password: 'wrong1', portal: 'staff' }),
      ).rejects.toThrow('Invalid email or password');
    } finally {
      storedUser.role = 'manager';
    }
  });

  it('rejects an unknown email with the same message', async () => {
    await expect(
      service.login({
        email: 'nobody@talentflow.dev',
        password: 'Manager123!',
      }),
    ).rejects.toThrow('Invalid email or password');
  });

  it('registers applicants with the applicant role only', async () => {
    await service.registerApplicant({
      email: 'ana@example.com',
      password: 'Password123',
      first_name: 'Ana',
      last_name: 'Cruz',
      accepted_privacy: true,
    });

    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'applicant' }),
    );
    // And emails them a link to confirm the address.
    expect(emailConfirmation).toHaveBeenCalledTimes(1);
  });

  it('answers sign-up the same for a used email, and tells the owner', async () => {
    const signUp = () =>
      service.registerApplicant({
        email: storedUser.email,
        password: 'Password123',
        first_name: 'Not',
        last_name: 'Them',
        accepted_privacy: true,
      });
    await expect(signUp()).resolves.toBeUndefined();
    expect(users.create).not.toHaveBeenCalled();
    expect(emailConfirmation).not.toHaveBeenCalled();
    expect(accountExists).toHaveBeenCalledWith(storedUser);

    // A few notes at most, then it goes quiet but still answers the same.
    for (let i = 0; i < 10; i++)
      await expect(signUp()).resolves.toBeUndefined();
    expect(accountExists.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('ends staff sign-ins sooner than applicant ones', async () => {
    const lifetime = async (token: string) => {
      const { iat, exp } = await jwt.verifyAsync<{ iat: number; exp: number }>(
        token,
      );
      return (exp - iat) / 3600;
    };
    const staff = await service.login({
      email: storedUser.email,
      password: 'Manager123!',
    });
    expect(await lifetime(staff.token)).toBe(8);

    storedUser.role = 'applicant';
    try {
      const applicant = await service.login({
        email: storedUser.email,
        password: 'Manager123!',
      });
      // No expiry set in this test's JwtService, so none is added.
      expect(applicant.token).not.toBe(staff.token);
      expect(
        (await jwt.verifyAsync<{ exp?: number }>(applicant.token)).exp,
      ).toBeUndefined();
    } finally {
      storedUser.role = 'manager';
    }
  });

  describe('password reset', () => {
    const tokenSent = (): string => passwordReset.mock.calls[0][1] as string;

    it('emails a link only when the account exists', async () => {
      await service.forgotPassword('nobody@talentflow.dev');
      expect(passwordReset).not.toHaveBeenCalled();
      await service.forgotPassword('manager@talentflow.dev');
      expect(passwordReset).toHaveBeenCalledTimes(1);
    });

    it('sets the new password, and the link works only once', async () => {
      await service.forgotPassword('manager@talentflow.dev');
      const token = tokenSent();
      await service.resetPassword({ token, password: 'NewPass123' });
      expect(await bcrypt.compare('NewPass123', storedUser.password_hash)).toBe(
        true,
      );
      // Signs out every device, and the inbox is proven to be theirs.
      expect(users.setPassword).toHaveBeenCalledWith(7, 'NewPass123', {
        confirmEmail: true,
      });
      expect(forget).toHaveBeenCalledWith(7);
      await expect(
        service.resetPassword({ token, password: 'Another123' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('says what was limited when links are asked for too often', async () => {
      for (let i = 0; i < 5; i++) {
        await service.forgotPassword('nobody@talentflow.dev', '203.0.113.5');
      }
      await expect(
        service.forgotPassword('nobody@talentflow.dev', '203.0.113.5'),
      ).rejects.toThrow('Too many reset link requests.');
    });

    it('a reset link is not a sign-in token', async () => {
      await service.forgotPassword('manager@talentflow.dev');
      await expect(jwt.verifyAsync(tokenSent())).rejects.toThrow();
    });

    it('rejects a sign-in token used as a reset link', async () => {
      const { token } = await service.login({
        email: storedUser.email,
        password: 'NewPass123',
      });
      await expect(
        service.resetPassword({ token, password: 'Another123' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('change password', () => {
    const me = {
      id: 7,
      email: 'manager@talentflow.dev',
      role: 'manager',
    } as const;

    it('needs the current password', async () => {
      await expect(
        service.changePassword(me, {
          current_password: 'wrong-one1',
          new_password: 'Changed123',
        }),
      ).rejects.toThrow('Your current password is wrong.');
    });

    it('pauses after 5 wrong current passwords', async () => {
      const wrong = () =>
        service.changePassword(me, {
          current_password: 'wrong-one1',
          new_password: 'Changed123',
        });
      for (let i = 0; i < 5; i++) {
        await expect(wrong()).rejects.toThrow(
          'Your current password is wrong.',
        );
      }
      await expect(wrong()).rejects.toThrow('Too many wrong passwords.');
      expect(users.setPassword).not.toHaveBeenCalled();
    });

    it('saves the new one, and gives this device a fresh token', async () => {
      const before = storedUser.token_version;
      const { token } = await service.changePassword(me, {
        current_password: 'NewPass123',
        new_password: 'Changed123',
      });
      expect(await bcrypt.compare('Changed123', storedUser.password_hash)).toBe(
        true,
      );
      expect(storedUser.token_version).toBe(before + 1);
      expect(await jwt.verifyAsync(token)).toMatchObject({ tv: before + 1 });
      expect(forget).toHaveBeenCalledWith(7);
    });
  });

  describe('confirm email', () => {
    const linkFor = async (user: { id: number; email: string }) => {
      await service.sendConfirmation({ ...user, first_name: 'Maria' });
      return emailConfirmation.mock.calls.at(-1)![1] as string;
    };

    it('confirms the email from the emailed link', async () => {
      await service.confirmEmail(await linkFor(storedUser));
      expect(users.confirmEmail).toHaveBeenCalledWith(7);
    });

    it('refuses a link for an email the account no longer has', async () => {
      const link = await linkFor({ id: 7, email: 'old@talentflow.dev' });
      await expect(service.confirmEmail(link)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('refuses a sign-in token, and a confirm link is not a sign-in token', async () => {
      const { token } = await service.login({
        email: storedUser.email,
        password: 'Changed123',
      });
      await expect(service.confirmEmail(token)).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        jwt.verifyAsync(await linkFor(storedUser)),
      ).rejects.toThrow();
    });

    it('resends only to unconfirmed accounts', async () => {
      const me = { id: 7, email: storedUser.email, role: 'manager' } as const;
      expect(await service.resendConfirmation(me)).toBe(
        'Your email is already confirmed.',
      );
      expect(emailConfirmation).not.toHaveBeenCalled();
      storedUser = { ...storedUser, email_verified_at: null };
      expect(await service.resendConfirmation(me)).toContain('We sent');
      expect(emailConfirmation).toHaveBeenCalledTimes(1);
    });
  });
});
