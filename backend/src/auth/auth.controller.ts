import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { UsersService } from '../users/users.service.js';
import {
  AuthService,
  CONFIRM_MESSAGES,
  PASSWORD_MESSAGES,
} from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterApplicantDto } from './dto/register-applicant.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { ConfirmEmailDto } from './dto/confirm-email.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

/** Sign-up's answer, whether or not the email already had an account. */
export const SIGN_UP_MESSAGE =
  'Check your email. If you already have an account, we sent you a note about it.';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
  ) {}

  /** POST /api/auth/login — API spec I.A */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @Ip() ip: string) {
    return this.auth.login(dto, ip);
  }

  /**
   * POST /api/auth/register — API spec I.B. Only managers create staff
   * accounts.
   */
  @ApiBearerAuth()
  @Roles('manager')
  @Post('register')
  async register(@Body() dto: RegisterDto) {
    const user = await this.auth.register(dto);
    return { message: 'User registered successfully.', user };
  }

  /**
   * POST /api/auth/register-applicant — public self-registration for
   * applicants. Answers the same if the email already has an account.
   */
  @Public()
  @Post('register-applicant')
  async registerApplicant(@Body() dto: RegisterApplicantDto) {
    await this.auth.registerApplicant(dto);
    // The same answer whether or not the email was already used.
    return { message: SIGN_UP_MESSAGE };
  }

  /**
   * POST /api/auth/forgot-password — emails a reset link if the account
   * exists. Answers the same either way.
   */
  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Ip() ip: string) {
    await this.auth.forgotPassword(dto.email, ip);
    return { message: PASSWORD_MESSAGES.resetSent };
  }

  /** POST /api/auth/reset-password — a new password from a reset link. */
  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
    return { message: 'Password changed. Sign in with your new password.' };
  }

  /** POST /api/auth/change-password — anyone signed in, for themselves. */
  @ApiBearerAuth()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
  ) {
    const { token } = await this.auth.changePassword(user, dto);
    return {
      message: 'Password changed. Other devices were signed out.',
      // This device's new token; the old one stopped working.
      token,
    };
  }

  /** POST /api/auth/confirm-email — from the link in the confirmation email. */
  @Public()
  @Post('confirm-email')
  @HttpCode(HttpStatus.OK)
  async confirmEmail(@Body() dto: ConfirmEmailDto) {
    await this.auth.confirmEmail(dto.token);
    return { message: CONFIRM_MESSAGES.confirmed };
  }

  /** POST /api/auth/resend-confirmation — a new link, for the signed-in user. */
  @ApiBearerAuth()
  @Post('resend-confirmation')
  @HttpCode(HttpStatus.OK)
  async resendConfirmation(@CurrentUser() user: AuthUser) {
    return { message: await this.auth.resendConfirmation(user) };
  }

  /**
   * GET /api/auth/me — returns the signed-in user. Used by the frontend on
   * page load.
   */
  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.findById(user.id);
  }

  /** PATCH /api/auth/me — the signed-in user fixes their own name. */
  @ApiBearerAuth()
  @Patch('me')
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.users.updateName(user.id, dto);
  }
}
