import { Module } from "@nestjs/common";
import { AuditService } from "../audit-logs/audit.service";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsModule } from "../labs/labs.module";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsModule } from "../periods/periods.module";
import { V2Module } from "../v2/v2.module";
import { MailModule } from "../mail/mail.module";
import { ReservationsController } from "./reservations.controller";
import { ReservationsService } from "./reservations.service";
import { ReservationWaitlistService } from "./reservation-waitlist.service";

@Module({
  imports: [LabsModule, PeriodsModule, V2Module, MailModule],
  controllers: [ReservationsController],
  providers: [
    ReservationsService,
    ReservationWaitlistService,
    IdempotencyService,
    NotificationsRepository,
    AuditService,
  ],
  exports: [ReservationsService, ReservationWaitlistService],
})
export class ReservationsModule {}
