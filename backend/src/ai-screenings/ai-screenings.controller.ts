import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { AiScreeningsService } from './ai-screenings.service.js';
import { CreateAiScreeningDto } from './dto/create-ai-screening.dto.js';
import { RescoreDto } from './dto/rescore.dto.js';

/** A non-numeric id can't match an application, so treat it as not found. */
const applicationId = () =>
  new ParseIntPipe({
    exceptionFactory: () => new NotFoundException('AI screening not found.'),
  });

/**
 * AI screenings (API spec VI). Signed-in staff score an application's resume
 * against its job posting with Gemini, and read the saved result.
 */
@ApiTags('AI screenings')
@ApiBearerAuth()
// Applicants can sign in too; only staff may screen or read fit scores, and
// recruiters only for the postings they are assigned to.
@Roles('manager', 'recruiter')
@Controller('ai-screenings')
export class AiScreeningsController {
  constructor(private readonly screenings: AiScreeningsService) {}

  /** POST /api/ai-screenings — API spec VI.A */
  @Post()
  @HttpCode(HttpStatus.OK)
  async screen(
    @CurrentUser() user: AuthUser,
    @Body() { application_id, retry }: CreateAiScreeningDto,
  ) {
    const screening = await this.screenings.screen(
      application_id,
      retry ?? false,
      user,
    );
    return { message: 'AI screening processed successfully.', screening };
  }

  /**
   * POST /api/ai-screenings/rescore — managers score again everyone whose
   * posting requirements changed since they were scored. Runs in the
   * background; the answer says how many were queued.
   */
  @Roles('manager')
  @Post('rescore')
  @HttpCode(HttpStatus.ACCEPTED)
  async rescore(@Body() { posting_id }: RescoreDto) {
    const { queued, skipped } =
      await this.screenings.rescoreOutdated(posting_id);
    return {
      message: skipped
        ? `Rescoring ${queued}. ${skipped} more will need another go once these finish.`
        : `Rescoring ${queued}.`,
      queued,
      skipped,
    };
  }

  /** GET /api/ai-screenings/:applicationId — the saved fit score. */
  @Get(':applicationId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('applicationId', applicationId()) id: number,
  ) {
    return this.screenings.findOne(id, user);
  }
}
