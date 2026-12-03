import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { ACCOUNT_OFF_MESSAGE } from '../common/guards/jwt-auth.guard.js';
import type { JwtPayload } from '../common/types/auth-user.js';
import { UsersService, type PublicUser } from '../users/users.service.js';
import type { LoginDto } from './dto/login.dto.js';
import { LoginThrottle, loginKey } from './login-throttle.js';
import type { RegisterApplicantDto } from './dto/register-applicant.dto.js';
import type { RegisterDto } from './dto/register.dto.js';

export type LoginResult = {
  token: string;
  user: Pick<PublicUser, 'id' | 'email' | 'first_name' | 'last_name' | 'role'>;
};

/** Shown when an account signs in on the other kind of sign-in page. */
export const WRONG_PORTAL_MESSAGES = {
  staff: 'This is the staff sign-in. Applicants sign in on the careers site.',
  applicant: 'This sign-in is for applicants. Staff use the staff sign-in.',
} as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly throttle: LoginThrottle,
  ) {}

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

    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    return {
      token: await this.jwt.signAsync(payload),
      user: {
        id: user.id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        role: user.role,
      },
    };
  }

  register(dto: RegisterDto): Promise<PublicUser> {
    return this.users.create(dto);
  }

  /**
   * Public self-registration. The role is always 'applicant', never taken
   * from the request.
   */
  registerApplicant(dto: RegisterApplicantDto): Promise<PublicUser> {
    return this.users.create({ ...dto, role: 'applicant' });
  }
}
