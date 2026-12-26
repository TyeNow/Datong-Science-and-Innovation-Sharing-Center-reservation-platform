import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { ClassRegistryService } from "./classes.service";
import { CreateClassDto, ListClassesQueryDto, UpdateClassDto } from "./dto/class.dto";

/**
 * 班级主表。
 *
 * 读接口对所有登录角色开放，但可见范围在 service 里按角色收窄：
 * 管理员看全部、教师只看自己带的班、学生只看自己所在班。
 * 写接口仅管理员。
 */
@Controller("classes")
export class ClassesController {
  constructor(private readonly service: ClassRegistryService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListClassesQueryDto) {
    return this.service.list(user, query);
  }

  /** 可选班级清单：教师首次登录选班级、后台下拉框用。 */
  @Get("options")
  options(@CurrentUser() user: AuthUser) {
    return this.service.options(user);
  }

  @Post()
  @Roles("admin")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateClassDto) {
    return this.service.create(user, dto);
  }

  @Patch(":id")
  @Roles("admin")
  update(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: UpdateClassDto,
  ) {
    return this.service.update(user, id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.remove(user, id);
  }
}
