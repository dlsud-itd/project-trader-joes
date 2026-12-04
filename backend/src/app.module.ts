import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { JobPostingsModule } from './job-postings/job-postings.module.js';
import { HealthController } from './health/health.controller.js';
import { ResumesModule } from './resumes/resumes.module.js';
import { UsersModule } from './users/users.module.js';
import { ApplicationsModule } from './applications/applications.module.js';
import { AiScreeningsModule } from './ai-screenings/ai-screenings.module.js';
import { JobAssignmentsModule } from './job-assignments/job-assignments.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { InterviewsModule } from './interviews/interviews.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { RetentionModule } from './retention/retention.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    ResumesModule,
    UsersModule,
    AuthModule,
    JobPostingsModule,
    ApplicationsModule,
    AiScreeningsModule,
    JobAssignmentsModule,
    ReviewsModule,
    DashboardModule,
    InterviewsModule,
    ActivityModule,
    RetentionModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
