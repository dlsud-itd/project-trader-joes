import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';
import { trim } from '../../common/transforms/trim.js';

/** POST /api/auth/forgot-password */
export class ForgotPasswordDto {
  @Transform(trim)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(255)
  email: string;
}
