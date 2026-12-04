import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { ApplicationsService } from './applications.service.js';
import { CreateApplicationDto } from './dto/create-application.dto.js';
import { ContactTeamDto } from './dto/contact-team.dto.js';
import { BulkStageDto } from './dto/bulk-stage.dto.js';
import { UpdateStageDto } from './dto/update-stage.dto.js';

/** A non-numeric id can't match an application, so treat it as not found. */
const applicationId = () =>
  new ParseIntPipe({
    exceptionFactory: () => new NotFoundException('Application not found.'),
  });

/**
 * Applications (API spec IV).
 * Candidates apply from the public careers page, so submitting is public;
 * only staff can see the list (recruiters just their assigned postings), and
 * applicants see only their own.
 */
@ApiTags('Applications')
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  /**
   * GET /api/applications — applications newest first, with the candidate,
   * posting, AI screening, ratings, and note count. Staff only; recruiters
   * get only the postings they are assigned to.
   */
  @ApiBearerAuth()
  @Roles('manager', 'recruiter')
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.applications.list(user);
  }

  /**
   * GET /api/applications/mine — the signed-in applicant's own
   * applications with a friendly status. Declared before ':id' so "mine"
   * is not read as an id.
   */
  @ApiBearerAuth()
  @Roles('applicant')
  @Get('mine')
  listMine(@CurrentUser() user: AuthUser) {
    return this.applications.listMine(user);
  }

  /**
   * POST /api/applications/bulk-stage — managers move several applicants
   * to one stage. Each is moved (and emailed) like a single move; the
   * result lists what happened to each, so one failure doesn't stop the rest.
   */
  @ApiBearerAuth()
  @Roles('manager')
  @Post('bulk-stage')
  @HttpCode(HttpStatus.OK)
  async bulkUpdateStage(
    @CurrentUser() user: AuthUser,
    @Body() { ids, kanban_stage, reason }: BulkStageDto,
  ) {
    const results = await this.applications.bulkUpdateStage(
      ids,
      kanban_stage,
      user,
      reason,
    );
    const moved = results.filter((r) => r.ok).length;
    return {
      message: `Moved ${moved} of ${results.length} applicants.`,
      results,
    };
  }

  /**
   * GET /api/applications/:id/activity — who did what, oldest first. Staff
   * only; recruiters only on their assigned postings.
   */
  @ApiBearerAuth()
  @Roles('manager', 'recruiter')
  @Get(':id/activity')
  activity(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
  ) {
    return this.applications.activity(id, user);
  }

  /**
   * POST /api/applications/:id/offer/accept — the applicant takes the
   * offer; the application moves to Hired. 404 for someone else's application, 409 when there's no open
   * offer (not at Offer, or already answered).
   */
  @ApiBearerAuth()
  @Roles('applicant')
  @Post(':id/offer/accept')
  @HttpCode(HttpStatus.OK)
  async acceptOffer(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
  ) {
    const application = await this.applications.respondToOffer(
      id,
      user,
      'accepted',
    );
    return { message: 'Offer accepted.', application };
  }

  /**
   * POST /api/applications/:id/offer/decline — the applicant turns the
   * offer down; the application moves to Declined. Same errors as accept.
   */
  @ApiBearerAuth()
  @Roles('applicant')
  @Post(':id/offer/decline')
  @HttpCode(HttpStatus.OK)
  async declineOffer(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
  ) {
    const application = await this.applications.respondToOffer(
      id,
      user,
      'declined',
    );
    return { message: 'Offer declined.', application };
  }

  /**
   * POST /api/applications/:id/contact — the applicant messages the hiring
   * team after answering an offer; replies go to their email. 409 before
   * they answer, 429 after 3 messages in an hour, 503 if it couldn't send.
   */
  @ApiBearerAuth()
  @Roles('applicant')
  @Post(':id/contact')
  @HttpCode(HttpStatus.OK)
  async contactTeam(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
    @Body() { message }: ContactTeamDto,
  ) {
    await this.applications.contactTeam(id, user, message);
    return { message: 'Message sent to the hiring team.' };
  }

  /**
   * GET /api/applications/:id — one application, for the profile page.
   * Recruiters get 404 outside their assigned postings.
   */
  @ApiBearerAuth()
  @Roles('manager', 'recruiter')
  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
  ) {
    return this.applications.findOne(id, user);
  }

  /**
   * PATCH /api/applications/:id/stage — API spec IV.B
   * Managers move any applicant; recruiters move applicants on the postings
   * they are assigned to (403 elsewhere), so status updates don't all wait
   * on one manager. Only managers move an applicant to Offer.
   */
  @ApiBearerAuth()
  @Roles('manager', 'recruiter')
  @Patch(':id/stage')
  async updateStage(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
    @Body() { kanban_stage, reason }: UpdateStageDto,
  ) {
    const application = await this.applications.updateStage(
      id,
      kanban_stage,
      user,
      reason,
    );
    return { message: 'Application stage updated successfully.', application };
  }

  /**
   * POST /api/applications — API spec IV.A
   * Applicants must be signed in; the application uses their account's
   * email, so they can follow it on My applications. Then they send the
   * resume to POST /api/resumes.
   */
  @ApiBearerAuth()
  @Roles('applicant')
  @Post()
  async submit(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateApplicationDto,
  ) {
    const application = await this.applications.submit(dto, user);
    return { message: 'Application submitted successfully.', application };
  }
}
