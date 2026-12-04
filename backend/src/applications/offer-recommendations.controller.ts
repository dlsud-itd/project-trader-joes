import {
  Body,
  Controller,
  Delete,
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
import {
  DeclineRecommendationDto,
  RecommendOfferDto,
} from './dto/offer-recommendation.dto.js';
import { OfferRecommendationsService } from './offer-recommendations.service.js';

const applicationId = () =>
  new ParseIntPipe({
    exceptionFactory: () => new NotFoundException('Application not found.'),
  });

/**
 * Offer recommendations: recruiters recommend, managers decide. The
 * applicant only hears about it once a manager approves (the offer email).
 */
@ApiTags('Offer recommendations')
@ApiBearerAuth()
@Controller('applications/:id/offer-recommendation')
export class OfferRecommendationsController {
  constructor(private readonly recs: OfferRecommendationsService) {}

  /** GET — the latest recommendation (pending or decided), or null. */
  @Roles('manager', 'recruiter')
  @Get()
  get(@CurrentUser() user: AuthUser, @Param('id', applicationId()) id: number) {
    return this.recs.get(id, user);
  }

  /** POST — recruiter recommends an applicant at Interview; emails managers. */
  @Roles('recruiter')
  @Post()
  async recommend(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
    @Body() { note }: RecommendOfferDto,
  ) {
    const recommendation = await this.recs.recommend(id, note, user);
    return { message: 'Recommendation sent to the managers.', recommendation };
  }

  /** DELETE — the recruiter who made it withdraws it. */
  @Roles('recruiter')
  @Delete()
  async withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
  ) {
    const recommendation = await this.recs.withdraw(id, user);
    return { message: 'Recommendation withdrawn.', recommendation };
  }

  /** POST /approve — manager approves; the applicant gets the offer. */
  @Roles('manager')
  @Post('approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
  ) {
    const recommendation = await this.recs.approve(id, user);
    return { message: 'Offer approved and sent.', recommendation };
  }

  /** POST /decline — manager doesn't approve; keep at Interview or reject. */
  @Roles('manager')
  @Post('decline')
  @HttpCode(HttpStatus.OK)
  async decline(
    @CurrentUser() user: AuthUser,
    @Param('id', applicationId()) id: number,
    @Body() { reason, next }: DeclineRecommendationDto,
  ) {
    const recommendation = await this.recs.decline(id, reason, next, user);
    return { message: 'Recommendation not approved.', recommendation };
  }
}
