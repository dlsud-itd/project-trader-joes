import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsNewPassword } from './password-rules.js';

/** POST /api/auth/reset-password: the token from the email and a new password. */
export class ResetPasswordDto {
  @IsString()
  @MinLength(1, { message: 'This reset link is missing its code.' })
  @MaxLength(2000)
  token: string;

  @IsNewPassword()
  password: string;
}
