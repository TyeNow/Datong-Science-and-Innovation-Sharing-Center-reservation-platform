import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import {
  AdminCancelDto,
  BatchReviewDto,
  CreateReservationDto,
  CreateWaitlistDto,
  ReservationReviewDto,
  UpdateRemarkDto,
} from "./dto/reservation.dto";
import { ReservationsService } from "./reservations.service";
import { ReservationWaitlistService } from "./reservation-waitlist.service";

@Controller("reservations")
export class ReservationsController {
  constructor(
    private readonly service: ReservationsService,
    private readonly waitlist: ReservationWaitlistService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.list(user, query);
  }

  // 静态路由必须声明在 :id 之前，否则会被当成路径参数吞掉。
  @Get("export")
  async exportCsv(
    @CurrentUser() user: AuthUser,
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response,
  ) {
    const csv = await this.service.exportCsv(user, query);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`预约台账_${stamp}.csv`)}`);
    res.send(csv);
  }

  @Post("batch-review")
  @Roles("admin")
  batchReview(@CurrentUser() user: AuthUser, @Body() dto: BatchReviewDto) {
    return this.service.batchReview(user, dto);
  }

  @Post()
  @Roles("admin", "teacher")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateReservationDto) {
    return this.service.create(user, dto);
  }

  // ---- 候补/排队（V2.9.5）：静态路由必须在 :id 之前，否则被路径参数吞掉 ----

  @Get("waitlist")
  waitlistList(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.waitlist.list(user, query);
  }

  @Post("waitlist")
  @Roles("admin", "teacher")
  waitlistJoin(@CurrentUser() user: AuthUser, @Body() dto: CreateWaitlistDto) {
    return this.waitlist.join(user, dto);
  }

  @Post("waitlist/:id/cancel")
  waitlistCancel(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.waitlist.cancel(user, id);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.get(user, id);
  }

  @Get(":id/detail")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.detail(user, id);
  }

  @Delete(":id")
  remove(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query("confirm") confirm?: string,
    @Query("reason") reason?: string,
  ) {
    return this.service.remove(user, id, confirm, reason);
  }

  /** 真删除记录（软删）。与上面的「取消」是两件事，前端分开两个按钮。 */
  @Delete(":id/record")
  @Roles("admin")
  purge(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.purge(user, id);
  }

  @Post(":id/approve")
  @Roles("admin")
  approve(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.approve(user, id);
  }

  @Post(":id/reject")
  @Roles("admin")
  reject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReservationReviewDto) {
    return this.service.reject(user, id, dto);
  }

  @Post(":id/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: AdminCancelDto) {
    return this.service.cancel(user, id, dto);
  }

  @Post(":id/complete")
  @Roles("admin")
  complete(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.complete(user, id);
  }

  @Post(":id/reopen")
  @Roles("admin")
  reopen(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.reopen(user, id);
  }

  @Patch(":id/remark")
  updateRemark(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: UpdateRemarkDto) {
    return this.service.updateRemark(user, id, dto);
  }
}
