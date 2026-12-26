import { Body, Controller, Delete, Get, Param, Post, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { LabFloorPlanService } from "./lab-floor-plan.service";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

/**
 * V2.4 · 实验室实时占用平面图（灵感 8）
 *
 * 路径挂在 /v2-ext/lab-floor-plan 下：
 *   GET    plans              各层楼底图 + 实时占用热区（所有角色可读）
 *   POST   plans              保存底图（教师/管理员）
 *   DELETE plans/:id          删除底图，回到自动排布（教师/管理员）
 *   POST   snapshot           落一份占用快照（教师/管理员）
 *   GET    history            最近占用快照
 *   GET    labs/:id/status    回显场地开放状态与临时标记（管理员）
 *   POST   labs/:id/status    直接设置状态（管理员）
 *   DELETE labs/:id/status    清除临时标记（管理员）
 */
@UsePipes(new UuidParamPipe())
@Controller("v2-ext/lab-floor-plan")
export class LabFloorPlanController {
  constructor(private readonly service: LabFloorPlanService) {}

  @Get("plans")
  listPlans(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listPlans(user, q);
  }

  @Post("plans")
  savePlan(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.savePlan(user, body);
  }

  @Delete("plans/:id")
  removePlan(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.removePlan(user, id);
  }

  @Post("snapshot")
  snapshot(@CurrentUser() user: AuthUser) {
    return this.service.snapshot(user);
  }

  @Get("history")
  history(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.history(user, q);
  }

  @Get("labs/:id/status")
  @Roles("admin")
  getLabStatus(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.getLabStatus(user, id);
  }

  @Post("labs/:id/status")
  @Roles("admin")
  setLabStatus(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: Row) {
    return this.service.setLabStatus(user, id, body);
  }

  @Delete("labs/:id/status")
  @Roles("admin")
  clearLabStatus(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.clearLabStatus(user, id);
  }
}
