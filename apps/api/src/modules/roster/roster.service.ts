import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { PrismaService } from "../../common/prisma/prisma.service";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { ImportRosterDto, RosterBatchDto } from "./roster.dto";

function toPublic(row: {
  id: string;
  className: string;
  name: string;
  grade: string | null;
  note: string | null;
}) {
  return {
    id: row.id,
    class_name: row.className,
    name: row.name,
    grade: row.grade,
    note: row.note,
  };
}

@Injectable()
export class RosterService {
  constructor(private readonly prisma: PrismaService) {}

  /** 注册时查白名单：班级 + 姓名精确匹配。 */
  async has(className: string, name: string) {
    return Boolean(
      await this.prisma.studentRoster.findUnique({
        where: { className_name: { className, name } },
        select: { id: true },
      }),
    );
  }

  async list(query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.StudentRosterWhereInput = {};
    if (query.keyword) {
      where.OR = [
        { className: { contains: query.keyword, mode: "insensitive" } },
        { name: { contains: query.keyword, mode: "insensitive" } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.studentRoster.findMany({
        where,
        orderBy: [{ className: "asc" }, { name: "asc" }],
        skip,
        take: limit,
      }),
      this.prisma.studentRoster.count({ where }),
    ]);
    return pageResult(rows.map(toPublic), total, page, limit);
  }

  /** 批量导入：逐行 upsert，单行不合规只跳过，不整批作废。 */
  async importRows(dto: ImportRosterDto) {
    if (!dto.rows?.length) throw Errors.validation("名单为空");
    if (dto.rows.length > 2000) throw Errors.validation("单次最多导入 2000 行");
    if (dto.mode === "replace") await this.prisma.studentRoster.deleteMany({});

    let created = 0;
    let updated = 0;
    const skipped: Array<{ class_name: string; name: string; reason: string }> = [];
    for (const row of dto.rows) {
      const className = (row.class_name || "").trim();
      const name = (row.name || "").trim();
      if (!className || !name) {
        skipped.push({ class_name: className, name, reason: "班级或姓名为空" });
        continue;
      }
      try {
        const existing = await this.prisma.studentRoster.findUnique({
          where: { className_name: { className, name } },
          select: { id: true },
        });
        const data = {
          grade: row.grade?.trim() || null,
          note: row.note?.trim() || null,
        };
        await this.prisma.studentRoster.upsert({
          where: { className_name: { className, name } },
          create: { className, name, ...data },
          update: data,
        });
        if (existing) updated += 1;
        else created += 1;
      } catch {
        skipped.push({ class_name: className, name, reason: "写入失败" });
      }
    }
    return { total: dto.rows.length, created, updated, skipped };
  }

  async remove(id: string) {
    const row = await this.prisma.studentRoster.findUnique({ where: { id } });
    if (!row) throw Errors.notFound("名单条目不存在");
    await this.prisma.studentRoster.delete({ where: { id } });
    return { ok: true };
  }

  async batch(dto: RosterBatchDto) {
    const ids = [...new Set(dto.ids)];
    if (!ids.length) throw Errors.validation("请至少选择一条");
    const result = await this.prisma.studentRoster.deleteMany({ where: { id: { in: ids } } });
    return { total: ids.length, deleted: result.count };
  }
}
