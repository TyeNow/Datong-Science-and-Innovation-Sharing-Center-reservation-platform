import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { MinorConsentService } from "./minor-consent.service";

type Q = Record<string, string | undefined>;

/**
 * V2.4 · 未成年人授权完整闭环（灵感 5）
 *
 * 路径挂在 /v2-ext/consent 下。
 *
 * 公开端点只有一处：家长凭一次性链接查看 / 签署 / 撤回授权。
 * 家长没有账号，凭链接操作 —— 这是现状下唯一可行的方式。
 */
@Controller("v2-ext/consent")
export class MinorConsentController {
  constructor(private readonly consent: MinorConsentService) {}

  // ---------------- 管理端 ----------------

  /** 授权列表。学生只看自己的。 */
  @Get("records")
  list(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.consent.list(user, q);
  }

  /** 单条授权详情（含事件流水）。 */
  @Get("records/:id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.consent.detail(user, id);
  }

  /** 总览：授权分布、待核验、即将到期、风险学生。 */
  @Get("overview")
  overview(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.consent.overview(user, q);
  }

  /** 批量核验队列：待签署 / 已签署待核验。 */
  @Get("queue")
  queue(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.consent.queue(user, q);
  }

  /** 登记一条授权（发起），生成家长一次性链接。 */
  @Post("records")
  create(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.consent.create(user, body);
  }

  /** 核验通过。 */
  @Patch("records/:id/verify")
  verify(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.consent.verify(user, id, body);
  }

  /** 驳回。 */
  @Patch("records/:id/reject")
  reject(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.consent.reject(user, id, body);
  }

  /** 批量核验：一次处理多条，单条失败不影响其它条。 */
  @Post("batch-verify")
  batchVerify(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.consent.batchVerify(user, body);
  }

  /** 管理员代为撤回（监护人线下提出）。 */
  @Patch("records/:id/revoke")
  revoke(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.consent.revoke(user, id, body);
  }

  /** 手动触发到期扫描（定时任务也会自动跑）。 */
  @Post("scan-expiry")
  scanExpiry(@CurrentUser() user: AuthUser) {
    return this.consent.scanExpiry(user);
  }

  // ---------------- 家长端（免账号，凭 token） ----------------

  /** 家长查看授权书与当前状态。 */
  @Public()
  @Get("public/:token")
  publicView(@Param("token") token: string) {
    return this.consent.publicView(token);
  }

  /** 授权条款清单。 */
  @Public()
  @Get("agreement")
  agreement() {
    return this.consent.agreementItems();
  }

  /** 家长电子签署。 */
  @Public()
  @Post("public/:token/sign")
  sign(@Param("token") token: string, @Body() body: Record<string, unknown>) {
    return this.consent.sign(token, body);
  }

  /** 家长撤回授权 —— 撤回后公开内容自动收回。 */
  @Public()
  @Post("public/:token/revoke")
  revokeByToken(@Param("token") token: string, @Body() body: Record<string, unknown>) {
    return this.consent.revokeByToken(token, body);
  }
}
