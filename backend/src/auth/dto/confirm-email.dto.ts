import { IsString, MaxLength, MinLength } from 'class-validator';

/** POST /api/auth/confirm-email: the token from the confirmation email. */
export class ConfirmEmailDto {
  @IsString()
  @MinLength(1, { message: 'This confirmation link is missing its code.' })
  @MaxLength(2000)
  token: string;
}
