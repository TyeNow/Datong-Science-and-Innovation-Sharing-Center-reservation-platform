import { Body, Controller, Get, Param, Post, Query, UsePipes } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/guards/auth.types';
import { UuidParamPipe } from '../../common/pipes/uuid-param.pipe';
import { SafetyCheckService } from './safety-check.service';

/**
 * V2.4 · 实验前安全检查表
 *
 * 单独挂一个控制器前缀的理由：
 *  - 检查项定义（管理员维护）与会话确认（师生使用）是两类权限，混在一个控制器里容易看错；
 *  - 「安全」这个词在路由上要显眼，将来加安全相关功能时有个明确的归属位置。
 */
@UsePipes(new UuidParamPipe())
@Controller('v2-ext/safety-checks')
export class SafetyCheckController {
  constructor(private readonly service: SafetyCheckService) {}

  // ---------------- 检查项定义（管理员） ----------------

  /** 某实验室的检查清单：已维护的取维护结果，未维护的按危险标签即时生成。 */
  @Get('labs/:labId/items')
  labItems(@Param('labId') labId: string) {
    return this.service.checklistForLab(labId).then((items) => ({ items }));
  }

  /** 管理员维护检查项：整体覆盖式保存，缺失的项按停用处理。 */
  @Roles('admin')
  @Post('labs/:labId/items')
  saveLabItems(
    @CurrentUser() user: AuthUser,
    @Param('labId') labId: string,
    @Body() body: { items?: Array<{ key: string; label?: string; hint?: string; blocking?: boolean; active?: boolean }> },
  ) {
    return this.service.saveItems(user, labId, body.items ?? []);
  }

  // ---------------- 会话确认（师生） ----------------

  /** 会话的安全检查清单与当前确认状态。 */
  @Get('sessions/:sessionId')
  sessionChecklist(@CurrentUser() user: AuthUser, @Param('sessionId') sessionId: string) {
    return this.service.sessionChecklist(user, sessionId);
  }

  /** 逐项确认（可一次提交多项，弱网现场或教师代签时批量补录）。 */
  @Post('sessions/:sessionId/confirm')
  confirm(
    @CurrentUser() user: AuthUser,
    @Param('sessionId') sessionId: string,
    @Body() body: { items?: Array<{ key: string; checked?: boolean; note?: string }> },
  ) {
    return this.service.confirm(user, sessionId, body);
  }

  /** 漏斗用：进行中但安全检查未完成的会话。 */
  @Roles('teacher', 'admin')
  @Get('pending')
  pending(@Query('limit') limit?: string) {
    const n = Math.min(200, Math.max(1, Number(limit ?? 50) || 50));
    return this.service.pendingSessions(n).then((items) => ({ items }));
  }
}
