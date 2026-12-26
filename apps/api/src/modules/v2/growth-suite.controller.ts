import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors, UsePipes } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthUser } from '../../common/guards/auth.types';
import { UuidParamPipe } from '../../common/pipes/uuid-param.pipe';
import { GrowthSuiteService } from './growth-suite.service';
import { FunnelService } from './funnel.service';

type Q = Record<string, string | undefined>;

/**
 * V2.0 正式版 · 成长套件路由（灵感 1–7）
 *
 * 路径统一挂在 /v2-ext/suite 下，避免与既有 /v2-ext/* 路由冲突。
 * 公开端点只有一处：家长简报（凭 token）与实验室二维码页（凭实验室 id）。
 */
@UsePipes(new UuidParamPipe())
@Controller('v2-ext/suite')
export class GrowthSuiteController {
  constructor(
    private readonly service: GrowthSuiteService,
    private readonly funnel: FunnelService,
  ) {}

  // ---------------- 灵感 1：实验会话 ----------------

  @Get('sessions')
  listSessions(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listSessions(user, q);
  }

  @Get('sessions/:id')
  sessionDetail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.sessionDetail(user, id);
  }

  @Post('sessions/:id/checkin')
  checkin(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.checkin(user, id, body);
  }

  @Post('sessions/checkin-by-token')
  checkinByToken(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.checkinByToken(user, body);
  }

  /** V2.2 · 现场证据：上传签到照片，返回 key，签到时一并提交即入档。 */
  @Post('sessions/:id/checkin-images')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10, parts: 12 },
    }),
  )
  uploadCheckinImage(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.service.saveCheckinImage(user, id, file);
  }

  /** 现场照片读取：必须登录，且只能看自己（或自己学生）会话里的照片。 */
  @Get('checkin-images/:key')
  async checkinImage(@CurrentUser() user: AuthUser, @Param('key') key: string, @Res() res: Response) {
    const { buffer, contentType } = await this.service.readCheckinImage(user, key);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }

  @Post('sessions/:id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.completeSession(user, id, body);
  }

  @Post('sessions/:id/evidence')
  attachEvidence(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.attachEvidence(user, id, body);
  }

  @Post('sessions/by-reservation/:reservationId')
  ensureSession(@CurrentUser() user: AuthUser, @Param('reservationId') reservationId: string) {
    return this.service.ensureSessionByReservation(user, reservationId);
  }

  // ---------------- 灵感 2：成长时间线与快照 ----------------

  @Get('timeline')
  timeline(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.timeline(user, q);
  }

  @Post('snapshots')
  createSnapshot(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.createSnapshot(user, body);
  }

  // ---------------- 灵感 3：实验室数字孪生 ----------------

  @Get('lab-board')
  labBoard(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.labBoard(user, q);
  }

  @Get('lab-heatmap')
  labHeatmap(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.labHeatmap(user, q);
  }

  /** 智能时段推荐：冷门时段优先（V2.9.5）。 */
  @Get('recommend-slots')
  recommendSlots(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.recommendSlots(user, q);
  }

  @Get('equipment')
  listEquipment(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listEquipment(user, q);
  }

  @Post('equipment')
  saveEquipment(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.saveEquipment(user, body);
  }

  @Delete('equipment/:id')
  deleteEquipment(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteEquipment(user, id);
  }

  @Get('consumables')
  listConsumables(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listConsumables(user, q);
  }

  @Post('consumables')
  logConsumable(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.logConsumable(user, body);
  }

  @Post('consumables/:id/return')
  returnConsumable(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.returnConsumable(user, id);
  }

  @Get('safety-acks')
  safetyAcks(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.safetyAcks(user, q);
  }

  @Post('safety-acks')
  ackSafety(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.ackSafety(user, body);
  }

  // ---------------- 灵感 4：课题流程化 ----------------

  @Get('stages')
  listStages(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listStages(user, q);
  }

  @Post('stages/init/:projectId')
  initStages(@CurrentUser() user: AuthUser, @Param('projectId') projectId: string, @Body() body: Record<string, unknown>) {
    return this.service.initStages(user, projectId, body);
  }

  @Patch('stages/:id')
  reviewStage(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.reviewStage(user, id, body);
  }

  @Post('cobuild/:postId/promote')
  promoteCobuild(@CurrentUser() user: AuthUser, @Param('postId') postId: string, @Body() body: Record<string, unknown>) {
    return this.service.promoteCobuild(user, postId, body);
  }

  @Get('stage-templates')
  stageTemplates(@CurrentUser() user: AuthUser) {
    return this.service.stageTemplates(user);
  }

  // ---------------- 灵感 5：轻教研 ----------------

  @Get('comment-library')
  listComments(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listComments(user, q);
  }

  @Post('comment-library')
  saveComment(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.saveComment(user, body);
  }

  @Post('comment-library/:id/use')
  useComment(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.useComment(user, id);
  }

  @Delete('comment-library/:id')
  deleteComment(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteComment(user, id);
  }

  @Get('custom-rubrics')
  listCustomRubrics(@CurrentUser() user: AuthUser) {
    return this.service.listCustomRubrics(user);
  }

  @Post('custom-rubrics')
  saveCustomRubric(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.saveCustomRubric(user, body);
  }

  @Delete('custom-rubrics/:id')
  deleteCustomRubric(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteCustomRubric(user, id);
  }

  @Post('ai/draft-comment')
  draftComment(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.draftComment(user, body);
  }

  // ---------------- 灵感 6：家校与展示 ----------------

  @Get('digests')
  listDigests(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listDigests(user, q);
  }

  @Post('digests')
  ensureDigest(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.ensureDigest(user, body);
  }

  @Delete('digests/:id')
  deleteDigest(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteDigest(user, id);
  }

  /** 家长简报：凭 token，无需账号。 */
  @Public()
  @Get('digest/:token')
  digestContent(@Param('token') token: string) {
    return this.service.digestContent(token);
  }

  @Get('showcase/:showcaseId/evidence')
  showcaseEvidence(@CurrentUser() user: AuthUser, @Param('showcaseId') showcaseId: string) {
    return this.service.showcaseEvidence(user, showcaseId);
  }

  @Post('showcase/:showcaseId/evidence')
  attachShowcaseEvidence(
    @CurrentUser() user: AuthUser,
    @Param('showcaseId') showcaseId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.attachShowcaseEvidence(user, showcaseId, body);
  }

  @Delete('showcase-evidence/:id')
  detachShowcaseEvidence(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.detachShowcaseEvidence(user, id);
  }

  /** 实验室二维码内容：贴门口的码指向这个地址。 */
  @Public()
  @Get('lab/:labId/qr')
  labQrPayload(@Param('labId') labId: string) {
    return this.service.labQrPayload({ lab_id: labId });
  }

  // ---------------- 灵感 7：数据治理 ----------------

  /** 预约 → 成长 转化漏斗（V2.1）：回答"这系统沉淀了什么"。 */
  @Get('funnel')
  funnelView(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.funnel.funnel(user, { student_id: q.student_id, months: q.months });
  }

  /** V2.2 · 漏斗待办队列（H3）：把「卡在哪一环」列成可筛选、可跳转的清单。 */
  @Get('funnel/todos')
  funnelTodos(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.funnel.funnelTodos(user, {
      stage: q.stage,
      student_id: q.student_id,
      days: q.days,
      limit: q.limit,
    });
  }

  @Get('audit-timeline')
  auditTimeline(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.auditTimeline(user, q);
  }

  @Post('archives')
  archiveYear(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.archiveYear(user, body);
  }

  @Post('archives/restore')
  restoreYear(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.restoreYear(user, body);
  }

  @Get('exports')
  listExports(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listExports(user, q);
  }

  /** 一键导出成长档案。 */
  @Get('growth-export')
  exportGrowth(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.exportGrowth(user, q);
  }
}
