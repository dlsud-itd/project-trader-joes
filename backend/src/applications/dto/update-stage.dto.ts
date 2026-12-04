import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { kanbanStageEnum, type KanbanStage } from '../../database/schema.js';
import { REJECT_REASONS, type RejectReason } from '../reject-reasons.js';

const STAGES = kanbanStageEnum.enumValues;

/** Body for PATCH /api/applications/:id/stage (API spec IV.B). */
export class UpdateStageDto {
  @ApiProperty({ enum: STAGES, example: 'Interview' })
  @IsIn(STAGES, { message: `Choose a stage: ${STAGES.join(', ')}.` })
  kanban_stage!: KanbanStage;

  /** Why they were rejected; only kept when moving to Rejected. */
  @ApiPropertyOptional({ enum: REJECT_REASONS })
  @IsOptional()
  @IsIn(REJECT_REASONS, { message: 'Pick a reason from the list.' })
  reason?: RejectReason;
}
