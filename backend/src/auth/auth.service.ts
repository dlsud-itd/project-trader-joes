import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { ACCOUNT_OFF_MESSAGE } from '../common/guards/jwt-auth.guard.js';
import type { AuthUser, JwtPayload } from '../common/types/auth-user.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AccountStatusService } from '../users/account-status.js';
import { UsersService, type PublicUser } from '../users/users.service.js';
import type { LoginDto } from './dto/login.dto.js';
import { LoginThrottle, loginKey } from './login-throttle.js';
import type { RegisterApplicantDto } from './dto/register-applicant.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import { STAFF_ROLES, type User } from '../database/schema.js';

/** How long a reset link works. */
export const RESET_LINK_MINUTES = 30;

/** How long the link in a "confirm your email" email works. */
export const CONFIRM_LINK_DAYS = 3;

export const CONFIRM_MESSAGES = {
  confirmed: 'Email confirmed. You can apply for roles now.',
  badLink:
    'This confirmation link has expired or is not valid. Sign in and ask for a new one.',
  sent: 'We sent a new confirmation link. Check your inbox and spam folder.',
  alreadyConfirmed: 'Your email is already confirmed.',
} as const;

export const PASSWORD_MESSAGES = {
  resetSent:
    'If that email has a TalentFlow account, we sent it a link to reset the password. Check your inbox and spam folder.',
  resetBadLink:
    'This reset link has expired or was already used. Ask for a new one.',
  wrongCurrent: 'Your current password is wrong.',
  sameAsCurrent: 'Pick a password different from your current one.',
} as const;

type ResetPayload = { sub: number; purpose: 'reset' };
type ConfirmPayload = { sub: number; email: string; purpose: 'confirm' };

export type LoginResult = {
  token: string;
  user: Pick<
    PublicUser,
    'id' | 'email' | 'first_name' | 'last_name' | 'role' | 'email_verified_at'
  >;
};

/** Shown when an account signs in on the other kind of sign-in page. */
export const WRONG_PORTAL_MESSAGES = {
  staff: 'This is the staff sign-in. Applicants sign in on the careers site.',
  applicant: 'This sign-in is for applicants. Staff use the staff sign-in.',
} as const;

