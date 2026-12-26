import { Injectable } from "@nestjs/common";
import { Errors } from "../../common/errors/app-error";
import { PrismaService } from "../../common/prisma/prisma.service";
import { PeriodPatchDto, PeriodRequestDto } from "./dto/period.dto";

function toTime(hhmm: string): Date {
  return new Date(`1970-01-01T${hhmm}:00.000Z`);
}

function toPublic(p: {
  id: string;
  name: string;
  sortNo: number;
  startsLocal: Date;
  endsLocal: Date;
}) {
  const fmt = (d: Date) => d.toISOString().slice(11, 16);
  return {
    id: p.id,
    name: p.name,
    sort_no: p.sortNo,
    starts_local: fmt(p.startsLocal),
    ends_local: fmt(p.endsLocal),
  };
}

@Injectable()
export class PeriodsService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const items = await this.prisma.period.findMany({
      where: { deletedAt: null },
      orderBy: { sortNo: "asc" },
    });
    return items.map(toPublic);
  }

  async create(dto: PeriodRequestDto) {
    const count = await this.prisma.period.count({ where: { deletedAt: null } });
    const created = await this.prisma.period.create({
      data: {
        name: dto.name,
        sortNo: dto.sort_no || count + 1,
        startsLocal: toTime(dto.starts_local),
        endsLocal: toTime(dto.ends_local),
      },
    });
    return toPublic(created);
  }

  async patch(id: string, dto: PeriodPatchDto) {
    const current = await this.prisma.period.findFirst({ where: { id, deletedAt: null } });
    if (!current) throw Errors.notFound("节次不存在");
    const updated = await this.prisma.period.update({
      where: { id },
      data: {
        name: dto.name ?? current.name,
        sortNo: dto.sort_no ?? current.sortNo,
        startsLocal: dto.starts_local ? toTime(dto.starts_local) : current.startsLocal,
        endsLocal: dto.ends_local ? toTime(dto.ends_local) : current.endsLocal,
      },
    });
    return toPublic(updated);
  }

  /** 批量软删：逐 id 回报跳过原因，历史预约仍可按 id 显示节次名称。 */
  async batchDelete(ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) throw Errors.validation("请至少选择一个节次");
    const existing = await this.prisma.period.findMany({
      where: { id: { in: unique }, deletedAt: null },
      select: { id: true },
    });
    const found = new Set(existing.map((p) => p.id));
    const skipped = unique
      .filter((id) => !found.has(id))
      .map((id) => ({ id, reason: "节次不存在或已删除" }));
    if (found.size) {
      await this.prisma.period.updateMany({
        where: { id: { in: [...found] }, deletedAt: null },
        data: { deletedAt: new Date() },
      });
    }
    return { total: unique.length, deleted: found.size, skipped };
  }

  /** 软删：历史预约仍能按 id 查到节次名称，只是不再出现在可选目录里。 */
  async remove(id: string) {
    const current = await this.prisma.period.findFirst({ where: { id, deletedAt: null } });
    if (!current) throw Errors.notFound("节次不存在");
    await this.prisma.period.update({ where: { id }, data: { deletedAt: new Date() } });
    return { ok: true };
  }

  async loadMany(ids: string[]) {
    const items = await this.prisma.period.findMany({
      where: { id: { in: ids }, deletedAt: null },
    });
    return items;
  }
}
