import { Module } from '@nestjs/common';
import { ResumeEvents } from './resume-events.js';
import { ResumeStorage } from './resume-storage.js';
import { ResumeTextService } from './resume-text.service.js';
import { ResumesController } from './resumes.controller.js';
import { ResumesService } from './resumes.service.js';

@Module({
  controllers: [ResumesController],
  providers: [ResumesService, ResumeTextService, ResumeStorage, ResumeEvents],
  exports: [ResumeTextService, ResumeEvents, ResumeStorage],
})
export class ResumesModule {}
