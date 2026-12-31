import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { CacheService } from './redis/redis-cache.service';
import { StorageService } from './storage/storage.service';
import { EmailService } from './email/email.service';
import { SmsService } from './sms/sms.service';
import { MapsService } from './maps/maps.service';
import { RealtimeService } from './realtime/realtime.service';
import { OutboxService } from './outbox/outbox.service';
import { HealthController } from './observability/health.controller';

@Global()
@Module({
  imports: [DatabaseModule],
  controllers: [HealthController],
  providers: [
    CacheService,
    StorageService,
    EmailService,
    SmsService,
    MapsService,
    RealtimeService,
    OutboxService,
  ],
  exports: [
    DatabaseModule,
    CacheService,
    StorageService,
    EmailService,
    SmsService,
    MapsService,
    RealtimeService,
    OutboxService,
  ],
})
export class InfrastructureModule {}
