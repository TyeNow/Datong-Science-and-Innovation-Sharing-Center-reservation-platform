import { Module } from "@nestjs/common";
import { HolidaysModule } from "../holidays/holidays.module";
import { IdempotencyService } from "../idempotency/idempotency.service";
import { LabsModule } from "../labs/labs.module";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { PeriodsModule } from "../periods/periods.module";
import { V2Module } from "../v2/v2.module";
import { ExperimentRequestsController } from "./experiment-requests.controller";
import { ExperimentRequestsService } from "./experiment-requests.service";

@Module({
  imports: [LabsModule, PeriodsModule, HolidaysModule, V2Module],
  controllers: [ExperimentRequestsController],
  providers: [ExperimentRequestsService, IdempotencyService, NotificationsRepository],
})
export class ExperimentRequestsModule {}
