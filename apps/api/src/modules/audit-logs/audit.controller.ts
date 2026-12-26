import { Controller, Get, Query } from "@nestjs/common";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuditService } from "./audit.service";

@Controller("audit-logs")
@Roles("admin")
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    return this.service.list(query);
  }
}
