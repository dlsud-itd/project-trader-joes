import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Min,
} from 'class-validator';
import { type KanbanStage } from '../../database/schema.js';
import { REJECT_REASONS, type RejectReason } from '../reject-reasons.js';

/**
 * No Offer, Hired or Declined here: offers go out one at a time (after a
 * recommendation is reviewed), and so are answers to them.
 */
export const BULK_STAGES = [
  'Applied',
  'Screening',
  'Interview',
  'Rejected',
] as const satisfies readonly KanbanStage[];

export const BULK_MAX = 100;

/** Body for POST /api/applications/bulk-stage. Managers only. */
export class BulkStageDto {
  @ApiProperty({ example: [11, 12, 13] })
  @IsArray({ message: 'Pick at least one applicant.' })
  @ArrayMinSize(1, { message: 'Pick at least one applicant.' })
  @ArrayMaxSize(BULK_MAX, {
    message: `Move up to ${BULK_MAX} applicants at a time.`,
  })
  @ArrayUnique({ message: 'Each applicant can only be picked once.' })
  @IsInt({ each: true, message: 'Applicant ids must be whole numbers.' })
  @Min(1, { each: true, message: 'Applicant ids must be whole numbers.' })
  ids!: number[];

  @ApiProperty({ enum: BULK_STAGES })
  @IsIn(BULK_STAGES, {
    message: `Choose a stage: ${BULK_STAGES.join(', ')}.`,
  })
  kanban_stage!: (typeof BULK_STAGES)[number];

  /** Why they were rejected; only kept when moving to Rejected. */
  @ApiPropertyOptional({ enum: REJECT_REASONS })
  @IsOptional()
  @IsIn(REJECT_REASONS, { message: 'Pick a reason from the list.' })
  reason?: RejectReason;
}
