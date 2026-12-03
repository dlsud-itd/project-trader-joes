import {
  Body,
  Controller,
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
import { ApplicationsService } from './applications.service.js';
import { CreateApplicationDto } from './dto/create-application.dto.js';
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
    return this.applications.listMine(user.email);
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
    @Body() { kanban_stage }: UpdateStageDto,
  ) {
    const application = await this.applications.updateStage(
      id,
      kanban_stage,
      user,
    );
    return { message: 'Application stage updated successfully.', application };
  }

  /**
   * POST /api/applications — API spec IV.A
   * Applicants must be signed in; the application uses their account's
   * email, so they can follow it on My applications. Returns
   * `upload_token`; send it with the resume to POST /api/resumes.
   */
  @ApiBearerAuth()
  @Roles('applicant')
  @Post()
  async submit(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateApplicationDto,
  ) {
    const { application, upload_token } = await this.applications.submit(
      dto,
      user,
    );
    return {
      message: 'Application submitted successfully.',
      application,
      upload_token,
    };
  }
}
