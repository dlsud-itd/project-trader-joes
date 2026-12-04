import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

/**
 * Text fields of the multipart body for POST /api/resumes (API spec V.A).
 * The file itself is the `file` field.
 */
export class UploadResumeDto {
  @ApiProperty({ example: 101 })
  @Type(() => Number)
  @IsInt({ message: 'application_id must be a number.' })
  @Min(1, { message: 'application_id must be a number.' })
  application_id: number;

  /**
   * No longer used: the upload now checks the signed-in applicant. Still
   * accepted (and ignored) so a page loaded before the change keeps working.
   */
  @ApiHideProperty()
  @IsOptional()
  @IsString()
  upload_token?: string;
}
