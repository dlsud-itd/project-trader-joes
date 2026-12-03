import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { User } from '../database/schema.js';
import type { PublicUser, UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import { LoginThrottle } from './login-throttle.js';

describe('AuthService', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  let storedUser: User;
  let users: Pick<UsersService, 'findByEmail' | 'create'>;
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
    };
    service = new AuthService(users as UsersService, jwt, new LoginThrottle());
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
    });
    expect(result.user).not.toHaveProperty('password_hash');

    const payload = await jwt.verifyAsync(result.token);
    expect(payload).toMatchObject({ sub: 7, role: 'manager' });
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
    });

    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'applicant' }),
    );
  });
});
