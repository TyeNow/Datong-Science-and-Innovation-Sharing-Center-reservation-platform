import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { ParentFeedbackService } from "./parent-feedback.service";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

/**
 * V2.4 · 家长端反馈回传（灵感 7）
 *
 * 路径挂在 /v2-ext/parent-feedback 下。
 * 家长端接口（/public/:token）无需登录，其余需要登录。
 */
@UsePipes(new UuidParamPipe())
@Controller("v2-ext/parent-feedback")
export class ParentFeedbackController {
  constructor(private readonly service: ParentFeedbackService) {}

  // ---------------- 家长链接 ----------------

  @Get("subscriptions")
  listSubscriptions(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listSubscriptions(user, q);
  }

  /** 设置有效期与启停。 */
  @Patch("subscriptions/:id")
  updateSubscription(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.updateSubscription(user, id, body);
  }

  // ---------------- 可见性配置 ----------------

  // 注意：GET 不能用 @Body() —— GET 请求没有请求体，
  // 那样写 body 会是 undefined，前端一调就 500。查询参数一律走 @Query()。
  @Get("visibility")
  getVisibility(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.getVisibility(user, q);
  }

  @Post("visibility")
  setVisibility(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.setVisibility(user, body);
  }

  @Post("visibility/batch")
  setVisibilityBatch(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.setVisibilityBatch(user, body);
  }

  // ---------------- 回执 ----------------

  @Get("feedback")
  listFeedback(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listFeedback(user, q);
  }

  @Post("feedback/:id/read")
  markRead(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.markRead(user, id);
  }

  @Delete("feedback/:id")
  removeFeedback(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.removeFeedback(user, id);
  }

  // ---------------- 概览 ----------------

  @Post("overview")
  overview(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.overview(user, body);
  }

  // ---------------- 家长端（免账号） ----------------

  /** 家长看到的简报（按可见性裁剪）。 */
  @Public()
  @Get("public/:token")
  digest(@Param("token") token: string) {
    return this.service.digestContent(token);
  }

  /** 家长写回执。 */
  @Public()
  @Post("public/:token/feedback")
  submitFeedback(@Param("token") token: string, @Body() body: Row) {
    return this.service.submitFeedback(token, body);
  }
}
