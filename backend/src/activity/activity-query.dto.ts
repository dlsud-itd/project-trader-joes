import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import {
  applicationEventTypeEnum,
  type ApplicationEventType,
} from '../database/schema.js';

/** Rows per page of GET /api/activity. */
export const ACTIVITY_PAGE_SIZE = 50;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MESSAGE = 'Dates look like 2026-12-03.';

/** Query string for GET /api/activity. Every filter is optional. */
export class ActivityQuery {
  @ApiPropertyOptional({ description: 'Only what this staff member did.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  actor_id?: number;

  @ApiPropertyOptional({ description: 'Only applicants of this posting.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  posting_id?: number;

  @ApiPropertyOptional({ enum: applicationEventTypeEnum.enumValues })
  @IsOptional()
  @IsIn(applicationEventTypeEnum.enumValues, {
    message: 'Pick a kind of activity from the list.',
  })
  type?: ApplicationEventType;

  @ApiPropertyOptional({
    description: 'From this day (PH time), e.g. 2026-12-01.',
  })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE })
  from?: string;

  @ApiPropertyOptional({
    description: 'Up to and including this day (PH time).',
  })
  @IsOptional()
  @Matches(DAY, { message: DAY_MESSAGE })
  to?: string;

  @ApiPropertyOptional({
    description: 'For the next page: the `next_before` from the last one.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  before?: number;

  @ApiPropertyOptional({ default: ACTIVITY_PAGE_SIZE, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
