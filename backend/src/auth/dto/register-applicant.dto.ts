import { Transform } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trim } from '../../common/transforms/trim.js';

const NAME_MAX_LENGTH = 100;
/** The users.email column is varchar(255). */
const EMAIL_MAX_LENGTH = 255;
/** bcrypt only reads the first 72 bytes, so longer passwords add nothing. */
const PASSWORD_MAX_LENGTH = 72;
/**
 * Public self-registration for applicants. Role is always 'applicant'; it is
 * not a field here.
 */
export class RegisterApplicantDto {
  /** Ticked "I agree to the privacy notice". Must be true. */
  @Equals(true, { message: 'Agree to the privacy notice to continue.' })
  accepted_privacy: boolean;

  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(EMAIL_MAX_LENGTH, {
    message: `Email must be ${EMAIL_MAX_LENGTH} characters or fewer.`,
  })
  email: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters.' })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`,
  })
  @Matches(/(?=.*[A-Za-z])(?=.*\d)/, {
    message: 'Password must contain at least one letter and one number.',
  })
  password: string;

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
