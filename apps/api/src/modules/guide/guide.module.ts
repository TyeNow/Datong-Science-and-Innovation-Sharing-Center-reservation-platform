import { Module } from "@nestjs/common";
import { AuditModule } from "../audit-logs/audit.module";
import { GuideController } from "./guide.controller";
import { GuideService } from "./guide.service";

@Module({
  imports: [AuditModule],
  controllers: [GuideController],
  providers: [GuideService],
})
export class GuideModule {}
