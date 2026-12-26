import { Module } from "@nestjs/common";
import { AuditModule } from "../audit-logs/audit.module";
import { UploadsModule } from "../uploads/uploads.module";
import { ActivitiesController } from "./activities.controller";
import { ActivitiesService } from "./activities.service";

@Module({
  imports: [AuditModule, UploadsModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService],
})
export class ActivitiesModule {}
