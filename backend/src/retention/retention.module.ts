import { Module } from '@nestjs/common';
import { ResumesModule } from '../resumes/resumes.module.js';
import { RetentionService } from './retention.service.js';

@Module({
  imports: [ResumesModule],
  providers: [RetentionService],
})
export class RetentionModule {}
