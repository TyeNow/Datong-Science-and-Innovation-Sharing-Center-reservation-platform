import { Controller, Get, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { ConflictCalendarService } from "./conflict-calendar.service";

type Q = Record<string, string | undefined>;

/**
 * V2.9 · 冲突日历
 *
 * 三角色（学生 / 教师 / 实验员）共用的实验室占用与冲突视图。
 * 挂在全局 JwtAuthGuard 之下——公开首页匿名点击会引导登录，
 * 登录后三种角色都能打开，符合「学生、老师、实验员均可点击」的要求。
 *
 *   GET  meta                              楼层 / 节次 / 状态色板 / 是否显示姓名
 *   GET  matrix?date=&days=&building=&lab_id=&period_id=
 *                                          指定日期（可连续多日）的实验室×节次占用与冲突矩阵
 */
@UsePipes(new UuidParamPipe())
@Controller("v2-ext/conflict-calendar")
export class ConflictCalendarController {
  constructor(private readonly service: ConflictCalendarService) {}

  @Get("meta")
  meta(@CurrentUser() user: AuthUser) {
    return this.service.meta(user);
  }

  @Get("matrix")
  matrix(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.matrix(user, q);
  }
}
