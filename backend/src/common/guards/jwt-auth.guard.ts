import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AccountStatusService } from '../../users/account-status.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { AuthUser, JwtPayload } from '../types/auth-user.js';

const BEARER_SCHEME = 'Bearer';

export const ACCOUNT_OFF_MESSAGE =
  'This account is turned off. Ask a recruitment manager.';

export const PASSWORD_CHANGED_MESSAGE =
  'Your password was changed. Sign in again.';

/**
 * Sent with a 401 as `reason`, so the app can say why it signed someone out
 * without reading the wording of the message.
 */
export const SignOutReason = {
  EXPIRED: 'expired',
  TURNED_OFF: 'turned-off',
  PASSWORD_CHANGED: 'password-changed',
} as const;
export type SignOutReason = (typeof SignOutReason)[keyof typeof SignOutReason];

const signedOut = (message: string, reason: SignOutReason) =>
  new UnauthorizedException({ message, reason });

/**
 * Global guard: every route needs a valid Bearer token unless marked @Public().
 * The account must still exist and be on; its current role (not the one in
 * the token) is used, so Team page changes apply without signing out. The
 * same goes for the email. A token made before the last password change is
 * refused.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly accounts: AccountStatusService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const token = this.extractToken(request);

    if (!token) {
      if (isPublic) return true;
      throw new UnauthorizedException('Sign in to continue.');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      if (isPublic) return true;
      throw signedOut(
        'Your session has expired. Sign in again.',
        SignOutReason.EXPIRED,
      );
    }

    const account = await this.accounts.get(payload.sub);
    if (!account?.is_active) {
      if (isPublic) return true;
      throw signedOut(ACCOUNT_OFF_MESSAGE, SignOutReason.TURNED_OFF);
    }
    // Made before the last password change or reset: signed out.
    if ((payload.tv ?? 0) !== account.token_version) {
      if (isPublic) return true;
      throw signedOut(PASSWORD_CHANGED_MESSAGE, SignOutReason.PASSWORD_CHANGED);
    }
    request.user = {
      id: payload.sub,
      email: account.email,
      role: account.role,
    };
    return true;
  }

  private extractToken(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === BEARER_SCHEME ? token : undefined;
  }
}
