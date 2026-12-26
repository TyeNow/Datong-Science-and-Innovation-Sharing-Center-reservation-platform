import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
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

/**
 * V2.4 · 实验室实时占用平面图（灵感 8）
 *
 * 一句话：把「哪间实验室现在有人」从一张表变成一张图。
 *
 * 之前「今日看板」只能按行看：实验室名、编号、今日预约数。
 * 但值班老师真正想知道的是「哪间现在有人在用」——
 * 这需要空间感，而表格给不了空间感。
 *
 * 所以这一版做两件事：
 *  1. 底图 —— 每层楼一张平面图，格子对应实验室；位置没调过时按门牌号自动排，
 *     管理员可以手动拖到想要的位置。
 *  2. 热区 —— 每个格子按当前时刻的占用状态着色：
 *     使用中 / 即将使用 / 待审核 / 空闲 / 未开放 / 维护中。
 *
 * 刻意不做的事：
 *  - 不显示「谁在用」给所有学生 —— 热区只显示占用状态与人名（教师视角），
 *     学生端只看得到「有人用 / 没人用」，不显示具体是谁。
 *  - 不做「占用率排行」—— 谁最抢手这类结论交给使用率热力（已有功能），
 *     这里只回答「现在」。
 *  - 不做容量打分 —— 格子颜色只反映状态，不折算成任何分数。
 */

/** 占用状态定义。前端直接用这组文案与配色，别再各写一份。 */
export const OCCUPANCY_STATES = [
  { key: "busy", label: "使用中", tone: "red", note: "此刻有人在这间实验" },
  { key: "upcoming", label: "即将使用", tone: "blue", note: "今天后面还有已批准的预约" },
  { key: "pending", label: "待审核", tone: "gold", note: "有待批准的预约占位" },
  { key: "idle", label: "空闲", tone: "green", note: "今天没有预约" },
  { key: "closed", label: "未开放", tone: "gray", note: "实验室当前未开放预约" },
  { key: "maintenance", label: "维护中", tone: "purple", note: "实验室维护，暂不可用" },
] as const;

export type OccupancyState = (typeof OCCUPANCY_STATES)[number]["key"];

/**
 * 管理员可以在平面图上直接设置的四种状态。
 *
 * 前三种是「场地开放状态」，长期生效并写回 labs.open_status（isBookable 据此拦预约）；
 * upcoming 是「临时预留标记」，写到 v2_lab_status_overrides，带备注与生效期，不拦预约。
 * 使用中 / 待审核 / 空闲由预约实时派生，永远不提供手工写入口 ——
 * 手写一个「使用中」会和预约记录对不上，是数据矛盾的源头。
 */
export const SETTABLE_LAB_STATES = ["open", "closed", "maintenance", "upcoming"] as const;
export type SettableLabState = (typeof SETTABLE_LAB_STATES)[number];

const SETTABLE_STATE_LABEL: Record<SettableLabState, string> = {
  open: "开放预约",
  closed: "未开放",
  maintenance: "维护中",
  upcoming: "即将使用（预留）",
};

@Injectable()
export class LabFloorPlanService {
  constructor(private readonly prisma: PrismaService) {}

  private async rows<T extends Row = Row>(sql: Prisma.Sql): Promise<T[]> {
    try {
      return await this.prisma.$queryRaw<T[]>(sql);
    } catch (err) {
      throw mapPgError(err) ?? err;
    }
  }

  private async exec(sql: Prisma.Sql): Promise<number> {
    try {
      return await this.prisma.$executeRaw(sql);
    } catch (err) {
      throw mapPgError(err) ?? err;
    }
  }

  /** 只有教师/管理员能改底图；学生只能看。 */
  private assertCanEdit(actor: AuthUser): void {
    if (actor.role === "student") throw Errors.forbidden("学生不能修改平面图底图");
  }

  // ==========================================================
  // 1. 平面图列表（含实时占用热区）
  // ==========================================================

