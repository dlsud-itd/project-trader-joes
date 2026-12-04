import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /**
   * GET /api/users — lists all staff accounts. Managers only; recruiters get
   * 403.
   */
  @Get()
  @Roles('manager')
  list() {
    return this.users.findAll();
  }

  /**
   * PATCH /api/users/:id — edits a staff account: name, email, role, a new
   * temporary password, or turning it off/on. Managers only.
   */
  @Patch(':id')
  @Roles('manager')
  async update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
  ) {
    const user = await this.users.update(id, dto, actor);
    return { message: 'Account updated.', user };
  }

  /**
   * DELETE /api/users/:id — only accounts with no postings, notes, or
   * ratings (409 otherwise; turn those off instead). Managers only.
   */
  @Delete(':id')
  @Roles('manager')
  @HttpCode(HttpStatus.OK)
  async remove(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.users.remove(id, actor);
    return { message: 'Account deleted.' };
  }
}
