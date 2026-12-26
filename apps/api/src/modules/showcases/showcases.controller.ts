import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public, OptionalAuth } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateShowcaseDto, RejectShowcaseDto, UpdateShowcaseDto } from "./dto/showcase.dto";
import { ShowcaseBatchDto } from "./dto/showcase-batch.dto";
import { ReviewPublicDto } from "./dto/showcase-public.dto";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { ShowcasesService } from "./showcases.service";

/**
 * 路径参数里的 id 统一校验。
 * 没有这道管道时，`/showcases/None` 这类非法 id 会一路送到 Prisma，
 * 抛「invalid input syntax for type uuid」最终变成 500 —— 用户看到的是
 * 「服务器内部错误」而不是「记录不存在」。改成 400 更准确。
 */
@UsePipes(new UuidParamPipe())
@Controller("showcases")
export class ShowcasesController {
  constructor(private readonly service: ShowcasesService) {}

  /**
   * 公开成果列表（首页成果墙）：匿名可读，只出已发布且通过 publicGate 的条目。
   * V2.9.9：补回 @Public() —— 之前缺这个装饰器，匿名访问被全局守卫拦成 401，
   * 前端学生页的公开成果墙就掉进 catch 兜底，把「我的成果」的旧数据误显示成公开列表。
   */
  @Public()
  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    return this.service.list(query);
  }

  /** 后台管理列表：含草稿/待审/已下架，仅管理员可读。必须声明在 :id 之前。 */
  @Get("admin")
  @Roles("admin")
  listAll(@Query() query: Record<string, string | undefined>) {
    return this.service.list(query, true);
  }

  /**
   * 待公开审核列表：学生勾了「申请公开」的成果。
   *
   * 路由顺序：必须声明在 @Get(":id") 之前，否则 "review" 会被 :id 吞掉。
   *
   * 权限：教师只返回本班学生的（teacher_classes → users.class_id），
   * 管理员返回全部。
   */
  @Get("review")
  @Roles("admin", "teacher")
  listReview(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.listPublicReview(user, query);
  }

  /**
   * 学生成果列表：教师看本班学生全部成果（不只是待审核的），管理员看全部。
   * 同样必须声明在 @Get(":id") 之前。
   */
  @Get("students")
  @Roles("admin", "teacher")
  listStudents(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.listStudentShowcases(user, query);
  }

  /**
   * 新建成果。
   *
   * 管理员与教师都能建，且可以指定归属学生（author_id）——
   * 老师替学生记录成果是常见场景，但教师只能给本班学生记。
   * 不传 author_id 就是平台级成果，直接进首页成果墙。
   */
  @Post()
  @Roles("admin", "teacher")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateShowcaseDto) {
    return this.service.create(user, dto);
  }

  /**
   * 按登录角色的可见范围读一条成果详情（成果模块权限收口）。
   *
   * 三档可见范围，越权一律 404（不泄露条目是否存在）：
   *  - 管理员 → 全部未删除条目（含草稿 / 待审 / 未公开）；
   *  - 教师   → 只看 teacher_classes 班级下的学生（其负责学生）的成果；
   *  - 学生   → 只看 author_id = 自己的成果；
   *  - 未登录 → 只等同公开详情（已发布 + 公开申请通过或平台成果 + 互联网公开 + 授权合规）。
   *
   * 必须声明在 @Get(":id") 之前，否则 "for-me" 会被 :id 吞掉。
   */
  @OptionalAuth()
  @Get(":id/for-me")
  forMe(@CurrentUser() user: AuthUser | undefined, @Param("id") id: string) {
    return this.service.detailForActor(user ?? null, id);
  }

  /** 博客详情页，匿名可读；未发布 / 非互联网公开的条目一律 404。 */
  @Public()
  @Get(":id")
  detail(@Param("id") id: string) {
    return this.service.detail(id);
  }

  @Patch(":id")
  @Roles("admin")
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateShowcaseDto) {
    return this.service.update(user, id, dto);
  }

  @Post("batch")
  @Roles("admin")
  batch(@CurrentUser() user: AuthUser, @Body() dto: ShowcaseBatchDto) {
    return this.service.batch(user, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.remove(user, id);
  }

  @Post(":id/publish")
  @Roles("admin")
  publish(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.publish(user, id);
  }

  @Post(":id/unpublish")
  @Roles("admin")
  unpublish(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.unpublish(user, id);
  }

  @Post(":id/reject")
  @Roles("admin")
  reject(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: RejectShowcaseDto,
  ) {
    return this.service.reject(user, id, dto);
  }

  /**
   * 审核学生成果的公开申请。
   *
   * 权限：教师只能审本班学生（teacher_classes → users.class_id）的申请，
   * 管理员能审全部；学生一律 403。
   * 只有 public_request = pending 的条目能审。
   */
  @Post(":id/review-public")
  @Roles("admin", "teacher")
  reviewPublic(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: ReviewPublicDto,
  ) {
    return this.service.reviewPublic(user, id, dto);
  }
}
