import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { EquipmentService } from "./equipment.service";

type Q = Record<string, string | undefined>;

/**
 * V2.2 · 实验器材接口
 *
 * 权限：
 *  - 列表 / 按实验室选项 / 危险标签字典：所有登录角色可读（学生申请页要选器材）；
 *  - 使用率看板与明细：仅管理员、教师（B1k）；
 *  - 增删改、模板与导出、批量导入：管理员、教师。
 */
@Controller("equipment")
export class EquipmentController {
  constructor(private readonly service: EquipmentService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.list(user, q);
  }

  /** 学生申请页：选完实验室后取该室可多选的器材。 */
  @Get("options")
  options(@Query("lab_id") labId: string) {
    return this.service.optionsForLab(labId ?? "");
  }

  @Get("hazard-options")
  hazardOptions() {
    return this.service.hazardOptions();
  }

  @Get("category-options")
  categoryOptions() {
    return this.service.categoryOptions();
  }

  @Get("usage")
  @Roles("admin", "teacher")
  usage(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.usage(user, q);
  }

  @Get("usage/detail")
  @Roles("admin", "teacher")
  usageDetail(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.usageDetail(user, q);
  }

  @Post()
  @Roles("admin", "teacher")
  save(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.save(user, body);
  }

  @Delete(":id")
  @Roles("admin", "teacher")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.remove(user, id);
  }

  @Delete("link/:linkId")
  @Roles("admin", "teacher")
  unlink(@CurrentUser() user: AuthUser, @Param("linkId") linkId: string) {
    return this.service.unlink(user, linkId);
  }

  @Get("template")
  @Roles("admin", "teacher")
  async template(@Res() res: Response) {
    const buf = await this.service.template();
    this.xlsx(res, buf, "实验器材导入模板.xlsx");
  }

  @Get("export")
  @Roles("admin", "teacher")
  async exportAll(@CurrentUser() user: AuthUser, @Res() res: Response) {
    const buf = await this.service.exportAll(user);
    this.xlsx(res, buf, "实验器材清单.xlsx");
  }

  @Post("import")
  @Roles("admin", "teacher")
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 20, parts: 25 },
    }),
  )
  importFile(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File) {
    return this.service.importFile(user, file);
  }

  private xlsx(res: Response, buf: Buffer, filename: string) {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // 中文文件名走 RFC 5987，避免浏览器下载成乱码
    res.setHeader("Content-Disposition", `attachment; filename="equipment.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buf);
  }
}
