import { Body, Controller, Get, Param, Post, Put } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { ClassRegistryService } from "./classes.service";
import { AssignTeacherClassesDto } from "./dto/teacher-class.dto";

/**
 * 管理员视角：设置某个老师的任教班级。
 *
 * 挂在 users 下是因为它就是「账号与权限」页的一部分 —— 老师的班级归属
 * 属于人事信息，不是班级主表自己的字段。
 */
@Controller("users/:id/teacher-classes")
export class TeacherClassesController {
  constructor(private readonly service: ClassRegistryService) {}

  /** 管理员看任意人；教师只能看自己。 */
  @Get()
  list(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.listTeacherClasses(user, id);
  }

  /** 整体替换该教师的班级归属。仅管理员。 */
  @Put()
  @Roles("admin")
  assign(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: AssignTeacherClassesDto,
  ) {
    return this.service.assign(user, id, dto);
  }
}

/**
 * 老师视角：自己选任教班级、自己确认。
 *
 * 单独拆一个控制器是因为「管理员替别人设」和「老师自己设」权限完全相反，
 * 放在同一个控制器里靠方法级 @Roles 覆盖反而容易看错。
 */
@Controller("me/teacher-classes")
export class MyTeacherClassesController {
  constructor(private readonly service: ClassRegistryService) {}

  /** 老师自己选班（首次登录改密时走这条）。已确认过的不能再改。 */
  @Put()
  @Roles("teacher")
  setOwn(@CurrentUser() user: AuthUser, @Body() dto: AssignTeacherClassesDto) {
    return this.service.setOwn(user, dto);
  }

  /** 老师确认自己的归属：确认即锁定，之后只有管理员能改。 */
  @Post("confirm")
  @Roles("teacher")
  confirm(@CurrentUser() user: AuthUser) {
    return this.service.confirmOwn(user);
  }
}