  /**
   * 返回每层楼的平面图与每间实验室的实时占用状态。
   *
   * 底图数据来源有两层：
   *  - 管理员手动摆过格子（v2_lab_floor_cells 有记录）→ 用管理员摆的；
   *  - 没摆过 → 按门牌号自动排（room_code 数字部分升序，每层 cols 列）。
   */
  async listPlans(actor: AuthUser, q: Q) {
    const date = str(q.date, 10) || new Date().toISOString().slice(0, 10);
    const building = str(q.building, 32);

    // ---- 实时占用：一次查全所有实验室当天的预约，再按时间判定状态 ----
    const occupancy = await this.computeOccupancy(date);

    // ---- 已有底图 ----
    const plans = await this.rows<Row>(Prisma.sql`
      SELECT id::text, building, title, cols, note, created_at, updated_at
        FROM v2_lab_floor_plans
       WHERE deleted_at IS NULL
         ${building ? Prisma.sql`AND building = ${building}` : Prisma.empty}
       ORDER BY building
    `);

    const cells = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.plan_id::text, c.lab_id::text, c.x, c.y, c.w, c.h, c.label,
             l.name AS lab_name, l.room_code, l.building AS lab_building,
             l.open_status, l.capacity
        FROM v2_lab_floor_cells c
        JOIN labs l ON l.id = c.lab_id
       WHERE c.deleted_at IS NULL AND l.deleted_at IS NULL
    `);

    // ---- 全部实验室（用于自动排布）----
    const labs = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text, l.name, l.room_code, l.building, l.open_status, l.capacity
        FROM labs l
       WHERE l.deleted_at IS NULL
         ${building ? Prisma.sql`AND l.building = ${building}` : Prisma.empty}
       ORDER BY l.room_code
    `);

    const occMap = new Map(occupancy.map((o) => [str(o.lab_id, 64), o]));
    // 学生只能知道「有人用 / 没人用」，不该知道是谁在用。
    // 人名只在教师与管理员视角下出现。
    const showNames = actor.role !== "student";
    const cellByPlan = new Map<string, Row[]>();
    for (const c of cells) {
      const key = str(c.plan_id, 64);
      const arr = cellByPlan.get(key) ?? [];
      arr.push(c);
      cellByPlan.set(key, arr);
    }

    // 按楼层把实验室分组
    const labsByBuilding = new Map<string, Row[]>();
    for (const l of labs) {
      const key = str(l.building, 32) || "未分区";
      const arr = labsByBuilding.get(key) ?? [];
      arr.push(l);
      labsByBuilding.set(key, arr);
    }

    // 已有底图的楼层用底图，没底图的楼层也返回一份「自动排布」的临时视图
    const result: Record<string, unknown>[] = [];
    const seenBuildings = new Set<string>();

    for (const p of plans) {
      const bid = str(p.building, 32);
      seenBuildings.add(bid);
      const cols = Math.max(1, Math.min(12, num(p.cols, 4)));
      const own = cellByPlan.get(str(p.id, 64)) ?? [];
      const placed = own.length > 0;
      const cellsOut = placed
        ? own.map((c) => this.toCell(c, occMap, showNames))
        : this.autoLayout(labsByBuilding.get(bid) ?? [], cols, occMap, showNames);
      result.push({
        id: str(p.id, 64),
        building: bid,
        title: str(p.title, 64) || `${bid}平面图`,
        cols,
        note: str(p.note, 300) || null,
        auto_layout: !placed,
        cells: cellsOut,
      });
    }

    // 还没有底图的楼层 → 用自动排布给出预览（前端提示「还没建底图」）
    for (const [bid, list] of labsByBuilding) {
      if (seenBuildings.has(bid)) continue;
      result.push({
        id: null,
        building: bid,
        title: `${bid}（自动排布）`,
        cols: 4,
        note: "这层还没有底图，位置是按门牌号临时排的。可在实验室设置里保存为正式底图。",
        auto_layout: true,
        cells: this.autoLayout(list, 4, occMap, showNames),
      });
    }

    // ---- 汇总统计 ----
    const states = OCCUPANCY_STATES.map((s) => ({
      ...s,
      count: occupancy.filter((o) => str(o.state, 16) === s.key).length,
    }));

