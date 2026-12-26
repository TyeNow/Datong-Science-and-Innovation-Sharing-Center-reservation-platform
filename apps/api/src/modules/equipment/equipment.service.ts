import { Injectable } from "@nestjs/common";
import ExcelJS from "exceljs";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { importExportLimiter } from "../../common/utils/rate-limit";

/**
 * V2.2 · 实验器材模块
 *
 * 与旧「设备台账」的本质区别：
 *  - 旧版器材直接挂 lab_id，一件器材只属于一间实验室；
 *  - 新版器材是全局定义，通过 v2_equipment_lab 挂到多间实验室，
 *    每间单独记数量与状态（B1a / B1e）。
 *  - 学生在申请实验选完实验室后，从该实验室的器材里多选（选填），
 *    选中项写进 v2_request_equipment 明细表，带名称与危险标签快照（B1g），
 *    器材被删或改名后历史仍读得懂，使用率也能溯源（B1h）。
 *
 * 危险标签固定枚举（B1c / B1f），六项可叠加。
 */

export const HAZARD_TAGS = [
  "dangerous",
  "fire",
  "electricity",
  "ppe",
  "precursor",
  "teacher_required",
] as const;
export type HazardTag = (typeof HAZARD_TAGS)[number];

export const HAZARD_LABELS: Record<HazardTag, string> = {
  dangerous: "危险品",
  fire: "用火",
  electricity: "用电",
  ppe: "需护具",
  precursor: "易制毒",
  teacher_required: "需教师在场",
};

const EQUIPMENT_STATUS = ["available", "maintenance", "disabled"] as const;
const OPERATIONS = ["新增", "修改", "删除", "create", "update", "delete"] as const;
const MAX_ROWS = 1000;
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * 器材类别：受控枚举。
 *
 * 之前 category 是自由文本，单条创建时 `str(body.category,32) || "general"` 什么都能进，
 * Excel 导入又硬编码成 "general"，导致库里同时躺着「测量仪器」和 "general" 两种写法，
 * 按类别筛选根本没法用。现在收敛成固定枚举 + 中文标签，导入与单条创建走同一套校验。
 */
const EQUIPMENT_CATEGORIES = [
  "general",
  "instrument",
  "glassware",
  "reagent",
  "machine",
  "safety",
  "other",
] as const;

export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];

const CATEGORY_LABELS: Record<EquipmentCategory, string> = {
  general: "通用器材",
  instrument: "测量仪器",
  glassware: "玻璃器皿",
  reagent: "试剂耗材",
  machine: "大型设备",
  safety: "安全防护",
  other: "其他",
};

/** 类别归一：接受枚举 key，也接受中文标签；都不匹配时返回 null。 */
function parseCategory(input: unknown): EquipmentCategory | null {
  const raw = str(input, 40).toLowerCase();
  if (!raw) return "general";
  const direct = EQUIPMENT_CATEGORIES.find((c) => c === raw);
  if (direct) return direct;
  const byLabel = EQUIPMENT_CATEGORIES.find((c) => CATEGORY_LABELS[c] === str(input, 40));
  return byLabel ?? null;
}

/** Excel 模板九列 + 操作列。列为中文表头，管理员照着填即可。 */
const COLUMNS: Array<{ header: string; key: string; width: number }> = [
  { header: "实验室", key: "lab", width: 22 },
  { header: "器材名称", key: "name", width: 24 },
  { header: "编号", key: "code", width: 18 },
  { header: "类别", key: "category", width: 14 },
  { header: "数量", key: "quantity", width: 10 },
  { header: "危险标签", key: "hazards", width: 28 },
  { header: "状态", key: "status", width: 14 },
  { header: "备注", key: "note", width: 30 },
  { header: "操作", key: "operation", width: 12 },
];

type Row = Record<string, unknown>;

