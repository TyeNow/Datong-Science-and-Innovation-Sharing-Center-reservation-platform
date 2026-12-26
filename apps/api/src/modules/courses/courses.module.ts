import { Module } from "@nestjs/common";
import { AuditService } from "../audit-logs/audit.service";
import { EnrollmentsService } from "../enrollments/enrollments.service";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsModule } from "../labs/labs.module";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsModule } from "../periods/periods.module";
import { CoursesController } from "./courses.controller";
import { CoursesService } from "./courses.service";

@Module({
  imports: [LabsModule, PeriodsModule],
  controllers: [CoursesController],
  providers: [
    CoursesService,
    EnrollmentsService,
    IdempotencyService,
    NotificationsRepository,
    AuditService,
  ],
})
export class CoursesModule {}
