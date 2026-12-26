import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

function str(v: unknown, max = 200): string {
  return String(v ?? "").slice(0, max).trim();
}
function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
/** 合法 YYYY-MM-DD，避免把乱字符串塞进 ::date 触发 22007。 */
function validDate(v: unknown): string {
  const s = str(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const t = new Date(s + "T00:00:00Z");
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === s ? s : "";
}

/** 单元格状态：与楼层画像的占用色板一致，另加「冲突」用于标红。 */
export const CELL_STATES = [
  { key: "conflict", label: "冲突", tone: "red", note: "同一节次有多条重叠预约" },
  { key: "booked", label: "已占用", tone: "blue", note: "该节次有已通过的预约" },
  { key: "pending", label: "待审核", tone: "gold", note: "该节次有等待审核的预约" },
  { key: "free", label: "空闲", tone: "green", note: "该节次暂无预约" },
  { key: "maintenance", label: "维护中", tone: "purple", note: "实验室维护，不可用" },
  { key: "closed", label: "未开放", tone: "gray", note: "实验室当前未开放预约" },
] as const;

/**
 * V2.9 · 冲突日历
 *
 * 回答三个问题（学生 / 教师 / 实验员共用一套视图）：
 *  1. 某天（或连续几天）各实验室在每个节次被谁占用；
 *  2. 哪几格出现了「冲突」——同一实验室同一节次被多条有效预约同时占住；
 *  3. 结合楼层画像，按楼层快速定位到具体房间。
 *
 * 数据全部派生自既有的 reservations / labs / periods / v2_lab_status_overrides，
 * 不新增写入、不引入新的事实来源。冲突只做「呈现与提示」，不擅自改任何预约。
 *
 * 隐私口径与楼层画像一致：学生只看得到「占用 / 空闲 / 冲突」，看不到占用人姓名；
 * 教师与实验员能看到占用人、班级与预约编号，便于现场协调。
 */
@Injectable()
export class ConflictCalendarService {
  constructor(private readonly prisma: PrismaService) {}

  private async rows<T extends Row = Row>(sql: Prisma.Sql): Promise<T[]> {
    try {
      return await this.prisma.$queryRaw<T[]>(sql);
    } catch (err) {
      throw mapPgError(err) ?? err;
    }
  }

  /**
   * 元数据：楼层清单 + 节次清单 + 状态色板。
   * 前端首次打开弹窗时拉一次，用于渲染筛选器。
   */
  async meta(actor: AuthUser) {
    const buildings = await this.rows<Row>(Prisma.sql`
      SELECT DISTINCT building FROM labs
       WHERE deleted_at IS NULL AND building IS NOT NULL AND building <> ''
       ORDER BY building
    `);
    const periods = await this.rows<Row>(Prisma.sql`
      SELECT id::text AS id, name, sort_no,
             to_char(starts_local, 'HH24:MI') AS starts_local,
             to_char(ends_local, 'HH24:MI') AS ends_local
        FROM periods
       WHERE deleted_at IS NULL
       ORDER BY sort_no
    `);
    return {
      buildings: buildings.map((b) => str(b.building, 32)),
      periods: periods.map((p) => ({
        id: str(p.id, 64),
        name: str(p.name, 40),
        sort_no: num(p.sort_no),
        starts_local: str(p.starts_local, 5),
        ends_local: str(p.ends_local, 5),
      })),
      states: CELL_STATES,
      show_names: actor.role !== "student",
    };
  }

  /**
   * 冲突矩阵主查询。
   *
   * 入参：
   *  - date：起始日 YYYY-MM-DD（必填，缺省今天）
   *  - days：连续天数 1..14（默认 1）
   *  - building：按楼层过滤（可选）
   *  - lab_id：只看某间实验室（可选）
   *  - period_id：只看某节次（可选）
   *
   * 返回：
   *  - dates[]：日期轴
   *  - periods[]：节次轴（含时刻）
   *  - labs[]：实验室行（含楼层、门牌、开放状态）
   *  - cells[]：{ lab_id, date, period_id, state, conflict, bookings[] }
   *  - summary：冲突格数 / 占用格数 / 涉及实验室数
   */
  async matrix(actor: AuthUser, q: Q) {
    const date = validDate(q.date) || new Date().toISOString().slice(0, 10);
    const days = Math.max(1, Math.min(14, num(q.days, 1) || 1));
    const building = str(q.building, 32);
    const labId = str(q.lab_id, 64);
    const periodId = str(q.period_id, 64);
    const showNames = actor.role !== "student";

    const startDate = new Date(date + "T00:00:00Z");
    const dateList: string[] = [];
    for (let i = 0; i < days; i += 1) {
      const d = new Date(startDate.getTime() + i * 86400000);
      dateList.push(d.toISOString().slice(0, 10));
    }
    const endDate = dateList[dateList.length - 1];

    // 1) 节次轴（可选只看某节次）
    const periods = await this.rows<Row>(Prisma.sql`
      SELECT id::text AS id, name, sort_no,
             to_char(starts_local, 'HH24:MI') AS starts_local,
             to_char(ends_local, 'HH24:MI') AS ends_local
        FROM periods
       WHERE deleted_at IS NULL
         ${periodId ? Prisma.sql`AND id = ${periodId}::uuid` : Prisma.empty}
       ORDER BY sort_no
    `);
    const periodAxis = periods.map((p) => ({
      id: str(p.id, 64),
      name: str(p.name, 40),
      sort_no: num(p.sort_no),
      starts_local: str(p.starts_local, 5),
      ends_local: str(p.ends_local, 5),
    }));

    // 2) 实验室行（可按楼层 / 单间过滤）
    const labs = await this.rows<Row>(Prisma.sql`
      SELECT id::text AS id, name, room_code, building, open_status, capacity
        FROM labs
       WHERE deleted_at IS NULL
         ${building ? Prisma.sql`AND building = ${building}` : Prisma.empty}
         ${labId ? Prisma.sql`AND id = ${labId}::uuid` : Prisma.empty}
       ORDER BY building, room_code
    `);
    const labAxis = labs.map((l) => ({
      id: str(l.id, 64),
      name: str(l.name, 120),
      room_code: str(l.room_code, 32),
      building: str(l.building, 32),
      open_status: str(l.open_status, 16),
      capacity: num(l.capacity, 0) || null,
    }));

    // 3) 有效预约（覆盖日期区间，软删排除，排除已拒绝/取消）
    const reservations = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text AS id, r.lab_id::text AS lab_id,
             to_char(r.date, 'YYYY-MM-DD') AS date,
             r.period_ids, r.status, r.source, r.remark,
             r.starts_at, r.ends_at,
             u.name AS user_name, u.class_name
        FROM reservations r
        LEFT JOIN users u ON u.id = r.user_id
       WHERE r.deleted_at IS NULL
         AND r.date BETWEEN ${date}::date AND ${endDate}::date
         AND r.status IN ('pending', 'approved', 'completed')
         ${building ? Prisma.sql`AND r.lab_id IN (SELECT id FROM labs WHERE building = ${building})` : Prisma.empty}
         ${labId ? Prisma.sql`AND r.lab_id = ${labId}::uuid` : Prisma.empty}
       ORDER BY r.date, r.lab_id, r.starts_at
    `);

    // 4) 临时状态标记（维护 / 未开放 / 预留），按日期匹配
    const overrides = await this.rows<Row>(Prisma.sql`
      SELECT lab_id::text AS lab_id, state, note
        FROM v2_lab_status_overrides
       WHERE cleared_at IS NULL
         AND valid_from <= ${endDate}::date
         AND (valid_until IS NULL OR valid_until >= ${date}::date)
    `);
    const overrideByLab = new Map<string, Row>();
    for (const o of overrides) {
      const key = str(o.lab_id, 64);
      if (!overrideByLab.has(key)) overrideByLab.set(key, o);
    }

    // 5) 组装矩阵：cell key = lab_id|date|period_id
    const periodIds = periodAxis.map((p) => p.id);
    const periodSet = new Set(periodIds);
    const cells: Record<string, unknown>[] = [];

    // 每个实验室 × 每天 × 每节次 先铺一个空格
    const cellMap = new Map<string, Row>();
    const key = (lid: string, d: string, pid: string) => `${lid}|${d}|${pid}`;
    for (const l of labAxis) {
      for (const d of dateList) {
        for (const pid of periodIds) {
          cellMap.set(key(l.id, d, pid), {
            lab_id: l.id, date: d, period_id: pid,
            state: "free", conflict: false, bookings: [],
          });
        }
      }
    }

    // 把预约投射到格子：period_ids 数组里含该节次即占用该节次。
    // 若预约的 period_ids 为空（历史数据），用 starts_at/ends_at 与节次时刻重叠兜底。
    for (const r of reservations) {
      const lid = str(r.lab_id, 64);
      const d = str(r.date, 10);
      const ids = Array.isArray(r.period_ids) ? (r.period_ids as unknown[]).map((x) => str(x, 64)) : [];
      const targets = ids.length ? ids.filter((id) => periodSet.has(id)) : this.matchPeriodsByTime(r, periodAxis);
      for (const pid of targets) {
        const cell = cellMap.get(key(lid, d, pid));
        if (!cell) continue;
        const booking = {
          id: str(r.id, 64),
          status: str(r.status, 16),
          source: str(r.source, 24) || "reservation",
          user_name: showNames ? str(r.user_name, 64) || null : null,
          class_name: showNames ? str(r.class_name, 64) || null : null,
          remark: showNames ? str(r.remark, 120) || null : null,
        };
        (cell.bookings as Row[]).push(booking);
      }
    }

    // 计算每格状态 + 冲突；维护/未开放覆盖该实验室当天所有节次
    let conflictCells = 0;
    let bookedCells = 0;
    const conflictLabs = new Set<string>();
    for (const l of labAxis) {
      const override = overrideByLab.get(l.id);
      const manualState = str(override?.state, 16);
      const closedByLab = l.open_status === "maintenance" || l.open_status === "closed";
      for (const d of dateList) {
        for (const pid of periodIds) {
          const cell = cellMap.get(key(l.id, d, pid))!;
          const bookings = cell.bookings as Row[];
          // 同一格出现 2 条及以上有效预约即判为冲突
          if (bookings.length >= 2) {
            cell.state = "conflict";
            cell.conflict = true;
            cell.conflict_reason = `同一节次有 ${bookings.length} 条重叠预约`;
            conflictCells += 1;
            conflictLabs.add(l.id);
          } else if (bookings.length === 1) {
            const st = str(bookings[0].status, 16);
            cell.state = st === "pending" ? "pending" : "booked";
            bookedCells += 1;
            // 场地不可用却仍有预约，也是一种冲突，需提示
            if (closedByLab || manualState === "maintenance" || manualState === "closed") {
              cell.conflict = true;
              cell.conflict_reason = "该实验室未开放/维护中，但存在预约";
              conflictCells += 1;
              conflictLabs.add(l.id);
            }
          } else if (closedByLab) {
            cell.state = l.open_status === "maintenance" ? "maintenance" : "closed";
          } else if (manualState === "maintenance" || manualState === "closed") {
            cell.state = manualState;
          }
          cell.manual_note = override ? str(override.note, 200) || null : null;
        }
      }
    }

    for (const cell of cellMap.values()) cells.push(cell);

    return {
      date,
      dates: dateList,
      periods: periodAxis,
      labs: labAxis,
      cells,
      summary: {
        total_labs: labAxis.length,
        total_cells: cells.length,
        conflict_cells: conflictCells,
        booked_cells: bookedCells,
        conflict_labs: conflictLabs.size,
        show_names: showNames,
      },
    };
  }

  /** 历史预约 period_ids 为空时，用 starts_at/ends_at 与节次时刻重叠兜底。 */
  private matchPeriodsByTime(r: Row, periods: { id: string; starts_local: string; ends_local: string }[]): string[] {
    const toMin = (s: string) => {
      const [h, m] = String(s).split(":").map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    const start = new Date(String(r.starts_at));
    const end = new Date(String(r.ends_at));
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return [];
    // starts_at/ends_at 是上海时区的绝对时刻；用 UTC+8 还原到本地分钟
    const shanghai = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes() + 8 * 60;
    const sMin = shanghai(start) % (24 * 60);
    const eMinRaw = shanghai(end) % (24 * 60);
    const eMin = eMinRaw === 0 ? 24 * 60 : eMinRaw;
    return periods
      .filter((p) => {
        const ps = toMin(p.starts_local);
        const pe = toMin(p.ends_local);
        return ps < eMin && pe > sMin;
      })
      .map((p) => p.id);
  }
}
