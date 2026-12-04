import { PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { RegisterDto } from '../../auth/dto/register.dto.js';

/**
 * PATCH /api/users/:id. Every field is optional: send only what changes.
 * `password` sets a new temporary password; `is_active: false` turns the
 * account off.
 */
export class UpdateUserDto extends PartialType(RegisterDto) {
  @IsOptional()
  @IsBoolean({ message: 'is_active must be true or false.' })
  is_active?: boolean;
}
