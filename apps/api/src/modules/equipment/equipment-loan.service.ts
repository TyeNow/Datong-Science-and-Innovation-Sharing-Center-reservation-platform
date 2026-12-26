import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { Errors } from '../../common/errors/app-error';
import { AuthUser } from '../../common/guards/auth.types';
import { PrismaService } from '../../common/prisma/prisma.service';

type Row = Record<string, unknown>;

function str(v: unknown, max = 500): string {
  return String(v ?? '').slice(0, max).trim();
}
function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function uuid(v: unknown): string | null {
  const s = str(v, 64);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

/** 归还时登记的器材状况。 */
export const LOAN_CONDITIONS = ['intact', 'damaged', 'missing'] as const;
export type LoanCondition = (typeof LOAN_CONDITIONS)[number];

export const CONDITION_LABELS: Record<LoanCondition, string> = {
  intact: '完好',
  damaged: '损坏',
  missing: '缺失',
};

/**
 * V2.4 · 器材领用 — 归还 — 损耗闭环
 *
 * 背景：器材有「数量 / 状态 / 使用率」，但没有领用单。
 * 学生借了 3 个烧杯、实际烧坏 1 个，系统不知道；实验室的烧杯快用完了也没人知道。
 *
 * 三层口径：
 *  1. 领用单（v2_equipment_loans）：借用 → 归还，归还时登记完好 / 损坏 / 缺失；
 *  2. 可用数量 = 台账数量 − 未归还借出数 − 累计损坏 − 累计缺失；
 *  3. 低阈值告警：可用数量低于 stock_threshold 时进管理员待办。
 *
 * 权限：
 *  - 学生：可领用（限自己）、可归还自己借的；
 *  - 教师：可代任何学生领用/归还；
 *  - 管理员：全部 + 台账阈值维护。
 */
@Injectable()
export class EquipmentLoanService {
  constructor(private readonly prisma: PrismaService) {}

  private async rows<T = Row>(sql: Prisma.Sql): Promise<T[]> {
    return this.prisma.$queryRaw<T[]>(sql);
  }

  /**
   * 可用数量口径。
   * 注意损坏与缺失是「已损耗」的部分，累计到台账上后不再重复扣减；
   * 只有未归还的借出量在借出期间占用。
   */
  async availableQty(linkId: string): Promise<number> {
    const rows = await this.rows<{ available: number }>(Prisma.sql`
      SELECT (
        el.quantity
        - el.damaged_count
        - el.missing_count
        - COALESCE((
            SELECT SUM(l.quantity) FROM v2_equipment_loans l
             WHERE l.equipment_lab_id = el.id AND l.status = 'borrowed'
          ), 0)
      )::int AS available
        FROM v2_equipment_lab el WHERE el.id = ${linkId}::uuid
    `);
    return Math.max(0, num(rows[0]?.available, 0));
  }

  /** 领用单列表。 */
  async list(actor: AuthUser, q: Row) {
    const labId = uuid(q.lab_id);
    const status = str(q.status, 16);
    const mine = actor.role === 'student';
    const borrowerId = mine ? actor.id : uuid(q.borrower_id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text, l.equipment_id::text, l.equipment_lab_id::text, l.lab_id::text,
             l.session_id::text, l.borrower_id::text, l.quantity, l.unit, l.name_snapshot,
             l.status, l.condition, l.returned_qty, l.returned_at, l.note, l.created_at,
             lab.name AS lab_name, u.name AS borrower_name, u.class_name,
             op.name AS returned_by_name
        FROM v2_equipment_loans l
        LEFT JOIN users u ON u.id = l.borrower_id
        LEFT JOIN users op ON op.id = l.returned_by
        JOIN labs lab ON lab.id = l.lab_id
       WHERE TRUE
         ${labId ? Prisma.sql`AND l.lab_id = ${labId}::uuid` : Prisma.empty}
         ${status && status !== 'all' ? Prisma.sql`AND l.status = ${status}` : Prisma.empty}
         ${borrowerId ? Prisma.sql`AND l.borrower_id = ${borrowerId}::uuid` : Prisma.empty}
       ORDER BY l.created_at DESC
       LIMIT 300
    `);
    return { items: rows.map((r) => this.decorate(r)) };
  }

  private decorate(r: Row): Row {
    const condition = str(r.condition, 16);
    return {
      ...r,
      condition_label: condition ? CONDITION_LABELS[condition as LoanCondition] ?? condition : null,
      is_overdue: this.isOverdue(r),
    };
  }

  /** 超过 7 天未归还算超期（老师该催了）。 */
  private isOverdue(r: Row): boolean {
    if (str(r.status, 16) !== 'borrowed') return false;
    const created = new Date(str(r.created_at, 40)).getTime();
    if (!Number.isFinite(created)) return false;
    return Date.now() - created > 7 * 24 * 3600 * 1000;
  }

  /**
   * 领用：借用一件器材。
   * 借出量不得超过当前可用数量——这是闭环存在的关键约束。
   */
  async borrow(actor: AuthUser, body: Row) {
    const linkId = uuid(body.equipment_lab_id) ?? uuid(body.link_id);
    if (!linkId) throw Errors.validation('请选择器材');
    const quantity = Math.max(1, Math.min(999, Math.round(num(body.quantity, 1))));
    const labId = uuid(body.lab_id);
    const sessionId = uuid(body.session_id);
    // 领用人：教师可代学生领用，学生只能领自己的
    const borrowerId = actor.role === 'student' ? actor.id : uuid(body.borrower_id) ?? actor.id;

    const link = await this.prisma.v2EquipmentLab.findFirst({
      where: { id: linkId, deletedAt: null },
      select: { id: true, labId: true, equipmentId: true, status: true, quantity: true },
    });
    if (!link) throw Errors.notFound('器材不存在或已解绑');
    if (link.status === 'disabled') throw Errors.conflict('该器材已停用');
    if (labId && link.labId !== labId) throw Errors.validation('器材与实验室不匹配');

    const available = await this.availableQty(linkId);
    if (available < quantity) {
      throw Errors.conflict(
        `可用数量不足：当前可用 ${available} 件，本次申请 ${quantity} 件`,
      );
    }

    const equipment = await this.prisma.v2Equipment.findFirst({
      where: { id: link.equipmentId, deletedAt: null },
      select: { name: true },
    });
    if (!equipment) throw Errors.notFound('器材主数据不存在');

    const created = await this.prisma.v2EquipmentLoan.create({
      data: {
        equipmentId: link.equipmentId,
        equipmentLabId: link.id,
        labId: link.labId,
        sessionId,
        borrowerId,
        quantity,
        unit: str(body.unit, 24) || '件',
        nameSnapshot: equipment.name,
        status: 'borrowed',
        note: str(body.note, 1000) || null,
      },
      select: { id: true },
    });
    return { ok: true, id: created.id, available: available - quantity };
  }

  /**
   * 归还：登记完好 / 损坏 / 缺失。
   * - intact：正常归还，不动台账；
   * - damaged：累计损坏 +1，器材可用数相应减少；
   * - missing：判定丢失，累计缺失 +1。
   */
  async returnLoan(actor: AuthUser, id: string, body: Row) {
    const loanId = uuid(id);
    if (!loanId) throw Errors.validation('领用单编号不合法');
    const loan = await this.prisma.v2EquipmentLoan.findFirst({
      where: { id: loanId },
      select: {
        id: true,
        equipmentLabId: true,
        borrowerId: true,
        quantity: true,
        status: true,
      },
    });
    if (!loan) throw Errors.notFound('领用单不存在');
    if (actor.role === 'student' && loan.borrowerId !== actor.id) {
      throw Errors.forbidden('只能归还自己借用的器材');
    }
    if (loan.status !== 'borrowed') throw Errors.conflict('该领用单已归还');

    const raw = str(body.condition, 16) || 'intact';
    if (!(LOAN_CONDITIONS as readonly string[]).includes(raw)) {
      throw Errors.validation('归还状况只能是完好、损坏或缺失');
    }
    const condition = raw as LoanCondition;
    const returnedQty = Math.max(
      0,
      Math.min(loan.quantity, Math.round(num(body.returned_qty, loan.quantity))),
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.v2EquipmentLoan.update({
        where: { id: loanId },
        data: {
          status: condition === 'missing' ? 'lost' : 'returned',
          condition,
          returnedQty,
          returnedBy: actor.id,
          returnedAt: new Date(),
          note: str(body.note, 1000) || null,
        },
      });
      // 损耗累计到台账：可用数量 = 数量 − 损坏 − 缺失 − 未归还借出
      if (loan.equipmentLabId && condition !== 'intact') {
        const lost = condition === 'missing' ? returnedQty : 0;
        const damaged = condition === 'damaged' ? returnedQty : 0;
        await tx.v2EquipmentLab.updateMany({
          where: { id: loan.equipmentLabId, deletedAt: null },
          data: {
            damagedCount: { increment: damaged },
            missingCount: { increment: lost },
          },
        });
      }
    });

    return { ok: true, condition, condition_label: CONDITION_LABELS[condition] };
  }

  /**
   * 库存台账：每间实验室每件器材的数量、可用数、损耗与告警状态。
   */
  async stock(actor: AuthUser, q: Row) {
    if (actor.role === 'student') throw Errors.forbidden('库存台账仅管理员与教师可见');
    const labId = uuid(q.lab_id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT el.id::text AS link_id, el.lab_id::text, lab.name AS lab_name, lab.room_code,
             e.id::text AS equipment_id, e.name, e.code, e.category, e.hazard_tags,
             el.quantity, el.status, el.stock_threshold, el.damaged_count, el.missing_count,
             COALESCE((
               SELECT SUM(l.quantity) FROM v2_equipment_loans l
                WHERE l.equipment_lab_id = el.id AND l.status = 'borrowed'
             ), 0)::int AS borrowed_out,
             (el.quantity - el.damaged_count - el.missing_count
              - COALESCE((SELECT SUM(l.quantity) FROM v2_equipment_loans l
                           WHERE l.equipment_lab_id = el.id AND l.status = 'borrowed'), 0)
             )::int AS available
        FROM v2_equipment_lab el
        JOIN v2_equipment e ON e.id = el.equipment_id
        JOIN labs lab ON lab.id = el.lab_id
       WHERE el.deleted_at IS NULL AND e.deleted_at IS NULL
         ${labId ? Prisma.sql`AND el.lab_id = ${labId}::uuid` : Prisma.empty}
       ORDER BY lab.room_code, e.name
       LIMIT 500
    `);
    const items = rows.map((r) => {
      const available = num(r.available, 0);
      const threshold = num(r.stock_threshold, 0);
      return {
        ...r,
        low_stock: threshold > 0 && available <= threshold,
      };
    });
    return {
      items,
      alerts: items.filter((r) => r.low_stock),
    };
  }

  /** 设置告警阈值（0 = 不提醒）。 */
  async setThreshold(actor: AuthUser, linkId: string, threshold: number) {
    if (actor.role === 'student') throw Errors.forbidden('仅管理员与教师可设置阈值');
    const id = uuid(linkId);
    if (!id) throw Errors.validation('器材挂接编号不合法');
    const value = Math.max(0, Math.min(9999, Math.round(num(threshold, 0))));
    const row = await this.prisma.v2EquipmentLab.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw Errors.notFound('器材挂接记录不存在');
    await this.prisma.v2EquipmentLab.update({
      where: { id },
      data: { stockThreshold: value },
    });
    return { ok: true, stock_threshold: value };
  }

  /**
   * 待办：低库存告警 + 超期未归还。
   * 这两条是器材闭环里真正需要人去处理的事。
   */
  async pending(actor: AuthUser) {
    if (actor.role === 'student') throw Errors.forbidden('器材待办仅管理员与教师可见');
    const low = await this.rows<Row>(Prisma.sql`
      SELECT el.id::text AS link_id, el.lab_id::text, lab.name AS lab_name,
             e.name AS equipment_name, el.quantity, el.stock_threshold,
             (el.quantity - el.damaged_count - el.missing_count
              - COALESCE((SELECT SUM(l.quantity) FROM v2_equipment_loans l
                           WHERE l.equipment_lab_id = el.id AND l.status = 'borrowed'), 0)
             )::int AS available
        FROM v2_equipment_lab el
        JOIN v2_equipment e ON e.id = el.equipment_id
        JOIN labs lab ON lab.id = el.lab_id
       WHERE el.deleted_at IS NULL AND e.deleted_at IS NULL
         AND el.stock_threshold > 0
         AND (el.quantity - el.damaged_count - el.missing_count
              - COALESCE((SELECT SUM(l.quantity) FROM v2_equipment_loans l
                           WHERE l.equipment_lab_id = el.id AND l.status = 'borrowed'), 0)
             ) <= el.stock_threshold
       ORDER BY available ASC
       LIMIT 100
    `);
    const overdue = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text, l.name_snapshot, l.quantity, l.unit, l.created_at,
             u.name AS borrower_name, u.class_name, lab.name AS lab_name
        FROM v2_equipment_loans l
        JOIN users u ON u.id = l.borrower_id
        JOIN labs lab ON lab.id = l.lab_id
       WHERE l.status = 'borrowed' AND l.created_at < now() - interval '7 days'
       ORDER BY l.created_at
       LIMIT 100
    `);
    return { low_stock: low, overdue };
  }
}
