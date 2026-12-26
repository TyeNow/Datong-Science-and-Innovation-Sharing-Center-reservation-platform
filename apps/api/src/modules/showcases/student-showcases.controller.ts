import { Body, Controller, Delete, Get, Param, Post, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { RequestPublicDto } from "./dto/showcase-public.dto";
import { ShowcasesService } from "./showcases.service";

/**
 * 学生查看自己名下成果 + 申请公开（V2.6.8 起学生不再自助发布）。
 *
 * 为什么单独挂一个控制器前缀：
 *  - /showcases 是教师 / 管理员后台资源，成果由他们创建并可指定归属学生；
 *  - 学生在自己的前缀下只能查看、申请公开、申请删除，不能创建成果；
 *  - 单独前缀让「谁能发、发的成果什么可见性」这两条规则一眼可查，也避免抢 /showcases/:id 的公开详情路由。
 *
 * 口径：
 *  - 学生名下的成果全部由教师 / 管理员代建；
 *  - 想公开要发起「申请公开」，由本班教师或管理员审核；
 *  - 删除走 showcase-deletion-requests 审核流，不在这里提供直删。
 */
/**
 * 路径参数里的 id 统一校验（同 /showcases）。
 * 少了这道管道，非法 id 会一路送到 Prisma 抛 22P02，最终变成 500。
 */
@UsePipes(new UuidParamPipe())
@Controller("student-showcases")
@Roles("student")
export class StudentShowcasesController {
  constructor(private readonly service: ShowcasesService) {}

  /** 我发布的成果（含未生效的历史数据，以及公开申请的审核状态）。 */
  @Get()
  mine(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.listMine(user, q);
  }

  /**
   * V2.6.8：学生不再拥有创建成果的入口。
   * 成果一律由教师 / 管理员在后台创建（可指定归属学生）；
   * 学生只能查看自己名下成果、申请公开、提交删除申请。
   * 原来的 POST /student-showcases 已移除，学生调用会得到 404/403。
   */

  /**
   * 申请公开：把自己的某条成果挂到审核队列。
   *
   * 路由顺序：必须声明在 @Get(":id") 之前，否则 "request-public" 会被 :id 吞掉。
   */
  @Post(":id/request-public")
  requestPublic(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: RequestPublicDto,
  ) {
    return this.service.requestPublic(user, id, dto);
  }

  /** 撤回申请：仅「待审核」状态可撤，撤回后回到「未申请」。 */
  @Delete(":id/request-public")
  cancelPublicRequest(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.cancelPublicRequest(user, id);
  }

  /** 我发布的某一条成果详情。 */
  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.detailOwned(user, id);
  }
}
