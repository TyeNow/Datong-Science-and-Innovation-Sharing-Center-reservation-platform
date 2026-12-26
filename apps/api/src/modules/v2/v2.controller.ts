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
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import {
  CreateAssessmentDto,
  CreateCobuildDto,
  CreateProjectDto,
  CreateRecordDto,
  CreateScaleDto,
  CreateShareDto,
  CreateStatDto,
  QuickRecordDto,
  RelayProjectDto,
  ReviewCobuildDto,
  UpdateProjectDto,
  UpdateRecordDto,
} from "./dto/v2.dto";
import { V2Service } from "./v2.service";

/**
 * V2.0 科创成长证据平台。
 * 全部接口默认要求登录（全局 JwtAuthGuard）；家长分享报告是唯一 @Public 例外。
 * 静态路由一律声明在 :id 之前，避免被当成路径参数吞掉。
 */
@Controller("v2")
export class V2Controller {
  constructor(private readonly service: V2Service) {}

  @Get("meta")
  meta(@CurrentUser() user: AuthUser) {
    return this.service.meta(user);
  }

  // ---------------------------------------------------------------- 课题
  @Get("projects")
  projects(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.listProjects(user, q);
  }

  @Post("projects")
  createProject(@CurrentUser() user: AuthUser, @Body() dto: CreateProjectDto) {
    return this.service.createProject(user, dto);
  }

  @Get("projects/:id")
  project(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.getProject(user, id);
  }

  @Patch("projects/:id")
  updateProject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateProjectDto) {
    return this.service.updateProject(user, id, dto);
  }

  @Post("projects/:id/relay")
  relay(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: RelayProjectDto) {
    return this.service.relayProject(user, id, dto);
  }

  @Post("projects/:id/records")
  createRecord(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: CreateRecordDto) {
    return this.service.createRecord(user, id, dto);
  }

  // ---------------------------------------------------------------- 实验档案
  @Get("records/:id")
  record(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.getRecord(user, id);
  }

  @Patch("records/:id")
  updateRecord(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateRecordDto) {
    return this.service.updateRecord(user, id, dto);
  }

  @Get("records/:id/assessments")
  assessments(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.listAssessments(user, id);
  }

  // ---------------------------------------------------------------- 附件
  @Post("records/:id/attachments")
  @UseInterceptors(
    FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.service.uploadAttachment(user, id, file);
  }

  @Get("attachments/:id/file")
  async attachmentFile(@CurrentUser() user: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const { buffer, fileName, contentType } = await this.service.readAttachment(user, id);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }

  @Delete("attachments/:id")
  deleteAttachment(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.deleteAttachment(user, id);
  }

  // ---------------------------------------------------------------- 量规
  @Get("rubrics")
  rubrics() {
    return this.service.listRubrics();
  }

  @Post("rubrics/:id/publish")
  @Roles("admin")
  publishRubric(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.publishRubric(user, id);
  }

  // ---------------------------------------------------------------- 三方评分
  @Post("assessments")
  createAssessment(@CurrentUser() user: AuthUser, @Body() dto: CreateAssessmentDto) {
    return this.service.createAssessment(user, dto);
  }

  // ---------------------------------------------------------------- 前后测 / 汇总统计
  @Get("scales")
  scales(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.listScales(user, q);
  }

  @Post("scales")
  @Roles("admin", "teacher")
  createScale(@CurrentUser() user: AuthUser, @Body() dto: CreateScaleDto) {
    return this.service.createScale(user, dto);
  }

  @Get("stats")
  stats(@Query() q: Record<string, string | undefined>) {
    return this.service.listStats(q);
  }

  @Post("stats")
  @Roles("admin", "teacher")
  createStat(@CurrentUser() user: AuthUser, @Body() dto: CreateStatDto) {
    return this.service.createStat(user, dto);
  }

  // ---------------------------------------------------------------- 班级共建
  @Get("cobuild")
  cobuild(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.listCobuild(user, q);
  }

  @Post("cobuild")
  createCobuild(@CurrentUser() user: AuthUser, @Body() dto: CreateCobuildDto) {
    return this.service.createCobuild(user, dto);
  }

  @Post("cobuild/:id/review")
  @Roles("admin", "teacher")
  reviewCobuild(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReviewCobuildDto) {
    return this.service.reviewCobuild(user, id, dto);
  }

  // ---------------------------------------------------------------- 成长报告 / 家长分享
  @Get("report")
  report(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.reportFor(user, q.student_id, q.school_year);
  }

  @Post("report/share")
  createShare(@CurrentUser() user: AuthUser, @Body() dto: CreateShareDto) {
    return this.service.createShare(user, dto);
  }

  /** 家长限时只读链接：token 即凭证，数据库只存哈希。 */
  @Public()
  @Get("report/:token")
  publicReport(@Param("token") token: string) {
    return this.service.publicReport(token);
  }

  // ---------------------------------------------------------------- 小程序随手记
  @Get("quick-records")
  quickRecords(@CurrentUser() user: AuthUser) {
    return this.service.quickRecords(user);
  }

  @Post("quick-records")
  createQuickRecord(@CurrentUser() user: AuthUser, @Body() dto: QuickRecordDto) {
    return this.service.createQuickRecord(user, dto);
  }
}
