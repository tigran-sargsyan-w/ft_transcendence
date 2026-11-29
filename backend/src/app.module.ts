import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { AnalysisModule } from './modules/analysis/analysis.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { IncidentsModule } from './modules/incidents/incidents.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { TopologyModule } from './modules/topology/topology.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { PrismaModule } from './shared/prisma/prisma.module.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    TopologyModule,
    RealtimeModule,
    AnalysisModule,
    UsersModule,
    MessagingModule,
    IncidentsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
