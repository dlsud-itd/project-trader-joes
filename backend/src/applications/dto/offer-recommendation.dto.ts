import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trim } from '../../common/transforms/trim.js';

export const RECOMMENDATION_NOTE_MIN = 10;
export const RECOMMENDATION_NOTE_MAX = 1000;

/** Body for POST /api/applications/:id/offer-recommendation. */
export class RecommendOfferDto {
  @ApiProperty({ example: 'Strong interview, and can start in January.' })
  @Transform(trim)
  @IsString({ message: 'Say why you recommend them.' })
  @MinLength(RECOMMENDATION_NOTE_MIN, {
    message: `Say why in at least ${RECOMMENDATION_NOTE_MIN} characters.`,
  })
  @MaxLength(RECOMMENDATION_NOTE_MAX, {
    message: `Keep it to ${RECOMMENDATION_NOTE_MAX.toLocaleString('en-US')} characters or fewer.`,
  })
  note!: string;
}

/** What happens to the applicant when a manager doesn't approve. */
export const NOT_APPROVED_NEXT = ['interview', 'rejected'] as const;
export type NotApprovedNext = (typeof NOT_APPROVED_NEXT)[number];

/** Body for POST /api/applications/:id/offer-recommendation/decline. */
export class DeclineRecommendationDto {
  @ApiPropertyOptional({ example: 'Let’s do a second interview first.' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(RECOMMENDATION_NOTE_MAX, {
    message: `Keep it to ${RECOMMENDATION_NOTE_MAX.toLocaleString('en-US')} characters or fewer.`,
  })
  reason?: string;

  @ApiProperty({ enum: NOT_APPROVED_NEXT })
  @IsIn(NOT_APPROVED_NEXT, {
    message: 'Choose to keep them at Interview or move them to Rejected.',
  })
  next!: NotApprovedNext;
}
