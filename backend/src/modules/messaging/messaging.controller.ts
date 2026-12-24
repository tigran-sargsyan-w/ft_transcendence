import {
  Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { PublicUser } from '../users/user-selects.js';
import { MessagePageDto, SendMessageDto } from './dto/message.dto.js';
import { MessagingService } from './messaging.service.js';
import { MessagingOriginGuard } from './messaging-origin.guard.js';

@Controller('messages')
@UseGuards(ThrottlerGuard)
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get('conversations')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  list(@CurrentUser() user: PublicUser, @Query() page: MessagePageDto) {
    return this.messaging.conversations(user.id, page);
  }

  @Get(':userId')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  history(
    @CurrentUser() user: PublicUser,
    @Param('userId', ParseUUIDPipe) peerId: string,
    @Query() page: MessagePageDto,
  ) {
    return this.messaging.history(user.id, peerId, page);
  }

  @Post(':userId')
  @UseGuards(MessagingOriginGuard)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async send(
    @CurrentUser() user: PublicUser,
    @Param('userId', ParseUUIDPipe) peerId: string,
    @Body() dto: SendMessageDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { message, created } = await this.messaging.send(user.id, peerId, dto);
    response.status(created ? 201 : 200);
    return message;
  }
}
