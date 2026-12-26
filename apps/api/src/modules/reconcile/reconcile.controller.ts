import { Controller, Get } from "@nestjs/common";
import { Roles } from "../../common/decorators/roles.decorator";
import { ReconcileService } from "./reconcile.service";

@Controller("jobs")
@Roles("admin")
export class ReconcileController {
  constructor(private readonly service: ReconcileService) {}

  @Get()
  list() {
    return this.service.list();
  }
}
