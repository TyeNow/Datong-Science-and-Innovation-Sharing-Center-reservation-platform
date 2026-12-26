import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { ActivitiesService } from "./activities.service";
import {
  ChangeStatusDto,
  SaveActivityNoticeDto,
  SubmitActivityDto,
} from "./dto/activity.dto";

/**
 * 活动与比赛：
 *  - 通知列表/详情按登录角色隔离可见性（teacher/student/both）与状态；
 *  - 管理接口仅管理员；提交仅学生；附件下载仅管理员。
 * 静态路由（submissions / download）必须声明在 :id 之前。
 */
@Controller("activities")
export class ActivitiesController {
  constructor(private readonly service: ActivitiesService) {}

  @Get()
  listVisible(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.listVisible(user, query);
  }

  @Get("submissions")
  @Roles("admin")
  listSubmissions(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.listSubmissions(user, query);
  }

  @Get("submissions/:id/file/:key")
  @Roles("admin")
  async downloadAttachment(
    @CurrentUser() user: AuthUser,
    @Param("id") _id: string,
    @Param("key") key: string,
    @Res() res: Response,
  ) {
    const { buffer, contentType } = await this.service.downloadAttachment(user, key);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", "attachment");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }

  @Delete("submissions/:id")
  @Roles("admin")
  removeSubmissionByAdmin(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.removeSubmissionByAdmin(user, id);
  }

  @Post()
  @Roles("admin")
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveActivityNoticeDto) {
    return this.service.create(user, dto);
  }

  /** 通知附件下载：按通知可见性放行（学生可下载实验员挂的参赛表格）。 */
  @Get(":id/file/:key")
  async downloadNoticeFile(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("key") key: string,
    @Res() res: Response,
  ) {
    const { buffer, contentType, fileName } = await this.service.downloadNoticeFile(user, id, key);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }

  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.detail(user, id);
  }

  @Patch(":id")
  @Roles("admin")
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: SaveActivityNoticeDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(":id/status")
  @Roles("admin")
  changeStatus(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ChangeStatusDto) {
    return this.service.changeStatus(user, id, dto.status);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.remove(user, id);
  }

  /** 学生提交 / 编辑 / 删除自己的参赛信息。 */
  @Post(":id/submissions")
  @Roles("student")
  submit(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: SubmitActivityDto) {
    return this.service.submit(user, id, dto);
  }

  @Patch(":id/submissions")
  @Roles("student")
  updateSubmission(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: SubmitActivityDto) {
    return this.service.updateSubmission(user, id, dto);
  }

  @Delete(":id/submissions")
  @Roles("student")
  removeSubmission(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.removeSubmission(user, id);
  }
}