function str(v: unknown, max = 500): string {
  return String(v ?? "").slice(0, max).trim();
}
function int(v: unknown, fallback = 1): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(9999, Math.max(0, Math.trunc(n))) : fallback;
}
/** 把中英文标签统一解析成枚举 key；不认识的标签直接丢弃，不整行失败。 */
function parseHazards(v: unknown): HazardTag[] {
  const raw = str(v, 300);
  if (!raw) return [];
  const parts = raw.split(/[,，、;；\s]+/).filter(Boolean);
  const out = new Set<HazardTag>();
  for (const p of parts) {
    const lower = p.toLowerCase();
    const byKey = HAZARD_TAGS.find((t) => t === lower);
    if (byKey) out.add(byKey);
    else {
      const byLabel = (Object.keys(HAZARD_LABELS) as HazardTag[]).find(
        (t) => HAZARD_LABELS[t] === p,
      );
      if (byLabel) out.add(byLabel);
    }
  }
  return [...out];
}
function parseStatus(v: unknown): string {
  const s = str(v, 32).toLowerCase();
  if (EQUIPMENT_STATUS.includes(s as (typeof EQUIPMENT_STATUS)[number])) return s;
  const cn: Record<string, string> = { 可用: "available", 维修: "maintenance", 停用: "disabled" };
  return cn[str(v, 32)] ?? "available";
}

@Injectable()
export class EquipmentService {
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

  private requireManager(actor: AuthUser): void {
    if (actor.role !== "admin" && actor.role !== "teacher") {
      throw Errors.forbidden("仅管理员与教师可维护器材");
    }
  }

  /** 器材主数据列表（可按实验室筛选），带每间实验室的数量/状态。 */
  async list(actor: AuthUser, q: Record<string, string | undefined>) {
    const labId = str(q.lab_id, 64);
    const items = await this.rows(Prisma.sql`
      SELECT e.id::text, e.code, e.name, e.model, e.category, e.hazard_tags,
             e.note, e.created_at, e.updated_at,
             COALESCE(
               (SELECT json_agg(json_build_object(
                   'link_id', el.id::text, 'lab_id', el.lab_id::text,
                   'lab_name', l.name, 'quantity', el.quantity, 'status', el.status
                 ) ORDER BY l.room_code)
                  FROM v2_equipment_lab el JOIN labs l ON l.id = el.lab_id
                 WHERE el.equipment_id = e.id AND el.deleted_at IS NULL),
               '[]'::json
             ) AS labs
        FROM v2_equipment e
       WHERE e.deleted_at IS NULL
         ${labId ? Prisma.sql`AND EXISTS (
              SELECT 1 FROM v2_equipment_lab el
               WHERE el.equipment_id = e.id AND el.lab_id = ${labId}::uuid
                 AND el.deleted_at IS NULL)` : Prisma.empty}
       ORDER BY e.name
       LIMIT 500
    `);
    return { items };
  }

  /**
   * 学生申请页用：给出某间实验室可选的器材（名称、数量、危险标签）。
   * 不暴露库存占用数字，也不暴露其他实验室的器材（B10）。
   */
  async optionsForLab(labId: string) {
    if (!labId) return { items: [] as Row[] };
    const items = await this.rows(Prisma.sql`
      SELECT e.id::text, el.id::text AS link_id, e.name, e.code,
             el.quantity, el.status, e.hazard_tags
        FROM v2_equipment_lab el
        JOIN v2_equipment e ON e.id = el.equipment_id
       WHERE el.lab_id = ${labId}::uuid AND el.deleted_at IS NULL
         AND e.deleted_at IS NULL AND el.status <> 'disabled'
       ORDER BY e.name
       LIMIT 300
    `);
    return {
      items: items.map((r) => ({
        ...r,
        hazard_labels: (Array.isArray(r.hazard_tags) ? r.hazard_tags : []).map(
          (t: string) => HAZARD_LABELS[t as HazardTag] ?? t,
        ),
      })),
    };
  }

