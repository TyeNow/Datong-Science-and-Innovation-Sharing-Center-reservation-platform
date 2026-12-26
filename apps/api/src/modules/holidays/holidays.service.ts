import { Injectable } from "@nestjs/common";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { PrismaService } from "../../common/prisma/prisma.service";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { addWorkdays, SLA_WORKDAYS, workdayBreakdown } from "../../common/utils/workdays";
import { HolidayRequestDto } from "./dto/holiday.dto";

dayjs.extend(utc);
dayjs.extend(timezone);

const TZ = "Asia/Shanghai";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

@Injectable()
export class HolidaysService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const year = query.year ? Number(query.year) : undefined;
    const dateRange =
      typeof year === "number" && Number.isFinite(year)
        ? { gte: new Date(`${year}-01-01`), lt: new Date(`${year + 1}-01-01`) }
        : undefined;
    const where = { deletedAt: null, ...(dateRange ? { date: dateRange } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.schoolHoliday.findMany({
        where,
        orderBy: { date: "asc" },
        skip,
        take: limit,
      }),
      this.prisma.schoolHoliday.count({ where }),
    ]);
    return pageResult(
      items.map((h) => ({
        id: h.id,
        date: h.date.toISOString().slice(0, 10),
        name: h.name,
        kind: h.kind,
      })),
      total,
      page,
      limit,
    );
  }

  /**
   * school_holidays.date 是全量唯一索引，软删的行仍然占着位置。
   * 重新录入同一天之前要把历史软删行清掉，否则会撞唯一键报「已存在」。
   */
  private async clearTombstone(dates: string[]): Promise<void> {
    if (!dates.length) return;
    await this.prisma.schoolHoliday.deleteMany({
      where: {
        deletedAt: { not: null },
        date: { in: dates.map((d) => new Date(`${d}T00:00:00Z`)) },
      },
    });
  }

  async create(dto: HolidayRequestDto) {
    if (!validDate(dto.date)) throw Errors.validation("日期格式应为 YYYY-MM-DD");
    await this.clearTombstone([dto.date]);
    try {
      const row = await this.prisma.schoolHoliday.create({
        data: { date: new Date(`${dto.date}T00:00:00Z`), name: dto.name, kind: dto.kind || "holiday" },
      });
      const sla = await this.resyncPendingDue();
      return { id: row.id, date: dto.date, name: row.name, kind: row.kind, sla };
    } catch (err) {
      throw mapPgError(err) || err;
    }
  }

  async patch(id: string, dto: HolidayRequestDto) {
    if (!validDate(dto.date)) throw Errors.validation("日期格式应为 YYYY-MM-DD");
    const current = await this.prisma.schoolHoliday.findFirst({ where: { id, deletedAt: null } });
    if (!current) throw Errors.notFound("假期不存在");
    await this.clearTombstone([dto.date]);
    try {
      const row = await this.prisma.schoolHoliday.update({
        where: { id },
        data: { date: new Date(`${dto.date}T00:00:00Z`), name: dto.name, kind: dto.kind || current.kind },
      });
      const sla = await this.resyncPendingDue();
      return { id: row.id, date: dto.date, name: row.name, kind: row.kind, sla };
    } catch (err) {
      throw mapPgError(err) || err;
    }
  }

  /** 软删，与统一回收站（holidays → school_holidays）保持一致。 */
  async remove(id: string) {
    const current = await this.prisma.schoolHoliday.findFirst({ where: { id, deletedAt: null } });
    if (!current) throw Errors.notFound("假期不存在");
    await this.prisma.schoolHoliday.update({ where: { id }, data: { deletedAt: new Date() } });
    const sla = await this.resyncPendingDue();
    return { ok: true, sla };
  }

  /** 批量录入：一行一条「YYYY-MM-DD 名称」，坏行单独返回，不拖累其余。 */
  async bulkCreate(lines: string[]) {
    const parsed: Array<{ date: string; name: string }> = [];
    const invalid: string[] = [];
    for (const raw of lines.slice(0, 200)) {
      const line = String(raw ?? "").trim();
      if (!line || line.startsWith("#")) continue;
      const m = line.match(/^(\d{4}-\d{2}-\d{2})[\s,，\t]+(.+)$/);
      if (!m || !validDate(m[1])) {
        invalid.push(line.slice(0, 80));
        continue;
      }
      parsed.push({ date: m[1], name: m[2].trim().slice(0, 80) });
    }
    if (!parsed.length) return { total: lines.length, created: 0, duplicates: 0, invalid };

    const dates = [...new Set(parsed.map((p) => p.date))];
    await this.clearTombstone(dates);
    const existing = await this.prisma.schoolHoliday.findMany({
      where: { date: { in: dates.map((d) => new Date(`${d}T00:00:00Z`)) }, deletedAt: null },
      select: { date: true },
    });
    const have = new Set(existing.map((r) => r.date.toISOString().slice(0, 10)));
    const seen = new Set<string>();
    let created = 0;
    let duplicates = 0;
    for (const p of parsed) {
      if (have.has(p.date) || seen.has(p.date)) {
        duplicates += 1;
        continue;
      }
      seen.add(p.date);
      await this.prisma.schoolHoliday.create({
        data: { date: new Date(`${p.date}T00:00:00Z`), name: p.name, kind: "holiday" },
      });
      created += 1;
    }
    const sla = await this.resyncPendingDue();
    return { total: lines.length, created, duplicates, invalid, sla };
  }

  async holidayDates(): Promise<string[]> {
    const rows = await this.prisma.schoolHoliday.findMany({
      where: { deletedAt: null },
      select: { date: true },
    });
    return rows.map((r) => r.date.toISOString().slice(0, 10));
  }

  private async holidayNames(): Promise<Map<string, string>> {
    const rows = await this.prisma.schoolHoliday.findMany({
      where: { deletedAt: null },
      select: { date: true, name: true },
    });
    return new Map(rows.map((r) => [r.date.toISOString().slice(0, 10), r.name]));
  }

  /**
   * SLA 预览：把「跳过周末与假期」这件事变成管理员看得见的明细。
   * 前端假期面板用它回答「现在提交，到底哪天到期，路上跳过了哪几天」。
   */
  async slaPreview(from?: string) {
    const base = from && validDate(from) ? new Date(`${from}T12:00:00+08:00`) : new Date();
    const names = await this.holidayNames();
    const { dueAt, dueDate, skipped } = workdayBreakdown(base, SLA_WORKDAYS, [...names.keys()]);
    return {
      timezone: TZ,
      from: dayjs(base).tz(TZ).format("YYYY-MM-DD"),
      workdays: SLA_WORKDAYS,
      due_date: dueDate,
      due_at: dueAt,
      skipped_weekends: skipped.filter((s) => s.reason === "weekend").length,
      skipped_holidays: skipped
        .filter((s) => s.reason === "holiday")
        .map((s) => ({ date: s.date, name: names.get(s.date) ?? "假期" })),
      skipped,
      holiday_count: names.size,
    };
  }

  /**
   * 假期变更后重算在途申请的审批截止日 —— 这是「SLA 跳过」真正生效的关键。
   *
   * 之前只在建单那一刻算一次 dueAt，事后补录假期不会回头改，
   * 结果假期加了、申请却照样在假期里被判逾期。这里按 createdAt 重算，
   * 幂等：反复调用不会把截止日一路往后推（基准是提交时间，不是当前时间）。
   * 已经被误标逾期的申请，若新截止日还没到，同时撤销逾期标记。
   */
  /**
 * 重算在途申请的截止日，并撤销因「补录假期」而被误标的逾期。
 *
 * now 可注入：默认取当前时间；测试钉住固定时刻，
 * 否则用例会随日历漂移（原本写死的日期一旦过期就假失败）。
 */
async resyncPendingDue(now: Date = new Date()) {
    const holidays = await this.holidayDates();
    const pending = await this.prisma.experimentRequest.findMany({
      where: { status: "pending", deletedAt: null },
      select: { id: true, createdAt: true, dueAt: true, slaOverdue: true },
    });
    const nowMs = now.getTime();
    let updated = 0;
    let restored = 0;
    for (const row of pending) {
      const next = addWorkdays(row.createdAt, SLA_WORKDAYS, holidays);
      const dueChanged = row.dueAt.getTime() !== next.getTime();
      const shouldRestore = row.slaOverdue && next.getTime() > nowMs;
      if (!dueChanged && !shouldRestore) continue;
      await this.prisma.experimentRequest.update({
        where: { id: row.id },
        data: {
          ...(dueChanged ? { dueAt: next } : {}),
          ...(shouldRestore ? { slaOverdue: false } : {}),
        },
      });
      if (dueChanged) updated += 1;
      if (shouldRestore) restored += 1;
    }
    return { scanned: pending.length, updated, restored };
  }
}
