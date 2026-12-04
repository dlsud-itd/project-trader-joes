import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { trim } from '../../common/transforms/trim.js';

const NAME_MAX_LENGTH = 100;

/** PATCH /api/auth/me: the signed-in user's own name. */
export class UpdateProfileDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a first name.' })
  @MaxLength(NAME_MAX_LENGTH, {
    message: `First name must be ${NAME_MAX_LENGTH} characters or fewer.`,
  })
  first_name: string;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a last name.' })
  @MaxLength(NAME_MAX_LENGTH, {
    message: `Last name must be ${NAME_MAX_LENGTH} characters or fewer.`,
  })
  last_name: string;
}
