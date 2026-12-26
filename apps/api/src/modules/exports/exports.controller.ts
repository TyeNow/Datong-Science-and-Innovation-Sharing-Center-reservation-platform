import { Controller, Get, Param, Res } from "@nestjs/common";
import { Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { ExportsService } from "./exports.service";

@Controller("exports")
@Roles("admin")
export class ExportsController {
  constructor(private readonly service: ExportsService) {}

  @Get(":resource")
  async export(
    @CurrentUser() user: AuthUser,
    @Param("resource") resource: string,
    @Res() res: Response,
  ) {
    const buf = await this.service.build(user, resource);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename="${resource}.xlsx"`);
    res.send(buf);
  }
}
