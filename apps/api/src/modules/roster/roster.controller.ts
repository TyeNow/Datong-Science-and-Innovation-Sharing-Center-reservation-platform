import { Body, Controller, Delete, Get, Param, Post, Query } from "@nestjs/common";
import { Roles } from "../../common/decorators/roles.decorator";
import { ImportRosterDto, RosterBatchDto } from "./roster.dto";
import { RosterService } from "./roster.service";

@Controller("rosters")
@Roles("admin")
export class RosterController {
  constructor(private readonly service: RosterService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    return this.service.list(query);
  }

  @Post("import")
  importRows(@Body() dto: ImportRosterDto) {
    return this.service.importRows(dto);
  }

  @Post("batch")
  batch(@Body() dto: RosterBatchDto) {
    return this.service.batch(dto);
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.service.remove(id);
  }
}
