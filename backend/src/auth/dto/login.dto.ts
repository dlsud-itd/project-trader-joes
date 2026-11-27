import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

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
}
