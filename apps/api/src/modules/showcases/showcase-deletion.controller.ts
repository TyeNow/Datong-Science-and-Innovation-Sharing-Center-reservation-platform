import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateDeletionRequestDto, ReviewDeletionRequestDto } from "./showcase-deletion.dto";
import { ShowcaseDeletionService } from "./showcase-deletion.service";

/**
 * 成果删除申请：提交入口对所有登录用户开放（学生侧主要用它），
 * 审核入口只对老师 / 实验员 / 管理员开放。
 *
 * 单独挂一个控制器前缀，避免和 /showcases/:id 的公开详情路由抢路径。
 */
@Controller("showcase-deletion-requests")
export class ShowcaseDeletionController {
  constructor(private readonly service: ShowcaseDeletionService) {}

  @Post()
  submit(@CurrentUser() user: AuthUser, @Body() dto: CreateDeletionRequestDto) {
    return this.service.submit(user, dto);
  }

  /** 待审 / 已通过 / 已驳回列表。学生自动只看自己的申请。 */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.list(user, q);
  }

  /** 学生页按成果查「是否已有待审删除申请」。 */
  @Get("by-showcase/:showcaseId")
  pendingFor(@CurrentUser() user: AuthUser, @Param("showcaseId") showcaseId: string) {
    return this.service.pendingFor(user, showcaseId);
  }

  @Roles("teacher", "admin")
  @Post(":id/review")
  // 审核是「动作」而不是「创建资源」，返回 200 而不是 POST 默认的 201。
  @HttpCode(200)
  review(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: ReviewDeletionRequestDto,
  ) {
    return this.service.review(user, id, dto);
  }
}
