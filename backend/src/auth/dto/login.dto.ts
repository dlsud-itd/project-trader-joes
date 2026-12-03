import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Which sign-in page is asking: each only lets its own kind of account in. */
export const LOGIN_PORTALS = ['staff', 'applicant'] as const;
export type LoginPortal = (typeof LOGIN_PORTALS)[number];

/**
 * Generous caps that only stop oversized input before it reaches the
 * database or bcrypt; real limits are set when the account is created.
 */
const EMAIL_MAX_LENGTH = 255;
const PASSWORD_MAX_LENGTH = 256;

export class LoginDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(EMAIL_MAX_LENGTH, { message: 'Invalid email or password' })
  email: string;

  @IsString()
  @MinLength(1, { message: 'Enter your password.' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Invalid email or password' })
  password: string;

  /** Leave out to accept any account (API clients, tests). */
  @IsOptional()
  @IsIn(LOGIN_PORTALS, { message: 'portal must be staff or applicant.' })
  portal?: LoginPortal;
}
