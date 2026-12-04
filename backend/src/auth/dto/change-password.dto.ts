import { IsString, MaxLength, MinLength } from 'class-validator';
import { IsNewPassword, PASSWORD_MAX_LENGTH } from './password-rules.js';

/** POST /api/auth/change-password, for someone who is signed in. */
export class ChangePasswordDto {
  @IsString()
  @MinLength(1, { message: 'Enter your current password.' })
  @MaxLength(PASSWORD_MAX_LENGTH)
  current_password: string;

  @IsNewPassword()
  new_password: string;
}
