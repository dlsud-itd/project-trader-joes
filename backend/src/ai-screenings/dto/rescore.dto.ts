import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

/** Body for POST /api/ai-screenings/rescore. Leave the posting out for all. */
export class RescoreDto {
  @ApiPropertyOptional({ example: 7 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Choose a job posting.' })
  @Min(1, { message: 'Choose a job posting.' })
  posting_id?: number;
}
