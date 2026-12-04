import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { AuthUser } from '../common/types/auth-user.js';
import {
  ScheduleInterviewDto,
  UpdateInterviewDto,
} from './dto/schedule-interview.dto.js';
import { InterviewsService } from './interviews.service.js';

/** A non-numeric id can't match anything, so treat it as not found. */
const numericId = (what: string) =>
  new ParseIntPipe({
    exceptionFactory: () => new NotFoundException(`${what} not found.`),
  });

/**
 * Interviews for one application. Staff only; recruiters only on postings
 * they are assigned to. Every change to the time or place emails the
 * applicant with a calendar file.
 */
@ApiTags('Interviews')
@ApiBearerAuth()
@Roles('manager', 'recruiter')
@Controller('applications/:id/interviews')
export class InterviewsController {
  constructor(private readonly interviews: InterviewsService) {}

  /** GET /api/applications/:id/interviews — soonest first. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('id', numericId('Application')) id: number,
  ) {
    return this.interviews.list(id, user);
  }

  /**
   * POST /api/applications/:id/interviews — books an interview and moves
   * the applicant to Interview. 409 once they're at Offer or closed.
   */
  @Post()
  async schedule(
    @CurrentUser() user: AuthUser,
    @Param('id', numericId('Application')) id: number,
    @Body() dto: ScheduleInterviewDto,
  ) {
    const result = await this.interviews.schedule(id, dto, user);
    return { message: 'Interview scheduled.', ...result };
  }

  /** PATCH /api/applications/:id/interviews/:interviewId — reschedule or edit. */
  @Patch(':interviewId')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', numericId('Application')) id: number,
    @Param('interviewId', numericId('Interview')) interviewId: number,
    @Body() dto: UpdateInterviewDto,
  ) {
    const interview = await this.interviews.update(id, interviewId, dto, user);
    return { message: 'Interview updated.', interview };
  }

  /** DELETE /api/applications/:id/interviews/:interviewId — cancels it. */
  @Delete(':interviewId')
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', numericId('Application')) id: number,
    @Param('interviewId', numericId('Interview')) interviewId: number,
  ) {
    const interview = await this.interviews.cancel(id, interviewId, user);
    return { message: 'Interview cancelled.', interview };
  }
}