/** How long a staff sign-in lasts: one working day. Applicants keep JWT_EXPIRES_IN. */
export const STAFF_SESSION = '8h';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly throttle: LoginThrottle,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly accounts: AccountStatusService,
  ) {}

  /**
   * Emails a reset link if the email has an active account. Always answers
   * the same way, so it can't be used to find out who has an account.
   * Limited per email and address like sign-in, so it can't spam inboxes.
   */
  async forgotPassword(email: string, ip?: string): Promise<void> {
    const key = `reset|${loginKey(ip, email)}`;
    this.throttle.assertAllowed(key, 'reset link requests');
    this.throttle.recordFailure(key);
    const user = await this.users.findByEmail(email);
    if (!user || !user.is_active) return;
    const token = await this.jwt.signAsync(
      { sub: user.id, purpose: 'reset' } satisfies ResetPayload,
      {
        secret: this.resetSecret(user.password_hash),
        expiresIn: `${RESET_LINK_MINUTES}m`,
      },
    );
    await this.notifications.passwordReset(user, token, RESET_LINK_MINUTES);
  }

  /**
   * Sets a new password from a reset link. The link is signed with the old
   * password's hash, so it stops working once the password changes: it
   * works once, without storing anything.
   */
  async resetPassword({ token, password }: ResetPasswordDto): Promise<void> {
    const bad = () => new BadRequestException(PASSWORD_MESSAGES.resetBadLink);
    const claimed = this.jwt.decode<Partial<ResetPayload> | null>(token);
    if (!claimed || claimed.purpose !== 'reset' || !claimed.sub) throw bad();
    const user = await this.users.findAuthById(Number(claimed.sub));
    if (!user || !user.is_active) throw bad();
    try {
      await this.jwt.verifyAsync<ResetPayload>(token, {
        secret: this.resetSecret(user.password_hash),
      });
    } catch {
      throw bad();
    }
    // Signs out every device; the person signs in with the new password.
    await this.users.setPassword(user.id, password, { confirmEmail: true });
    this.accounts.forget(user.id);
  }

  /**
   * A signed-in user changes their own password. Every other device is
   * signed out; this one gets a fresh token so it stays signed in.
   */
  async changePassword(
    user: AuthUser,
    { current_password, new_password }: ChangePasswordDto,
  ): Promise<{ token: string }> {
    // Someone holding a signed-in device could otherwise guess the current
    // password forever, then change it and lock the owner out.
    const key = `change|${user.id}`;
    this.throttle.assertAllowed(key, 'wrong passwords');
    const row = await this.users.findAuthById(user.id);
    if (!row) throw new UnauthorizedException();
    if (!(await bcrypt.compare(current_password, row.password_hash))) {
      this.throttle.recordFailure(key);
      throw new BadRequestException(PASSWORD_MESSAGES.wrongCurrent);
    }
    this.throttle.recordSuccess(key);
    if (current_password === new_password) {
      throw new BadRequestException(PASSWORD_MESSAGES.sameAsCurrent);
    }
    const version = await this.users.setPassword(row.id, new_password);
    this.accounts.forget(row.id);
    return { token: await this.tokenFor({ ...row, token_version: version }) };
  }

  /** Emails a new applicant the link that confirms their email. */
  async sendConfirmation(user: {
    id: number;
    email: string;
    first_name: string;
  }): Promise<void> {
    const token = await this.jwt.signAsync(
      {
        sub: user.id,
        email: user.email,
        purpose: 'confirm',
      } satisfies ConfirmPayload,
      { secret: this.confirmSecret(), expiresIn: `${CONFIRM_LINK_DAYS}d` },
    );
    await this.notifications.emailConfirmation(user, token, CONFIRM_LINK_DAYS);
  }

  /**
   * Marks the email confirmed from the emailed link. The link names the
   * email it was sent to, so it stops working if the account's email
   * changes. Clicking it twice is fine.
   */
  async confirmEmail(token: string): Promise<void> {
    let payload: ConfirmPayload;
    try {
      payload = await this.jwt.verifyAsync<ConfirmPayload>(token, {
        secret: this.confirmSecret(),
      });
    } catch {
      throw new BadRequestException(CONFIRM_MESSAGES.badLink);
    }
    const user = await this.users.findAuthById(Number(payload.sub));
    if (
      payload.purpose !== 'confirm' ||
      !user ||
      user.email !== payload.email
    ) {
      throw new BadRequestException(CONFIRM_MESSAGES.badLink);
    }
    await this.users.confirmEmail(user.id);
  }

  /**
   * Sends the confirmation link again, for a signed-in applicant who lost
   * it. Limited like sign-in, so it can't be used to flood an inbox.
   */
  async resendConfirmation(authUser: AuthUser): Promise<string> {
    const user = await this.users.findAuthById(authUser.id);
    if (!user) throw new UnauthorizedException();
    if (user.email_verified_at) return CONFIRM_MESSAGES.alreadyConfirmed;
    const key = `confirm|${user.id}`;
    this.throttle.assertAllowed(key, 'requests for a new link');
    this.throttle.recordFailure(key);
    await this.sendConfirmation(user);
    return CONFIRM_MESSAGES.sent;
  }

  /** A sign-in token for this account and its current token version. */
  private tokenFor(
    user: Pick<User, 'id' | 'email' | 'role' | 'token_version'>,
  ): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tv: user.token_version,
    };
    // Staff sign-ins open every applicant's data, so they end sooner.
    const isStaff = (STAFF_ROLES as readonly string[]).includes(user.role);
    return isStaff
      ? this.jwt.signAsync(payload, {
          expiresIn: this.config.get('STAFF_JWT_EXPIRES_IN', STAFF_SESSION),
        })
      : this.jwt.signAsync(payload);
  }

  /** Never the sign-in secret, so a confirm link can't be used to sign in. */
  private confirmSecret(): string {
    return `${this.config.getOrThrow<string>('JWT_SECRET')}:confirm`;
  }

  /** Never the sign-in secret, so a reset link can't be used to sign in. */
  private resetSecret(passwordHash: string): string {
    return `${this.config.getOrThrow<string>('JWT_SECRET')}:reset:${passwordHash}`;
  }

  /** `ip` is the caller's address, used to slow down password guessing. */
  async login(
    { email, password, portal }: LoginDto,
    ip?: string,
  ): Promise<LoginResult> {
    const key = loginKey(ip, email);
    this.throttle.assertAllowed(key);
    const user = await this.users.findByEmail(email);
    // Same message for unknown email and wrong password, so emails can't be
    // probed.
    const isValid =
      user && (await bcrypt.compare(password, user.password_hash));
    if (!user || !isValid) {
      this.throttle.recordFailure(key);
      throw new UnauthorizedException('Invalid email or password');
    }
    this.throttle.recordSuccess(key);
    // Only said after the right password, so it can't be used to probe.
    if (!user.is_active) throw new UnauthorizedException(ACCOUNT_OFF_MESSAGE);
    // The wrong sign-in page: no session, and a pointer to the right one.
    const isApplicant = user.role === 'applicant';
    if (portal === 'staff' && isApplicant) {
      throw new ForbiddenException(WRONG_PORTAL_MESSAGES.staff);
    }
    if (portal === 'applicant' && !isApplicant) {
      throw new ForbiddenException(WRONG_PORTAL_MESSAGES.applicant);
    }

    return {
      token: await this.tokenFor(user),
      user: {
        id: user.id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        role: user.role,
        email_verified_at: user.email_verified_at,
      },
    };
  }

  register(dto: RegisterDto): Promise<PublicUser> {
    return this.users.create(dto);
  }

  /**
   * Public self-registration. The role is always 'applicant', never taken
   * from the request.
   *
   * Answers the same whether or not the email already has an account, so
   * sign-up can't be used to find out who has applied. The owner of a used
   * email gets a "you already have an account" note instead (at most a few
   * times per 15 minutes, so it can't be used to flood their inbox).
   */
  async registerApplicant({
    accepted_privacy: _agreed,
    ...dto
  }: RegisterApplicantDto): Promise<void> {
    const existing = await this.users.findByEmail(dto.email);
    if (existing) {
      await this.tellOwner(existing);
      return;
    }
    const user = await this.users.create({ ...dto, role: 'applicant' });
    // Never fails sign-up: they can ask for the link again later.
    await this.sendConfirmation(user);
  }

  private async tellOwner(owner: User): Promise<void> {
    const key = `exists|${owner.id}`;
    try {
      this.throttle.assertAllowed(key);
    } catch {
      return; // Already told them recently; still answer the same.
    }
    this.throttle.recordFailure(key);
    await this.notifications.accountExists(owner);
  }
}
