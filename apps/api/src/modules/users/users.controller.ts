import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateUserDto, ImportUsersDto, RejectRegistrationDto, UpdateUserDto } from "./dto/user.dto";
import { RejectNicknameDto } from "./dto/nickname-review.dto";
import { RegistrationBatchDto } from "./dto/user-batch.dto";
import { UserPermissionBatchDto } from "./dto/user-permission.dto";
import { UsersService } from "./users.service";

@Controller("users")
@Roles("admin")
export class UsersController {
  constructor(private readonly service: UsersService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    return this.service.list(query);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateUserDto) {
    return this.service.create(user, dto);
  }

  @Post("import")
  importRows(@CurrentUser() user: AuthUser, @Body() dto: ImportUsersDto) {
    return this.service.importRows(user, dto);
  }

  /** 账号与权限设置：批量改角色 / 启停 / 强制下线 / 删除 */
  @Post("batch")
  batchPermissions(@CurrentUser() user: AuthUser, @Body() dto: UserPermissionBatchDto) {
    return this.service.batchPermissions(user, dto);
  }

  /** 教师代学生提交实验申请时用。方法级角色覆盖类级 admin 限制。 */
  @Get("students/search")
  @Roles("admin", "teacher")
  searchStudents(@Query("q") q?: string) {
    return this.service.searchStudents(q);
  }

  /** 昵称审核（管理员）：列表 / 通过 / 驳回。 */
  @Get("nickname-requests")
  nicknameRequests(@Query() query: Record<string, string | undefined>) {
    return this.service.listNicknameRequests(query);
  }

  @Post("nickname-requests/:id/approve")
  approveNickname(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.approveNickname(user, id);
  }

  @Post("nickname-requests/:id/reject")
  rejectNickname(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: RejectNicknameDto,
  ) {
    return this.service.rejectNickname(user, id, dto);
  }

  @Get("registrations")
  registrations(@Query() query: Record<string, string | undefined>) {
    return this.service.listRegistrations(query);
  }

  @Post("registrations/batch")
  batchReview(@CurrentUser() user: AuthUser, @Body() dto: RegistrationBatchDto) {
    return this.service.batchReview(user, dto);
  }

  @Post("registrations/:id/approve")
  approveRegistration(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.approveRegistration(user, id);
  }

  @Post("registrations/:id/reject")
  rejectRegistration(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: RejectRegistrationDto,
  ) {
    return this.service.rejectRegistration(user, id, dto);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.service.get(id);
  }

  @Patch(":id")
  patch(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateUserDto) {
    return this.service.patch(user, id, dto);
  }

  @Delete(":id")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.remove(user, id);
  }
}
