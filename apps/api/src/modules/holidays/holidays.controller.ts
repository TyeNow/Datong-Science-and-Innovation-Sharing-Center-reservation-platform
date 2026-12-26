import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { Roles } from "../../common/decorators/roles.decorator";
import { HolidayBulkDto, HolidayRequestDto } from "./dto/holiday.dto";
import { HolidaysService } from "./holidays.service";

/**
 * 学校假期（SLA 跳过）管理。
 *
 * 之前只有 CRUD + 一个算工作日的函数，后台连添加假期的界面都没有，
 * 而且补录假期不会回头改在途申请的截止日 —— 等于功能没生效。
 * 这一版补上批量录入、截止日预览、在途申请顺延，并让 sla_scan 每次先自愈。
 */
@Controller("holidays")
@Roles("admin")
export class HolidaysController {
  constructor(private readonly service: HolidaysService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    return this.service.list(query);
  }

  /** 预览「现在提交 → 哪天到期 → 路上跳过哪些天」，让跳过规则看得见。 */
  @Get("sla-preview")
  slaPreview(@Query("from") from?: string) {
    return this.service.slaPreview(from);
  }

  @Post()
  create(@Body() dto: HolidayRequestDto) {
    return this.service.create(dto);
  }

  /** 批量录入，一行一条「YYYY-MM-DD 名称」。 */
  @Post("bulk")
  bulk(@Body() dto: HolidayBulkDto) {
    return this.service.bulkCreate(dto.lines);
  }

  /** 手动触发一次在途申请截止日重算（假期变更后也会自动跑）。 */
  @Post("resync-sla")
  resync() {
    return this.service.resyncPendingDue();
  }

  @Patch(":id")
  patch(@Param("id") id: string, @Body() dto: HolidayRequestDto) {
    return this.service.patch(id, dto);
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.service.remove(id);
  }
}
