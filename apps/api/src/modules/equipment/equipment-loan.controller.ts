import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/guards/auth.types';
import { EquipmentLoanService } from './equipment-loan.service';

type Q = Record<string, string | undefined>;

/**
 * V2.4 · 器材领用 — 归还 — 损耗闭环
 *
 * 单独挂前缀的理由：领用是一个有生命周期的业务对象（借用 → 归还 → 损耗登记），
 * 和「器材主数据维护」是两件事，混在 /equipment 下会让接口语义变糊。
 *
 * 权限：
 *  - 学生：领用（限自己）、归还自己借的、读自己的领用单；
 *  - 教师：代学生领用/归还、库存台账、待办；
 *  - 管理员：全部 + 阈值维护。
 */
@Controller('equipment-loans')
export class EquipmentLoanController {
  constructor(private readonly service: EquipmentLoanService) {}

  /** 领用单列表。 */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.list(user, q);
  }

  /** 库存台账：数量、可用数、损耗与低库存标记。 */
  @Get('stock')
  @Roles('admin', 'teacher')
  stock(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.stock(user, q);
  }

  /** 器材待办：低库存 + 超期未归还。 */
  @Get('pending')
  @Roles('admin', 'teacher')
  pending(@CurrentUser() user: AuthUser) {
    return this.service.pending(user);
  }

  /** 领用（借用）。学生领的是自己的，教师可代领。 */
  @Post()
  borrow(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.borrow(user, body);
  }

  /** 归还：登记完好 / 损坏 / 缺失。 */
  @Post(':id/return')
  returnLoan(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.returnLoan(user, id, body);
  }

  /** 设置库存告警阈值（0 = 不提醒）。 */
  @Roles('admin', 'teacher')
  @Post('links/:linkId/threshold')
  setThreshold(
    @CurrentUser() user: AuthUser,
    @Param('linkId') linkId: string,
    @Body() body: { threshold?: number },
  ) {
    return this.service.setThreshold(user, linkId, body.threshold ?? 0);
  }
}
