import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  interviewModeEnum,
  type InterviewMode,
} from '../../database/schema.js';

export const INTERVIEW_MIN_MINUTES = 15;
export const INTERVIEW_MAX_MINUTES = 480;
export const INTERVIEW_NOTES_MAX = 1000;

/** Empty strings from a form mean "not given". */
const blankToNull = ({ value }: { value: unknown }) => {
  const trimmed = typeof value === 'string' ? value.trim() : value;
  return trimmed === '' ? null : trimmed;
};

/** Body for POST /api/applications/:id/interviews. */
export class ScheduleInterviewDto {
  @ApiProperty({
    description: 'Start time, ISO 8601 with a time zone.',
    example: '2026-12-09T06:00:00.000Z',
  })
  @IsISO8601(
    { strict: true },
    { message: 'Pick a valid date and time for the interview.' },
  )
  scheduled_at!: string;

  @ApiPropertyOptional({ default: 60, minimum: 15, maximum: 480 })
  @IsOptional()
  @IsInt({ message: 'Length must be a whole number of minutes.' })
  @Min(INTERVIEW_MIN_MINUTES, {
    message: `Interviews are at least ${INTERVIEW_MIN_MINUTES} minutes.`,
  })
  @Max(INTERVIEW_MAX_MINUTES, { message: 'Interviews are at most 8 hours.' })
  duration_minutes?: number;

  @ApiProperty({ enum: interviewModeEnum.enumValues })
  @IsIn(interviewModeEnum.enumValues, {
    message: 'Choose in person or online.',
  })
  mode!: InterviewMode;

  @ApiPropertyOptional({ example: '5F, Tower One, Makati City' })
  @Transform(blankToNull)
  @IsOptional()
  @IsString()
  @MaxLength(255, { message: 'Address must be 255 characters or fewer.' })
  location?: string | null;

  @ApiPropertyOptional({ example: 'https://meet.google.com/abc-defg-hij' })
  @Transform(blankToNull)
  @IsOptional()
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true },
    { message: 'Enter the full meeting link, starting with https://' },
  )
  @MaxLength(500, { message: 'Meeting link must be 500 characters or fewer.' })
  meeting_url?: string | null;

  @ApiPropertyOptional({ example: 'Bring a valid ID.' })
  @Transform(blankToNull)
  @IsOptional()
  @IsString()
  @MaxLength(INTERVIEW_NOTES_MAX, {
    message: `Notes must be ${INTERVIEW_NOTES_MAX.toLocaleString('en-US')} characters or fewer.`,
  })
  notes?: string | null;

  /**
   * Book it even though it overlaps another interview of yours or this
   * applicant's. Without it, an overlap answers 409 with `overlap: true`.
   */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allow_overlap?: boolean;
}

/** Body for PATCH /api/applications/:id/interviews/:interviewId. */
export class UpdateInterviewDto extends PartialType(ScheduleInterviewDto) {}
