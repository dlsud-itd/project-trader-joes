import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { trim } from '../../common/transforms/trim.js';

export const CONTACT_MIN_LENGTH = 10;
export const CONTACT_MAX_LENGTH = 2000;

/** Body for POST /api/applications/:id/contact. */
export class ContactTeamDto {
  @ApiProperty({
    example: 'Hi! I accepted the offer, but I need to move my start date.',
  })
  @Transform(trim)
  @IsString({ message: 'Write a message first.' })
  @MinLength(CONTACT_MIN_LENGTH, {
    message: `Write at least ${CONTACT_MIN_LENGTH} characters.`,
  })
  @MaxLength(CONTACT_MAX_LENGTH, {
    message: `Messages must be ${CONTACT_MAX_LENGTH.toLocaleString('en-US')} characters or fewer.`,
  })
  message!: string;
}
