import { Module } from '@nestjs/common';
import { AccountStatusService } from './account-status.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [UsersController],
  providers: [UsersService, AccountStatusService],
  exports: [UsersService, AccountStatusService],
})
export class UsersModule {}
