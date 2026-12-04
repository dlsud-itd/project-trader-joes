import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ApplicationsController } from './applications.controller.js';
import { ApplicationsService } from './applications.service.js';
import { OfferRecommendationsController } from './offer-recommendations.controller.js';
import { OfferRecommendationsService } from './offer-recommendations.service.js';

@Module({
  imports: [NotificationsModule],
  controllers: [ApplicationsController, OfferRecommendationsController],
  providers: [ApplicationsService, OfferRecommendationsService],
})
export class ApplicationsModule {}
