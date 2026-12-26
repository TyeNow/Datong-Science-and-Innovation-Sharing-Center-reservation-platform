import { Body, Controller, Get, Post } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { Errors } from "../../common/errors/app-error";
import { MailService } from "./mail.service";
import { MailAccountService } from "./mail-account.service";

/**
 * V2.1 · 邮箱绑定与通知开关
 *
 * 绑定流程（两步）：
 *   1. POST /mail/account/verify-code { email } → 给该邮箱发验证码
 *   2. POST /mail/account/verify { email, code } → 校验通过后写入并开启通知
 *
 * 为什么不用"填了邮箱就发"：任何人都能往系统里塞一个别人的邮箱，
 * 然后系统替他发通知——这既是骚扰，也是被拿来做邮件炸弹的入口。
 * 必须验证归属，邮箱才会被接受。
 */
@Controller("mail")
export class MailController {
  constructor(
    private readonly mail: MailService,
    private readonly account: MailAccountService,
  ) {}

  /** 通道状态：前端据此决定是否显示绑定入口（没配 SMTP 就别误导用户）。 */
  @Get("status")
  status() {
    return this.account.status();
  }

  /** 我当前的邮箱与通知开关。 */
  @Get("account")
  accountInfo(@CurrentUser() user: AuthUser) {
    return this.account.accountInfo(user);
  }

  /** 发送绑定验证码。 */
  @Post("account/verify-code")
  async sendCode(@CurrentUser() user: AuthUser, @Body() body: { email?: string }) {
    return this.account.sendVerifyCode(user, body?.email ?? "");
  }

  /** 校验验证码并完成绑定。 */
  @Post("account/verify")
  async verify(@CurrentUser() user: AuthUser, @Body() body: { email?: string; code?: string }) {
    return this.account.verify(user, body?.email ?? "", body?.code ?? "");
  }

  /** 只关闭通知（邮箱保留）。 */
  @Post("account/disable")
  async disable(@CurrentUser() user: AuthUser) {
    return this.account.disable(user);
  }

  /** 管理员看邮件投递情况（谁没收到）。 */
  @Get("deliveries")
  deliveries(@CurrentUser() user: AuthUser) {
    if (user.role !== "admin") throw Errors.forbidden("仅管理员可查看邮件投递记录");
    return this.mail.listDeliveries();
  }

  /** 管理员手动重发一封（针对发送失败的）。 */
  @Post("deliveries/retry")
  async retry(@CurrentUser() user: AuthUser, @Body() body: { id?: string }) {
    if (user.role !== "admin") throw Errors.forbidden("仅管理员可重发邮件");
    return this.mail.retryDelivery(body?.id ?? "");
  }
}
