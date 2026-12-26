import { Body, Controller, Delete, Get, Param, Patch, Post } from "@nestjs/common";
import { Roles } from "../../common/decorators/roles.decorator";
import { PeriodBatchDto, PeriodPatchDto, PeriodRequestDto } from "./dto/period.dto";
import { PeriodsService } from "./periods.service";

@Controller("periods")
export class PeriodsController {
  constructor(private readonly service: PeriodsService) {}

  @Get()
  list() {
    return this.service.list();
  }

  @Post()
  @Roles("admin")
  create(@Body() dto: PeriodRequestDto) {
    return this.service.create(dto);
  }

  @Post("batch")
  @Roles("admin")
  batchDelete(@Body() dto: PeriodBatchDto) {
    return this.service.batchDelete(dto.ids);
  }

  @Patch(":id")
  @Roles("admin")
  patch(@Param("id") id: string, @Body() dto: PeriodPatchDto) {
    return this.service.patch(id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string) {
    return this.service.remove(id);
  }
}
