import { Module } from "@nestjs/common";
import { AuditService } from "../audit-logs/audit.service";
import { MailModule } from "../mail/mail.module";
import { UsersController } from "./users.controller";
import { UsersRepository } from "./users.repository";
import { UsersService } from "./users.service";

@Module({
  imports: [MailModule],
  controllers: [UsersController],
  providers: [UsersService, UsersRepository, AuditService],
  exports: [UsersService],
})
export class UsersModule {}
