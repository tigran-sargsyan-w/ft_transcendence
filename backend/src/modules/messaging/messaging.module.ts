import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/prisma/prisma.module.js';
import { MessagingController } from './messaging.controller.js';
import { MessagingService } from './messaging.service.js';
import { MessagingEvents } from './messaging-events.js';

@Module({
  imports: [PrismaModule],
  controllers: [MessagingController],
  providers: [MessagingService, MessagingEvents],
  exports: [MessagingEvents],
})
export class MessagingModule {}
