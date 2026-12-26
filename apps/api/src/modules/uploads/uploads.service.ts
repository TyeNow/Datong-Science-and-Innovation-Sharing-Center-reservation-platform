import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { detectUpload } from "./magic";

const UPLOAD_URL_PREFIX = "/api/v1/uploads/";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class UploadsService {
  constructor(private readonly prisma: PrismaService) {}

  async save(actor: AuthUser, file?: Express.Multer.File) {
    if (!file) throw Errors.validation("缺少文件");
    if (file.size > 10 * 1024 * 1024) throw Errors.validation("文件超过 10MB");
    const detected = detectUpload(file.originalname, file.buffer);
    const key = randomUUID();
    const dir = process.env.UPLOAD_DIR || "./data/uploads";
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, key), file.buffer);
    const row = await this.prisma.mediaObject.create({
      data: {
        storageKey: key,
        detectedType: detected,
        sizeBytes: file.size,
        ownerId: actor.id,
      },
    });
    return {
      storage_key: row.storageKey,
      url: UPLOAD_URL_PREFIX + row.storageKey,
      detected_type: row.detectedType,
      size_bytes: row.sizeBytes,
    };
  }

  /**
   * 公开读取已上传的图片。key 必须是 UUID 且在 media_objects 有记录、类型为图片，
   * 拒绝路径穿越与非图片文件，避免把上传目录变成任意文件读取口。
   */
  async read(key: string, allowNonImage = false) {
    if (!UUID_RE.test(key)) throw Errors.notFound("文件不存在");
    const row = await this.prisma.mediaObject.findUnique({ where: { storageKey: key } });
    if (!row) throw Errors.notFound("文件不存在");
    // 公开读取仅放行图片；非图片（Word/Excel/PDF 参赛附件）只能由内部服务
    // 在做过权限判定后显式传 allowNonImage=true 才能取到。
    if (!allowNonImage && !row.detectedType.startsWith("image/")) throw Errors.notFound("文件不存在");
    const dir = process.env.UPLOAD_DIR || "./data/uploads";
    try {
      const buffer = await readFile(join(dir, key));
      return { buffer, contentType: row.detectedType };
    } catch {
      throw Errors.notFound("文件不存在");
    }
  }
}
