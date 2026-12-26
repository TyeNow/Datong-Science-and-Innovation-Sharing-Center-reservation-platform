import { Controller, Get, Param, Post, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UploadsService } from "./uploads.service";

@Controller("uploads")
export class UploadsController {
  constructor(private readonly service: UploadsService) {}

  /**
   * 教师与实验员上传实验室实拍图；学生上传参赛附件（Word/图片/PDF/Excel）。
   * 非图片文件的公开读取仍被 UploadsService.read 拦截，仅活动模块按权限内部取用。
   */
  @Post()
  @Roles("admin", "teacher", "student")
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: {
        // 单文件 10MB，与 nginx 的 client_max_body_size 对齐
        fileSize: 10 * 1024 * 1024,
        // 单次请求只收一个文件：防止用 multipart 塞几十个文件耗尽内存
        files: 1,
        // 字段数量与字段体积也设上限，避免畸形 multipart 造成解析开销
        fields: 20,
        fieldSize: 64 * 1024,
        // 允许的表单头部数量
        parts: 25,
      },
    }),
  )
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File) {
    return this.service.save(user, file);
  }

  /** 公开读取：主页与实验室卡片匿名可看图，用 @Res 直接返回二进制，不套响应包装。 */
  @Public()
  @Get(":key")
  async file(@Param("key") key: string, @Res() res: Response) {
    const { buffer, contentType } = await this.service.read(key);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }
}
