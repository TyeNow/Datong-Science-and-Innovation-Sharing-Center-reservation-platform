import { Controller, Get, Param, Query, Res } from "@nestjs/common";
import { Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { ExportsService } from "./exports.service";

@Controller("exports")
@Roles("admin")
export class ExportsController {
  constructor(private readonly service: ExportsService) {}

  /** 成长档案 Excel：按学生导出多工作表档案（复用成长套件聚合口径）。 */
  @Get("growth/:studentId")
  async growth(
    @CurrentUser() user: AuthUser,
    @Param("studentId") studentId: string,
    @Query("school_year") schoolYear: string | undefined,
    @Res() res: Response,
  ) {
    const buf = await this.service.buildGrowth(user, studentId, schoolYear);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`成长档案_${studentId}.xlsx`)}`,
    );
    res.send(buf);
  }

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
