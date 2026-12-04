import type { UserRole } from '../../database/schema.js';

/** Claims stored in the access token. */
export type JwtPayload = {
  sub: number;
  email: string;
  role: UserRole;
  /**
   * The account's token version when this token was made. Missing in
   * tokens from before migration 0017, which count as version 0.
   */
  tv?: number;
};

/** The signed-in user attached to each authenticated request. */
export type AuthUser = {
  id: number;
  email: string;
  role: UserRole;
};
