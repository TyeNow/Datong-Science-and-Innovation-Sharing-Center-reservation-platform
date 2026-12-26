import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Res, UsePipes } from "@nestjs/common";
import type { Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { AuthUser } from "../../common/guards/auth.types";
import { V2ExtService } from "./v2-ext.service";

type Q = Record<string, string | undefined>;
type BodyRow = Record<string, unknown>;

/**
 * V2.0 增强层：全部接口默认要求登录（全局 JwtAuthGuard）。
 * 与 V2Controller 分开注册，保证原有十个 V2 接口零改动、零回归。
 * 静态路由一律声明在 :id 之前。
 */
@Controller("v2-ext")
@UsePipes(new UuidParamPipe())
export class V2ExtController {
  constructor(private readonly ext: V2ExtService) {}

  // 总览 / 横向
  @Get("overview")
  overview(@CurrentUser() user: AuthUser) {
    return this.ext.overview(user);
  }
  @Get("search")
  search(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.globalSearch(user, q);
  }
  @Get("feed")
  feed(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.listFeed(user, q);
  }
  @Post("notifications/read")
  markRead(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.markNoticesRead(user, body);
  }
  @Get("ping")
  ping(@CurrentUser() user: AuthUser) {
    return this.ext.ping(user);
  }

  // 课题档案
  @Get("projects")
  projects(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.listProjects(user, q);
  }
  @Patch("projects/:id")
  patchProject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.patchProject(user, id, body);
  }
  @Delete("projects/:id")
  deleteProject(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteProject(user, id);
  }
  @Put("projects/:id/tags")
  setTags(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.setTags(user, id, body);
  }
  @Get("projects/:id/milestones")
  milestones(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.milestones(user, id);
  }
  @Post("projects/:id/milestones")
  createMilestone(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.createMilestone(user, id, body);
  }
  @Patch("projects/:id/milestones/:mid")
  patchMilestone(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("mid") mid: string,
    @Body() body: BodyRow,
  ) {
    return this.ext.patchMilestone(user, id, mid, body);
  }
  @Delete("projects/:id/milestones/:mid")
  deleteMilestone(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("mid") mid: string) {
    return this.ext.deleteMilestone(user, id, mid);
  }
  @Post("projects/:id/duplicate")
  duplicate(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.duplicateProject(user, id);
  }
  @Get("projects/:id/export")
  exportProject(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.exportProject(user, id);
  }

  // 通用评论 / 点赞
  @Get("comments")
  comments(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.comments(user, q);
  }
  @Post("comments")
  addComment(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.addComment(user, body);
  }
  @Delete("comments/:id")
  deleteComment(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteComment(user, id);
  }
  @Post("reactions/toggle")
  toggleReaction(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.toggleReaction(user, body);
  }

  // 随手记
  @Get("quick")
  quick(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.quickTimeline(user, q);
  }
  @Get("quick/stats")
  quickStats(@CurrentUser() user: AuthUser) {
    return this.ext.quickStats(user);
  }
  @Patch("quick/:id")
  patchQuick(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.patchQuick(user, id, body);
  }
  @Post("quick/:id/promote")
  promoteQuick(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.promoteQuick(user, id, body);
  }
  @Delete("quick/:id")
  deleteQuick(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteQuick(user, id);
  }

  // 班级共建
  @Get("cobuild")
  cobuild(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.cobuildList(user, q);
  }
  @Post("cobuild/batch-review")
  cobuildBatch(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.cobuildBatchReview(user, body);
  }
  @Patch("cobuild/:id/flag")
  cobuildFlag(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.cobuildFlag(user, id, body);
  }
  @Patch("cobuild/:id")
  updateCobuild(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.updateCobuild(user, id, body);
  }
  @Delete("cobuild/:id")
  deleteCobuild(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteCobuild(user, id);
  }

  // 量表统计
  @Get("scale-templates")
  scaleTemplates() {
    return this.ext.scaleTemplates();
  }
  @Post("scale-templates")
  createTemplate(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.createScaleTemplate(user, body);
  }
  @Delete("scale-templates/:id")
  deleteTemplate(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteScaleTemplate(user, id);
  }
  @Post("scales/batch")
  scaleBatch(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.scaleBatch(user, body);
  }
  @Get("scales/records")
  scaleRecords(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.listScaleRecords(user, q);
  }
  @Delete("scales/records/:id")
  deleteScaleResult(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteScaleResult(user, id);
  }
  @Get("scales/analytics")
  analytics(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.scaleAnalytics(user, q);
  }
  @Get("scales/export")
  async scaleExport(@CurrentUser() user: AuthUser, @Query() q: Q, @Res() res: Response) {
    const csv = await this.ext.scaleExport(user, q);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`量表数据_${new Date().toISOString().slice(0, 10)}.csv`)}`,
    );
    res.send(csv);
  }
  @Patch("stats/:id")
  patchStat(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.patchStat(user, id, body);
  }
  @Delete("stats/:id")
  deleteStat(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteStat(user, id);
  }

  // 成长报告
  @Get("report/sections")
  reportSections(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.reportSections(user, q);
  }
  @Put("report/sections")
  saveSection(@CurrentUser() user: AuthUser, @Body() body: BodyRow) {
    return this.ext.saveReportSection(user, body);
  }
  @Delete("report/sections/:id")
  deleteSection(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteReportSection(user, id);
  }
  @Get("report/full")
  fullReport(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.fullReport(user, q);
  }
  @Get("shares")
  shares(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.ext.shares(user, q);
  }
  @Post("shares/:id/action")
  shareAction(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: BodyRow) {
    return this.ext.shareAction(user, id, body);
  }
  @Delete("shares/:id")
  deleteShare(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.ext.deleteShare(user, id);
  }
}
