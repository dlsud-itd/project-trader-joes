import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** bcrypt only reads the first 72 bytes, so longer passwords add nothing. */
export const PASSWORD_MAX_LENGTH = 72;

/** The rules every new password follows: sign-up, reset, and change. */
export function IsNewPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MinLength(8, { message: 'Password must be at least 8 characters.' }),
    MaxLength(PASSWORD_MAX_LENGTH, {
      message: `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`,
    }),
    Matches(/(?=.*[A-Za-z])(?=.*\d)/, {
      message: 'Password must contain at least one letter and one number.',
    }),
  );
}