    return {
      date,
      states,
      summary: {
        total_labs: occupancy.length,
        busy: occupancy.filter((o) => str(o.state, 16) === "busy").length,
        idle: occupancy.filter((o) => str(o.state, 16) === "idle").length,
        pending: occupancy.filter((o) => str(o.state, 16) === "pending").length,
        plans: result.length,
        saved_plans: plans.length,
      },
      items: result,
    };
  }

  /** 把一行格子数据补上实时占用信息。showNames 必须显式传，防止漏掉学生视角裁剪。 */
  private toCell(c: Row, occMap: Map<string, Row>, showNames: boolean): Record<string, unknown> {
    const labId = str(c.lab_id, 64);
    const occ = occMap.get(labId);
    return {
      id: str(c.id, 64),
      lab_id: labId,
      lab_name: str(c.lab_name, 120),
      room_code: str(c.room_code, 32),
      x: num(c.x),
      y: num(c.y),
      w: num(c.w, 1),
      h: num(c.h, 1),
      label: str(c.label, 64) || str(c.lab_name, 64),
      open_status: str(c.open_status, 16),
      capacity: num(c.capacity, 0) || null,
      state: occ ? str(occ.state, 16) : "idle",
      state_source: occ ? str(occ.state_source, 16) || "booking" : "booking",
      occupancy: occ ? num(occ.occupancy) : 0,
      current_user: occ && showNames ? str(occ.current_user, 64) || null : null,
      next_user: occ && showNames ? str(occ.next_user, 64) || null : null,
      next_at: occ && showNames ? occ.next_at ?? null : null,
      current_ends_at: occ && showNames ? occ.current_ends_at ?? null : null,
      periods: occ ? (occ.periods ?? []) : [],
      manual_state: occ ? occ.manual_state ?? null : null,
      status_note: occ ? occ.status_note ?? null : null,
      status_valid_from: occ ? occ.status_valid_from ?? null : null,
      status_valid_until: occ ? occ.status_valid_until ?? null : null,
      status_set_by: occ && showNames ? occ.status_set_by ?? null : null,
    };
  }

  /**
   * 自动排布：按门牌号里的数字升序，逐行摆放。
   * showNames 必传：早先这里自己拼了一份格子、忘了裁剪人名，
   * 结果学生从「自动排布」的楼层照样能读到下一场是谁。别再复制粘贴这段组装逻辑。
   */
  private autoLayout(
    list: Row[],
    cols: number,
    occMap: Map<string, Row> | undefined,
    showNames: boolean,
  ): Record<string, unknown>[] {
    const sorted = [...list].sort((a, b) => {
      const na = Number(String(a.room_code ?? "").replace(/\D/g, ""));
      const nb = Number(String(b.room_code ?? "").replace(/\D/g, ""));
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return String(a.room_code ?? "").localeCompare(String(b.room_code ?? ""));
    });
    return sorted.map((l, i) => {
      const labId = str(l.id, 64);
      const occ = occMap?.get(labId);
      return {
        id: null,
        lab_id: labId,
        lab_name: str(l.name, 120),
        room_code: str(l.room_code, 32),
        x: i % cols,
        y: Math.floor(i / cols),
        w: 1,
        h: 1,
        label: str(l.name, 64),
        open_status: str(l.open_status, 16),
        capacity: num(l.capacity, 0) || null,
        state: occ ? str(occ.state, 16) : "idle",
        state_source: occ ? str(occ.state_source, 16) || "booking" : "booking",
        occupancy: occ ? num(occ.occupancy) : 0,
        current_user: occ && showNames ? occ.current_user ?? null : null,
        next_user: occ && showNames ? occ.next_user ?? null : null,
        next_at: occ && showNames ? occ.next_at ?? null : null,
        current_ends_at: occ && showNames ? occ.current_ends_at ?? null : null,
        periods: occ ? (occ.periods ?? []) : [],
        manual_state: occ ? occ.manual_state ?? null : null,
        status_note: occ ? occ.status_note ?? null : null,
        status_valid_from: occ ? occ.status_valid_from ?? null : null,
        status_valid_until: occ ? occ.status_valid_until ?? null : null,
        status_set_by: occ && showNames ? occ.status_set_by ?? null : null,
      };
    });
  }

  /**
   * 计算每间实验室在指定日期的实时占用状态。
   *
   * 判定顺序（顺序不能乱）：
   *   维护中 > 未开放 > 使用中 > 管理员预留 > 即将使用 > 待审核 > 空闲
   * 维护/未开放是「场地本身不可用」，比任何预约都优先；
   * 管理员的「即将使用」预留也不能盖掉「此刻真的有人在用」这个事实。
   */
  private async computeOccupancy(date: string): Promise<Row[]> {
    // 临时状态标记按「查询的日期」判定，翻到未来某天也能看到那天的预留安排。
    const overrides = await this.rows<Row>(Prisma.sql`
      SELECT lab_id::text AS lab_id, state, note, valid_from, valid_until, set_by_name
        FROM v2_lab_status_overrides
       WHERE cleared_at IS NULL
         AND valid_from <= ${date}::date
         AND (valid_until IS NULL OR valid_until >= ${date}::date)
       ORDER BY created_at DESC
    `);
    const overrideMap = new Map<string, Row>();
    for (const o of overrides) {
      const key = str(o.lab_id, 64);
      if (!overrideMap.has(key)) overrideMap.set(key, o);
    }

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text AS lab_id, l.name, l.room_code, l.building, l.open_status, l.capacity,
             r.id::text AS reservation_id, r.status, r.starts_at, r.ends_at,
             u.name AS user_name, u.class_name,
             (SELECT string_agg(p.name, '、' ORDER BY p.sort_no)
                FROM periods p WHERE p.id = ANY(r.period_ids)) AS period_names
        FROM labs l
        LEFT JOIN reservations r
               ON r.lab_id = l.id AND r.deleted_at IS NULL
              AND r.date = ${date}::date
              AND r.status IN ('pending', 'approved', 'completed')
        LEFT JOIN users u ON u.id = r.user_id
       WHERE l.deleted_at IS NULL
       ORDER BY l.room_code, r.starts_at
    `);

    const now = Date.now();
    const byLab = new Map<string, Row[]>();
    for (const r of rows) {
      const key = str(r.lab_id, 64);
      const arr = byLab.get(key) ?? [];
      arr.push(r);
      byLab.set(key, arr);
    }

    const out: Row[] = [];
    for (const [labId, list] of byLab) {
      const head = list[0];
      const openStatus = str(head.open_status, 16);
      const bookings = list.filter((r) => str(r.reservation_id, 64));

      const manual = overrideMap.get(labId);
      const manualState = str(manual?.state, 16);
      let state: OccupancyState = "idle";
      let stateSource: "override" | "lab" | "booking" = "booking";
      let currentUser = "";
      let currentEndsAt: unknown = null;
      let nextUser = "";
      let nextAt: unknown = null;
      let occupancy = 0;
      const periods: string[] = [];

      if (openStatus === "maintenance") {
        state = "maintenance";
        stateSource = "lab";
      } else if (openStatus !== "open") {
        state = "closed";
        stateSource = "lab";
      } else {
        for (const b of bookings) {
          const st = str(b.status, 16);
          const starts = new Date(String(b.starts_at)).getTime();
          const ends = new Date(String(b.ends_at)).getTime();
          const pnames = str(b.period_names, 200);
          if (pnames) periods.push(pnames);
          if (st === "approved" || st === "completed") {
            occupancy += 1;
            if (now >= starts && now < ends) {
              if (!currentUser) {
                currentUser = str(b.user_name, 64);
                currentEndsAt = b.ends_at;
              }
            } else if (starts > now && !nextAt) {
              nextAt = b.starts_at;
              nextUser = str(b.user_name, 64);
            }
          } else if (st === "pending" && state === "idle") {
            state = "pending";
          }
        }
        if (state === "idle") {
          if (currentUser) state = "busy";
          else if (nextAt) state = "upcoming";
        }
      }

      // 管理员的临时预留只能盖住「可以被预告」的状态：
      // 场地本身维护/未开放、以及此刻真的有人在用，都是硬事实，不能靠一个标记抹掉。
      if (manual && manualState === "upcoming"
          && state !== "busy" && state !== "maintenance" && state !== "closed") {
        state = "upcoming";
        stateSource = "override";
      }

      out.push({
        lab_id: labId,
        state,
        state_source: stateSource,
        occupancy,
        current_user: currentUser || null,
        current_ends_at: currentEndsAt,
        next_user: nextUser || null,
        next_at: nextAt,
        periods: [...new Set(periods)],
        manual_state: stateSource === "override" ? manualState : null,
        status_note: manual ? str(manual.note, 200) || null : null,
        status_valid_from: manual ? manual.valid_from ?? null : null,
        status_valid_until: manual ? manual.valid_until ?? null : null,
        status_set_by: manual ? str(manual.set_by_name, 64) || null : null,
      });
    }
    return out;
  }

  // ==========================================================
  // 2. 实验室状态设置（管理员在平面图点击格子直接改）
  // ==========================================================

  /** 底图教师也能摆，但场地开放状态只给管理员 —— 它会直接决定能不能预约。 */
  private assertAdmin(actor: AuthUser): void {
    if (actor.role !== "admin") {
      throw Errors.forbidden("只有管理员可以设置实验室状态");
    }
  }

  /** 回显：永久开放状态 + 当前有效的临时标记。 */
  async getLabStatus(actor: AuthUser, labId: string) {
    this.assertAdmin(actor);
    const labs = await this.rows<Row>(Prisma.sql`
      SELECT id::text AS id, name, room_code, open_status
        FROM labs WHERE id = ${labId}::uuid AND deleted_at IS NULL
    `);
    if (!labs.length) throw Errors.notFound("实验室不存在");
    const today = new Date().toISOString().slice(0, 10);
    const overrides = await this.rows<Row>(Prisma.sql`
      SELECT id::text AS id, state, note, valid_from, valid_until, set_by_name
        FROM v2_lab_status_overrides
       WHERE lab_id = ${labId}::uuid AND cleared_at IS NULL
         AND valid_from <= ${today}::date
         AND (valid_until IS NULL OR valid_until >= ${today}::date)
       ORDER BY created_at DESC LIMIT 1
    `);
    const o = overrides[0];
    return {
      lab_id: labId,
      name: str(labs[0].name, 120),
      room_code: str(labs[0].room_code, 32),
      open_status: str(labs[0].open_status, 16),
      override: o
        ? {
            id: str(o.id, 64),
            state: str(o.state, 16),
            note: str(o.note, 200) || null,
            valid_from: o.valid_from,
            valid_until: o.valid_until ?? null,
            set_by_name: str(o.set_by_name, 64) || null,
          }
        : null,
    };
  }

  /**
   * 设置状态。
   *
   * open / closed / maintenance 是长期场地属性，写回 labs.open_status ——
   * isBookable() 只认 open，所以「维护中」「未开放」会立刻拦住新预约，不需要另写一套校验。
   * upcoming 是临时运营预告，写覆盖表，带备注与生效期；它不改变可预约性，
   * 到期或手动清除后平面图自动回到预约派生结果。
   */
  async setLabStatus(actor: AuthUser, labId: string, body: Row) {
    this.assertAdmin(actor);
    const state = str(body.state, 16);
    if (!SETTABLE_LAB_STATES.includes(state as SettableLabState)) {
      throw Errors.validation("不支持的实验室状态", { allowed: SETTABLE_LAB_STATES });
    }
    const labs = await this.rows<Row>(Prisma.sql`
      SELECT id::text FROM labs WHERE id = ${labId}::uuid AND deleted_at IS NULL
    `);
    if (!labs.length) throw Errors.notFound("实验室不存在");

    const note = str(body.note, 200);
    const today = new Date().toISOString().slice(0, 10);
    const untilRaw = str(body.valid_until, 10);
    if (untilRaw && !/^\d{4}-\d{2}-\d{2}$/.test(untilRaw)) {
      throw Errors.validation("生效期格式应为 YYYY-MM-DD");
    }
    if (untilRaw && untilRaw < today) {
      throw Errors.validation("生效期不能早于今天");
    }

    // 每次设置先让旧的临时标记失效：一间实验室同时只允许一条有效标记。
    await this.exec(Prisma.sql`
      UPDATE v2_lab_status_overrides SET cleared_at = now()
       WHERE lab_id = ${labId}::uuid AND cleared_at IS NULL
    `);

    if (state !== "upcoming") {
      await this.exec(Prisma.sql`
        UPDATE labs SET open_status = ${state}::"LabOpenStatus", updated_at = now()
         WHERE id = ${labId}::uuid AND deleted_at IS NULL
      `);
      return {
        ok: true,
        lab_id: labId,
        state,
        mode: "permanent",
        open_status: state,
        override: null,
        message: `已将场地状态设为「${SETTABLE_STATE_LABEL[state as SettableLabState]}」`,
      };
    }

    const validUntil = untilRaw || today;
    await this.exec(Prisma.sql`
      INSERT INTO v2_lab_status_overrides
        (lab_id, state, note, valid_from, valid_until, set_by, set_by_name)
      VALUES (${labId}::uuid, 'upcoming', ${note || null}, ${today}::date, ${validUntil}::date,
              ${actor.id}::uuid, ${actor.name || null})
    `);
    return {
      ok: true,
      lab_id: labId,
      state: "upcoming",
      mode: "temporary",
      valid_until: validUntil,
      note: note || null,
      override: { state: "upcoming", note: note || null, valid_from: today, valid_until: validUntil },
      message: "已标记为「即将使用」，到期后自动恢复自动判定",
    };
  }

  /** 清除临时标记，回到 labs.open_status + 预约派生。 */
  async clearLabStatus(actor: AuthUser, labId: string) {
    this.assertAdmin(actor);
    const cleared = await this.exec(Prisma.sql`
      UPDATE v2_lab_status_overrides SET cleared_at = now()
       WHERE lab_id = ${labId}::uuid AND cleared_at IS NULL
    `);
    return { ok: true, lab_id: labId, cleared };
  }

  // ==========================================================
  // 3. 底图维护（教师/管理员）
  // ==========================================================

  /** 保存某一层的底图：格子列表整体覆盖写入。 */
  async savePlan(actor: AuthUser, body: Row) {
    this.assertCanEdit(actor);
    const building = str(body.building, 32);
    if (!building) throw Errors.validation("请填写楼层");
    const title = str(body.title, 64) || `${building}平面图`;
    const cols = Math.max(1, Math.min(12, num(body.cols, 4)));
    const note = str(body.note, 300);

    const cells = Array.isArray(body.cells) ? (body.cells as Row[]) : [];
    if (!cells.length) throw Errors.validation("至少要有一个格子");

    // 校验每间实验室都在本层，且不重复
    const seen = new Set<string>();
    for (const c of cells) {
      const labId = str(c.lab_id, 64);
      if (!labId) throw Errors.validation("格子里缺少实验室");
      if (seen.has(labId)) throw Errors.validation("同一间实验室不能出现两次");
      seen.add(labId);
    }

    const labRows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, building FROM labs
       WHERE id = ANY(ARRAY[${Prisma.join(cells.map((c) => str(c.lab_id, 64)))}]::uuid[])
         AND deleted_at IS NULL
    `);
    if (labRows.length !== cells.length) throw Errors.validation("有实验室不存在或已删除");
    const wrongFloor = labRows.find((l) => str(l.building, 32) !== building);
    if (wrongFloor) {
      throw Errors.validation(
        `实验室「${str(wrongFloor.building, 32)}」不属于本层，无法放进 ${building} 的底图`,
      );
    }

    // upsert 底图。必须用 $queryRaw 而不是 $executeRaw：
    // executeRaw 拿不到 RETURNING 的 id，而后面要拿 id 写格子。
    const planRows = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_lab_floor_plans (building, title, cols, note)
      VALUES (${building}, ${title}, ${cols}, ${note || null})
      ON CONFLICT (building) WHERE deleted_at IS NULL
      DO UPDATE SET title = EXCLUDED.title, cols = EXCLUDED.cols,
                    note = EXCLUDED.note, updated_at = now()
      RETURNING id::text AS id
    `);
    const pid = str(planRows[0]?.id, 64);
    if (!pid) throw Errors.internal("底图保存失败");

    // 整体覆盖格子
    await this.exec(Prisma.sql`
      UPDATE v2_lab_floor_cells SET deleted_at = now()
       WHERE plan_id = ${pid}::uuid AND deleted_at IS NULL
    `);
    for (const c of cells) {
      const labId = str(c.lab_id, 64);
      const x = Math.max(0, Math.min(50, num(c.x)));
      const y = Math.max(0, Math.min(50, num(c.y)));
      const w = Math.max(1, Math.min(6, num(c.w, 1)));
      const h = Math.max(1, Math.min(6, num(c.h, 1)));
      const label = str(c.label, 64);
      await this.exec(Prisma.sql`
        INSERT INTO v2_lab_floor_cells (plan_id, lab_id, x, y, w, h, label)
        VALUES (${pid}::uuid, ${labId}::uuid, ${x}, ${y}, ${w}, ${h}, ${label || null})
        ON CONFLICT (plan_id, lab_id) WHERE deleted_at IS NULL
        DO UPDATE SET x = EXCLUDED.x, y = EXCLUDED.y, w = EXCLUDED.w,
                      h = EXCLUDED.h, label = EXCLUDED.label, deleted_at = NULL
      `);
    }

    return { ok: true, id: pid, building, cells: cells.length };
  }

  /** 删除某层底图（回到自动排布）。 */
  async removePlan(actor: AuthUser, id: string) {
    this.assertCanEdit(actor);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text FROM v2_lab_floor_plans
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    if (!rows.length) throw Errors.notFound("底图不存在");
    await this.exec(Prisma.sql`
      UPDATE v2_lab_floor_cells SET deleted_at = now()
       WHERE plan_id = ${id}::uuid AND deleted_at IS NULL
    `);
    await this.exec(Prisma.sql`
      UPDATE v2_lab_floor_plans SET deleted_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  // ==========================================================
  // 4. 占用快照（回看「当时谁在用」）
  // ==========================================================

  /** 落一份当前占用快照。 */
  async snapshot(actor: AuthUser) {
    this.assertCanEdit(actor);
    const date = new Date().toISOString().slice(0, 10);
    const occ = await this.computeOccupancy(date);
    const plans = await this.rows<Row>(Prisma.sql`
      SELECT id::text FROM v2_lab_floor_plans WHERE deleted_at IS NULL
    `);
    if (!plans.length) return { ok: true, saved: 0, reason: "还没有底图" };

    let saved = 0;
    for (const p of plans) {
      const pid = str(p.id, 64);
      for (const o of occ) {
        await this.exec(Prisma.sql`
          INSERT INTO v2_lab_occupancy_snapshots (plan_id, lab_id, state, occupancy, detail)
          VALUES (${pid}::uuid, ${str(o.lab_id, 64)}::uuid, ${str(o.state, 16)}, ${num(o.occupancy)},
                  ${JSON.stringify({ current_user: o.current_user ?? null, next_user: o.next_user ?? null })}::jsonb)
        `);
        saved += 1;
      }
    }
    return { ok: true, saved };
  }

  /** 看某层楼最近若干份快照。 */
  async history(actor: AuthUser, q: Q) {
    // 快照 detail 里存的是「当时/下一场是谁」。学生可以调这个接口，
    // 所以这里必须同样裁一遍，否则平面图挡住的人名能从历史回看里绕出来。
    const showNames = actor.role !== "student";
    const limit = Math.max(1, Math.min(50, num(q.limit, 10)));
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.plan_id::text, s.lab_id::text, s.taken_at, s.state, s.occupancy,
             s.detail, l.name AS lab_name, l.room_code, p.building
        FROM v2_lab_occupancy_snapshots s
        JOIN labs l ON l.id = s.lab_id
        JOIN v2_lab_floor_plans p ON p.id = s.plan_id
       ORDER BY s.taken_at DESC, l.room_code
       LIMIT ${limit * 50}
    `);
    const items = rows.map((r) => ({
      id: str(r.id, 64),
      plan_id: str(r.plan_id, 64),
      lab_id: str(r.lab_id, 64),
      lab_name: str(r.lab_name, 120),
      room_code: str(r.room_code, 32),
      building: str(r.building, 32),
      taken_at: r.taken_at,
      state: str(r.state, 16),
      occupancy: num(r.occupancy),
      // detail 目前只有两个人名字段，学生一律给空对象；
      // 将来若往 detail 里加非敏感字段，记得在这里改成白名单而不是整个放开。
      detail: showNames ? (r.detail ?? {}) : {},
    }));
    return { items, limit };
  }
}
