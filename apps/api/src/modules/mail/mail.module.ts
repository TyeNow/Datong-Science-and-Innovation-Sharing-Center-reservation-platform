import { Module } from "@nestjs/common";
import { MailService } from "./mail.service";
import { MailAccountService } from "./mail-account.service";
import { MailController } from "./mail.controller";
import { MailNotifier } from "./mail-notifier";
import { MailReminderService } from "./mail-reminder.service";

/**
 * V2.1 · 邮件通道模块
 *
 * MailNotifier 是「业务侧唯一入口」：其他模块想发邮件，一律调它，
 * 不要直接用 MailService —— 这样限流、留痕、失败降级只有一处实现。
 */
@Module({
  controllers: [MailController],
  providers: [MailService, MailAccountService, MailNotifier, MailReminderService],
  exports: [MailService, MailNotifier],
})
export class MailModule {}
