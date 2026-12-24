import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/prisma/prisma.module.js';
import { PresenceModule } from '../presence/presence.module.js';
import { AvatarController } from './avatar/avatar.controller.js';
import { AvatarOriginGuard } from './avatar/avatar-origin.guard.js';
import { AvatarService } from './avatar/avatar.service.js';
import { FriendsController } from './friends/friends.controller.js';
import { FriendsService } from './friends/friends.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [PrismaModule, PresenceModule],
  controllers: [UsersController, FriendsController, AvatarController],
  providers: [UsersService, FriendsService, AvatarService, AvatarOriginGuard],
})
export class UsersModule {}