  /** 新增 / 修改器材主数据 + 挂接实验室（幂等 upsert 到关联表）。 */
  async save(actor: AuthUser, body: Row) {
    this.requireManager(actor);
    const name = str(body.name, 120);
    if (!name) throw Errors.validation("请填写器材名称");
    const labId = str(body.lab_id, 64);
    if (!labId) throw Errors.validation("请选择实验室");
    const lab = await this.prisma.lab.findFirst({
      where: { id: labId, deletedAt: null },
      select: { id: true },
    });
    if (!lab) throw Errors.validation("实验室不存在");
    const tags = parseHazards(
      Array.isArray(body.hazard_tags) ? body.hazard_tags.join(",") : body.hazard_tags,
    );
    // Prisma.join 对空数组会直接抛错（Expected `join([])` to be called with an
    // array of multiple elements），没有危险标签的器材一保存就是 500。这里必须显式兜底。
    const tagsSql = tags.length
      ? Prisma.sql`ARRAY[${Prisma.join(tags)}]::TEXT[]`
      : Prisma.sql`'{}'::TEXT[]`;
    const id = str(body.id, 64);
    const code = str(body.code, 64) || null;
    const quantity = int(body.quantity, 1);
    const status = parseStatus(body.status);
    const category = parseCategory(body.category);
    if (!category) {
      throw Errors.validation(
        `器材类别不合法，可选：${Object.values(CATEGORY_LABELS).join("、")}`,
      );
    }

    if (id) {
      await this.exec(Prisma.sql`
        UPDATE v2_equipment SET name=${name}, code=${code}, model=${str(body.model, 80) || null},
               category=${category},
               hazard_tags=${tagsSql}, note=${str(body.note, 1000) || null}, updated_at=now()
         WHERE id=${id}::uuid AND deleted_at IS NULL
      `);
      await this.link(id, labId, quantity, status);
      return { ok: true, id };
    }
    const out = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_equipment (code, name, model, category, hazard_tags, note, created_at, updated_at)
      VALUES (${code}, ${name}, ${str(body.model, 80) || null},
              ${category}, ${tagsSql},
              ${str(body.note, 1000) || null}, now(), now())
      RETURNING id::text
    `);
    const newId = out[0]?.id;
    if (!newId) throw Errors.internal("器材创建失败");
    await this.link(newId, labId, quantity, status);
    return { ok: true, id: newId };
  }

  private async link(equipmentId: string, labId: string, quantity: number, status: string) {
    await this.exec(Prisma.sql`
      INSERT INTO v2_equipment_lab (equipment_id, lab_id, quantity, status, created_at, updated_at)
      VALUES (${equipmentId}::uuid, ${labId}::uuid, ${quantity}, ${status}, now(), now())
      ON CONFLICT (equipment_id, lab_id) WHERE deleted_at IS NULL
      DO UPDATE SET quantity=EXCLUDED.quantity, status=EXCLUDED.status, updated_at=now()
    `);
  }

  /** 软删器材主数据（B1j：名称快照保留，使用率历史不丢）。 */
  async remove(actor: AuthUser, id: string) {
    this.requireManager(actor);
    await this.exec(Prisma.sql`
      UPDATE v2_equipment SET deleted_at=now(), updated_at=now()
       WHERE id=${id}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  /** 解绑某间实验室下的器材（不清主数据）。 */
  async unlink(actor: AuthUser, linkId: string) {
    this.requireManager(actor);
    await this.exec(Prisma.sql`
      UPDATE v2_equipment_lab SET deleted_at=now(), updated_at=now()
       WHERE id=${linkId}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  /** 模板下载：带表头、示例行、标签说明，列宽与下拉校验。 */
  async template(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("器材批量导入");
    sheet.columns = COLUMNS;
    sheet.getRow(1).font = { bold: true };
    sheet.addRow({
      lab: "化学·普通(115)",
      name: "显微镜",
      code: "WJ-001",
      category: "测量仪器",
      quantity: 5,
      hazards: "易制毒,需护具",
      status: "可用",
      note: "示例行，导入前请删除",
      operation: "新增",
    });
    const note = workbook.addWorksheet("填写说明");
    note.addRow(["字段", "说明"]);
    note.addRow(["实验室", "必须填已存在的实验室名称或房间号，不存在的行会被跳过并回报"]);
    note.addRow(["操作", "新增 / 修改 / 删除，三选一；留空默认「新增」"]);
    note.addRow(["定位键", "修改与删除按「实验室 + 器材名称」定位，不看 ID"]);
    note.addRow(["类别", `可选：${Object.values(CATEGORY_LABELS).join("、")}；留空默认「通用器材」，填错会被跳过并回报`]);
    note.addRow(["数量", "整数，0–9999，留空默认 1"]);
    note.addRow(["状态", "可用 / 维修 / 停用"]);
    note.addRow(["危险标签", `可选：${Object.values(HAZARD_LABELS).join("、")}；多个用逗号分隔`]);
    note.addRow(["上限", `单次最多 ${MAX_ROWS} 行 / 10MB`]);
    note.getColumn(1).width = 16;
    note.getColumn(2).width = 80;
    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  /** 导出当前全部器材（含挂接实验室），便于管理员核对后再批量改。 */
  async exportAll(actor: AuthUser): Promise<Buffer> {
    this.requireManager(actor);
    const rows = await this.rows(Prisma.sql`
      SELECT l.name AS lab, e.name, e.code,
             COALESCE(
               (SELECT c FROM unnest(ARRAY['general','instrument','glassware','reagent','machine','safety','other']::text[]) AS c
                 WHERE c = e.category),
               'general'
             ) AS category,
             el.quantity,
             array_to_string(
               ARRAY(SELECT COALESCE(
                 CASE t.tag
                   WHEN 'dangerous' THEN '危险品' WHEN 'fire' THEN '用火'
                   WHEN 'electricity' THEN '用电' WHEN 'ppe' THEN '需护具'
                   WHEN 'precursor' THEN '易制毒' WHEN 'teacher_required' THEN '需教师在场'
                   ELSE t.tag END, '') FROM unnest(e.hazard_tags) AS t(tag)
               ), ',') AS hazards,
             CASE el.status WHEN 'available' THEN '可用'
                  WHEN 'maintenance' THEN '维修' ELSE '停用' END AS status,
             e.note, '' AS operation
        FROM v2_equipment_lab el
        JOIN v2_equipment e ON e.id = el.equipment_id
        JOIN labs l ON l.id = el.lab_id
       WHERE el.deleted_at IS NULL AND e.deleted_at IS NULL AND l.deleted_at IS NULL
       ORDER BY l.room_code, e.name
       LIMIT ${MAX_ROWS}
    `);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("器材清单");
    sheet.columns = COLUMNS;
    sheet.getRow(1).font = { bold: true };
    for (const r of rows) {
      sheet.addRow(
        COLUMNS.map((c) => {
          const v = r[c.key] ?? "";
          // 类别导出中文标签，与模板的填写说明保持一致
          if (c.key === "category") return CATEGORY_LABELS[v as EquipmentCategory] ?? "通用器材";
          return v;
        }),
      );
    }
    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  /**
   * 批量导入：真 .xlsx 解析；一张表可跨多间实验室；坏行跳过并逐条回报。
   * 返回 { total, created, updated, deleted, skipped }，与 users/import 范式一致。
   */
  async importFile(actor: AuthUser, file: Express.Multer.File) {
    this.requireManager(actor);
    if (!file?.buffer) throw Errors.validation("请上传 .xlsx 文件");
    if (file.size > MAX_BYTES) throw Errors.validation("文件超过 10MB，请拆分后导入");
    const hit = await importExportLimiter.hit(`equipment-import:${actor.id}`);
    if (!hit.allowed) throw Errors.importRate();

    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file.buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw Errors.validation("无法解析 Excel，请使用模板文件（.xlsx）");
    }
    const sheet = workbook.worksheets[0];
    if (!sheet) throw Errors.validation("Excel 里没有工作表");

    // 按表头定位列，容忍列顺序调整与多余空列
    const headerRow = sheet.getRow(1);
    const keyByCol = new Map<number, string>();
    headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
      const title = str(cell.value, 32);
      const colDef = COLUMNS.find((c) => c.header === title || c.key === title);
      if (colDef) keyByCol.set(col, colDef.key);
    });
    if (![...keyByCol.values()].includes("lab") || ![...keyByCol.values()].includes("name")) {
      throw Errors.validation("缺少「实验室」或「器材名称」列，请使用模板");
    }

    const labs = await this.prisma.lab.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, roomCode: true },
    });
    const labByName = new Map<string, string>();
    for (const l of labs) {
      labByName.set(l.name, l.id);
      labByName.set(l.roomCode, l.id);
      labByName.set(`${l.roomCode} ${l.name}`, l.id);
    }

    const skipped: Array<{ row: number; reason: string }> = [];
    let created = 0;
    let updated = 0;
    let deleted = 0;
    let total = 0;
    const maxRow = Math.min(sheet.rowCount, MAX_ROWS + 1);

    for (let r = 2; r <= maxRow; r += 1) {
      const row = sheet.getRow(r);
      const data: Record<string, string> = {};
      keyByCol.forEach((key, col) => {
        data[key] = str(row.getCell(col).value, 1000);
      });
      if (!data.lab && !data.name && !data.operation) continue;
      total += 1;
      if (!data.lab || !data.name) {
        skipped.push({ row: r, reason: "实验室或器材名称为空" });
        continue;
      }
      const labId = labByName.get(data.lab);
      if (!labId) {
        skipped.push({ row: r, reason: `实验室不存在：${data.lab.slice(0, 40)}` });
        continue;
      }
      const op = (data.operation || "新增").toLowerCase();
      const operation = { create: "新增", 新增: "新增", update: "修改", 修改: "修改", delete: "删除", 删除: "删除" }[op]
        ?? "新增";
      if (!OPERATIONS.some((o) => o === operation || o === op)) {
        skipped.push({ row: r, reason: `未知操作：${data.operation.slice(0, 20)}` });
        continue;
      }

      try {
        if (operation === "删除") {
          const n = await this.exec(Prisma.sql`
            UPDATE v2_equipment_lab SET deleted_at=now(), updated_at=now()
             WHERE id IN (
               SELECT el.id FROM v2_equipment_lab el
                 JOIN v2_equipment e ON e.id = el.equipment_id
                WHERE el.lab_id = ${labId}::uuid AND el.deleted_at IS NULL
                  AND e.deleted_at IS NULL AND e.name = ${data.name.slice(0, 120)}
             )
          `);
          if (n > 0) deleted += 1;
          else skipped.push({ row: r, reason: "未找到对应器材关联，删除跳过" });
          continue;
        }
        const tags = parseHazards(data.hazards);
        // 同上：空危险标签不能直接 Prisma.join([])
        const tagsSql = tags.length
          ? Prisma.sql`ARRAY[${Prisma.join(tags)}]::TEXT[]`
          : Prisma.sql`'{}'::TEXT[]`;
        const quantity = int(data.quantity, 1);
        const status = parseStatus(data.status);
        // 类别：空值默认「通用器材」，非法值跳过该行并回报原因（与实验室不存在的处理一致）
        const category = parseCategory(data.category);
        if (!category) {
          skipped.push({
            row: r,
            reason: `器材类别不合法（${String(data.category).slice(0, 20)}），可选：${Object.values(CATEGORY_LABELS).join("、")}`,
          });
          continue;
        }
        // 定位键 = 实验室 + 器材名称（B4）
        const existing = await this.rows<{ id: string }>(Prisma.sql`
          SELECT e.id::text FROM v2_equipment e
            JOIN v2_equipment_lab el ON el.equipment_id = e.id
           WHERE el.lab_id = ${labId}::uuid AND el.deleted_at IS NULL
             AND e.deleted_at IS NULL AND e.name = ${data.name.slice(0, 120)}
           LIMIT 1
        `);
        let equipmentId = existing[0]?.id;
        if (equipmentId) {
          await this.exec(Prisma.sql`
            UPDATE v2_equipment SET code=${str(data.code, 64) || null},
                   category=${category}, hazard_tags=${tagsSql}, note=${str(data.note, 1000) || null},
                   updated_at=now()
             WHERE id=${equipmentId}::uuid
          `);
          updated += 1;
        } else if (operation === "修改") {
          skipped.push({ row: r, reason: "未找到已有器材，修改跳过（如需新增请把操作改为新增）" });
          continue;
        } else {
          const out = await this.rows<{ id: string }>(Prisma.sql`
            INSERT INTO v2_equipment (code, name, category, hazard_tags, note, created_at, updated_at)
            VALUES (${str(data.code, 64) || null}, ${data.name.slice(0, 120)},
                    ${category}, ${tagsSql}, ${str(data.note, 1000) || null}, now(), now())
            RETURNING id::text
          `);
          equipmentId = out[0]?.id;
          if (!equipmentId) {
            skipped.push({ row: r, reason: "创建失败" });
            continue;
          }
          created += 1;
        }
        await this.link(equipmentId, labId, quantity, status);
      } catch (err) {
        // 单行失败不影响整批（B6）
        skipped.push({ row: r, reason: (err as Error).message.slice(0, 120) });
      }
    }
    return { total, created, updated, deleted, skipped };
  }

  /**
   * 器材使用率看板（B1h / B1l）：
   * 默认近 7 天 Top5，点击展开明细显示实验室 / 学生 / 借用时段，日期可调。
   * 口径：该器材在申请单明细里被选中的次数（B1h）。
   */
  async usage(actor: AuthUser, q: Record<string, string | undefined>) {
    if (actor.role === "student") throw Errors.forbidden("使用率看板仅管理员与教师可见");
    const days = Math.min(365, Math.max(1, Number(q.days) || 7));
    const top = Math.min(50, Math.max(1, Number(q.top) || 5));
    const from = str(q.from, 20);
    const to = str(q.to, 20);
    const sinceSql = from
      ? Prisma.sql`AND re.created_at >= ${from}::date`
      : Prisma.sql`AND re.created_at >= now() - (${days} || ' days')::interval`;
    const untilSql = to ? Prisma.sql`AND re.created_at < (${to}::date + 1)` : Prisma.empty;

    const topRows = await this.rows(Prisma.sql`
      SELECT COALESCE(re.equipment_id::text, 'snapshot:' || re.name_snapshot) AS key,
             re.name_snapshot AS name, count(*)::int AS use_count,
             count(DISTINCT re.lab_id)::int AS lab_count
        FROM v2_request_equipment re
       WHERE 1=1 ${sinceSql} ${untilSql}
       GROUP BY 1, 2
       ORDER BY use_count DESC, name
       LIMIT ${top}
    `);
    return { items: topRows, days, top, from: from || null, to: to || null };
  }

  /** 点击 Top 项展开明细：哪间实验室、被哪个学生、什么时段借用。 */
  async usageDetail(actor: AuthUser, q: Record<string, string | undefined>) {
    if (actor.role === "student") throw Errors.forbidden("使用率明细仅管理员与教师可见");
    const name = str(q.name, 120);
    if (!name) return { items: [] as Row[] };
    const days = Math.min(365, Math.max(1, Number(q.days) || 7));
    const from = str(q.from, 20);
    const to = str(q.to, 20);
    const sinceSql = from
      ? Prisma.sql`AND re.created_at >= ${from}::date`
      : Prisma.sql`AND re.created_at >= now() - (${days} || ' days')::interval`;
    const untilSql = to ? Prisma.sql`AND re.created_at < (${to}::date + 1)` : Prisma.empty;
    const items = await this.rows(Prisma.sql`
      SELECT re.id::text, re.name_snapshot AS name, l.name AS lab_name,
             u.name AS student_name, re.session_date, re.period_label,
             re.quantity, re.created_at
        FROM v2_request_equipment re
        LEFT JOIN labs l ON l.id = re.lab_id
        LEFT JOIN users u ON u.id = re.student_id
       WHERE re.name_snapshot = ${name} ${sinceSql} ${untilSql}
       ORDER BY re.created_at DESC
       LIMIT 300
    `);
    return { items };
  }

  /** 六项危险标签字典，前端渲染复选框与红色警示用。 */
  hazardOptions() {
    return { items: HAZARD_TAGS.map((key) => ({ key, label: HAZARD_LABELS[key] })) };
  }

  /** 器材类别选项：前端表单下拉与 Excel 填写说明共用同一份口径。 */
  categoryOptions() {
    return {
      items: EQUIPMENT_CATEGORIES.map((key) => ({ key, label: CATEGORY_LABELS[key] })),
    };
  }
}
