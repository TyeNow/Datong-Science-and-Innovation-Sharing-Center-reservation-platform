import { Module } from "@nestjs/common";
import { AuditService } from "../audit-logs/audit.service";
import { StatsController } from "./stats.controller";
import { StatsService } from "./stats.service";

@Module({
  controllers: [StatsController],
  providers: [StatsService, AuditService],
})
export class StatsModule {}
