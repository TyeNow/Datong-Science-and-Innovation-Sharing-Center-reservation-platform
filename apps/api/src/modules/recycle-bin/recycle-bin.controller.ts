import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { RecycleBatchDeleteDto } from "./recycle-bin.dto";
import { RecycleBinService } from "./recycle-bin.service";

@Controller("recycle-bin")
export class RecycleBinController {
  constructor(private readonly service: RecycleBinService) {}

  /** 通用批量删除：所有 V1 记录类型走同一入口，带快照与审计。 */
  @Post("batch-delete")
  batchDelete(@CurrentUser() user: AuthUser, @Body() dto: RecycleBatchDeleteDto) {
    return this.service.batchDelete(user, dto.module, dto.ids);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.service.list(user, q);
  }

  @Post(":id/restore")
  restore(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.restore(user, id);
  }
}
