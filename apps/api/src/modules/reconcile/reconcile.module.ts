import { Module } from "@nestjs/common";
import { HolidaysModule } from "../holidays/holidays.module";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { ReconcileController } from "./reconcile.controller";
import { ReconcileService } from "./reconcile.service";

@Module({
  imports: [HolidaysModule],
  controllers: [ReconcileController],
  providers: [ReconcileService, NotificationsRepository],
})
export class ReconcileModule {}
