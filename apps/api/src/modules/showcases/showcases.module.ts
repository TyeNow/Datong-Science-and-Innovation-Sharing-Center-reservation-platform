import { Module } from "@nestjs/common";
import { AuditService } from "../audit-logs/audit.service";
import { MailModule } from "../mail/mail.module";
import { ShowcasesController } from "./showcases.controller";
import { ShowcasesService } from "./showcases.service";
import { ShowcaseDeletionController } from "./showcase-deletion.controller";
import { ShowcaseDeletionService } from "./showcase-deletion.service";
import { StudentShowcasesController } from "./student-showcases.controller";

@Module({
  imports: [MailModule],
  controllers: [ShowcasesController, ShowcaseDeletionController, StudentShowcasesController],
  providers: [ShowcasesService, ShowcaseDeletionService, AuditService],
})
export class ShowcasesModule {}
