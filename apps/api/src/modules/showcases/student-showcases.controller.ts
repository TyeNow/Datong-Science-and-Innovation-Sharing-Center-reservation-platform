import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateShowcaseDto } from "./dto/showcase.dto";
import { ShowcasesService } from "./showcases.service";

/**
 * 学生自助发布成果（V2.3 补齐 F1「发布免审」）。
 *
 * 为什么单独挂一个控制器前缀：
 *  - /showcases 是管理员后台资源，创建入口带 @Roles("admin")；
 *  - 学生自助发布必须绕过角色限制但保留全部内容清洗（同一套 cleanHtml / cleanBlocks）；
 *  - 单独前缀让「谁能发、发的成果什么可见性」这两条规则一眼可查，也避免抢 /showcases/:id 的公开详情路由。
 *
 * 口径：
 *  - 发布免审：状态直接 published，学生自己就能看到自己的成果生效；
 *  - 可见性强制 school_only：学生无权把成果直接挂到外网；
 *  - 删除仍走 showcase-deletion-requests 审核流，不在这里提供直删。
 */
@Controller("student-showcases")
@Roles("student")
export class StudentShowcasesController {
  constructor(private readonly service: ShowcasesService) {}

  /** 我发布的成果（含未生效的历史数据）。 */
  @Get()
  mine(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.listMine(user, q);
  }

  /** 发布（免审生效）。 */
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateShowcaseDto) {
    return this.service.createByStudent(user, dto);
  }

  /** 我发布的某一条成果详情。 */
  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.detailOwned(user, id);
  }
}
