import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { Errors } from '../../common/errors/app-error';
import { AuthUser } from '../../common/guards/auth.types';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  ALL_SAFETY_CHECK_ITEMS,
  SAFETY_BASELINE_ITEMS,
  buildChecklist,
  safetyItemByKey,
  type SafetyCheckItem,
} from './safety-check-presets';

type Row = Record<string, unknown>;

function str(v: unknown, max = 500): string {
  return String(v ?? '').slice(0, max).trim();
}
function bool(v: unknown): boolean {
  return v === true || v === 'true' || v === 1 || v === '1';
}

/**
 * V2.4 · 实验前安全检查表
 *
 * 一句话：把「勾一个框表示知道有危险」升级成「逐项动手确认过」。
 *
 * 三层结构：
 *  1. 检查项定义：按实验室危险标签（labs.hazards）自动生成；
 *     管理员可在「实验室与节次」里增删，删的是定义不是历史记录。
 *  2. 会话确认记录：每个实验会话签到后生成一份待确认清单，逐项打勾。
 *  3. 阻断判定：阻断项未全部确认时，会话不允许推进到「已归档」——
 *     这是这套东西存在的意义，否则它就只是一个可跳过的表单。
 *
 * 权限口径：
 *  - 学生：只能确认自己会话的检查项；
 *  - 教师：可确认本班/全校学生的会话（现场核验场景，教师代确认）；
 *  - 管理员：全校 + 检查项定义维护。
 */
@Injectable()
export class SafetyCheckService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------- 检查项定义 ----------------

  /**
   * 取某实验室的检查清单。
   *
   * 三层来源，缺一不可：
   *  1. 管理员维护的定义表（已存在的项按维护结果走）；
   *  2. 通用底线项——安全出口、灭火器、护目镜这些不是「有化学风险才要检查」，
   *     每间实验室都要做，因此无条件补齐，且不允许被停用；
   *  3. 按当前危险标签生成的专属项——危险标签改了要能补上新的专属项，
   *     否则管理员改一次标签，清单就永远停在旧状态。
   *
   * 关键口径（V2.4 修复）：
   * 只要某项检查仍然「适用于这间实验室当前的危险标签」，它就不允许被停用。
   * 之前专属项一旦被停用就再也回不来——createMany 撞 (lab_id, item_key) 唯一索引
   * 被静默跳过，而 stop 后的项前端根本列不出来，管理员想恢复也恢复不了。
   * 结果是明火实验室的「隔热垫与灭火毯到位」可以被悄悄摘掉。
   * 现在改成：适用的项自动恢复，只有人为改掉危险标签后它才真正消失。
   */
  async checklistForLab(labId: string): Promise<SafetyCheckItem[]> {
    const lab = await this.prisma.lab.findFirst({
      where: { id: labId, deletedAt: null },
      select: { hazards: true },
    });
    if (!lab) throw Errors.notFound('实验室不存在');

    // 当前危险标签下「应该存在」的项全集（通用底线 + 适用专属）
    const wanted = buildChecklist(lab.hazards);
    const wantedKeys = wanted.map((i) => i.key);

    // 先恢复被停用但仍然适用的项，再读清单，保证返回的就是真实状态。
    // 顺序很重要：先读后恢复会让恢复的项落在返回结果之外。
    const disabledButApplicable = await this.prisma.v2SafetyCheckItem.findMany({
      where: { labId, active: false, itemKey: { in: wantedKeys } },
    });
    if (disabledButApplicable.length) {
      await this.prisma.v2SafetyCheckItem.updateMany({
        where: { id: { in: disabledButApplicable.map((r) => r.id) } },
        data: { active: true },
      });
    }

    const rows = await this.prisma.v2SafetyCheckItem.findMany({
      where: { labId, active: true },
      orderBy: [{ sortNo: 'asc' }, { createdAt: 'asc' }],
    });
    const stored = rows.map((r) => ({
      key: r.itemKey,
      label: r.label,
      hint: r.hint ?? '',
      hazard: r.hazard,
      blocking: r.blocking,
    }));
    const storedKeys = new Set(stored.map((r) => r.key));

    // 1) 通用底线项：缺失就补齐，已存在则按维护结果走
    const missingBaseline = SAFETY_BASELINE_ITEMS.filter((item) => !storedKeys.has(item.key));
    // 2) 危险标签专属项：按当前标签补齐缺失的
    const missingByHazard = wanted.filter(
      (item) => !storedKeys.has(item.key) && !missingBaseline.some((b) => b.key === item.key),
    );
    const missing = [...missingBaseline, ...missingByHazard];

    if (missing.length) {
      const base = stored.length ? Math.max(...stored.map((_, i) => i)) + 1 : 0;
      await this.prisma.v2SafetyCheckItem.createMany({
        data: missing.map((item, index) => ({
          labId,
          itemKey: item.key,
          label: item.label,
          hint: item.hint,
          hazard: item.hazard,
          blocking: item.blocking,
          sortNo: base + index,
        })),
        skipDuplicates: true,
      });
      // 重新读一次，保证返回的是落库后的真实结果
      const fresh = await this.prisma.v2SafetyCheckItem.findMany({
        where: { labId, active: true },
        orderBy: [{ sortNo: 'asc' }, { createdAt: 'asc' }],
      });
      return fresh.map((r) => ({
        key: r.itemKey,
        label: r.label,
        hint: r.hint ?? '',
        hazard: r.hazard,
        blocking: r.blocking,
        // 仍在当前危险标签适用范围内的项不允许停用
        mandatory: wantedKeys.includes(r.itemKey),
      }));
    }

    return stored.map((item) => ({
      ...item,
      mandatory: wantedKeys.includes(item.key),
    }));
  }

  /** 管理员维护检查项：整体覆盖式保存，缺失的项按停用处理（历史记录保留）。 */
  async saveItems(
    actor: AuthUser,
    labId: string,
    items: Array<{ key: string; label?: string; hint?: string; blocking?: boolean; active?: boolean }>,
  ) {
    const lab = await this.prisma.lab.findFirst({ where: { id: labId, deletedAt: null } });
    if (!lab) throw Errors.notFound('实验室不存在');
    const known = new Set(ALL_SAFETY_CHECK_ITEMS.map((i) => i.key));
    // 通用底线项不允许停用：安全出口、灭火器、护目镜不是可选项。
    // 管理员可以改文案、可以调它是不是阻断项，但不能把它从清单里去掉。
    const baselineKeys = new Set(SAFETY_BASELINE_ITEMS.map((i) => i.key));
    // 同样适用于「当前危险标签下仍然适用」的专属项：
    // 这间实验室标了明火高温，「隔热垫与灭火毯到位」就必须留在清单里。
    // 危险标签是检查项的唯一真源——要少一项，正确做法是改标签，不是停用项。
    const applicableKeys = new Set(buildChecklist(lab.hazards).map((i) => i.key));
    const payload = items
      .filter((item) => known.has(item.key))
      .map((item, index) => {
        const preset = safetyItemByKey(item.key)!;
        const mustStay = baselineKeys.has(item.key) || applicableKeys.has(item.key);
        return {
          labId,
          itemKey: item.key,
          label: str(item.label, 160) || preset.label,
          hint: str(item.hint, 500) || preset.hint,
          hazard: preset.hazard,
          blocking: item.blocking === undefined ? preset.blocking : bool(item.blocking),
          sortNo: index,
          active: mustStay ? true : item.active === undefined ? true : bool(item.active),
        };
      });
    if (!payload.length) throw Errors.validation('检查项不能为空');

    const existing = await this.prisma.v2SafetyCheckItem.findMany({ where: { labId } });
    const existingMap = new Map(existing.map((r) => [r.itemKey, r]));
    const payloadKeys = new Set(payload.map((p) => p.itemKey));
    // 未出现在本次提交里的旧项 → 停用而不是删除，历史确认记录要留住
    const toDeactivate = existing.filter((r) => !payloadKeys.has(r.itemKey));
    await this.prisma.$transaction(async (tx) => {
      for (const p of payload) {
        const row = existingMap.get(p.itemKey);
        if (row) {
          await tx.v2SafetyCheckItem.update({ where: { id: row.id }, data: p });
        } else {
          await tx.v2SafetyCheckItem.create({ data: p });
        }
      }
      for (const row of toDeactivate) {
        await tx.v2SafetyCheckItem.update({ where: { id: row.id }, data: { active: false } });
      }
    });
    return this.checklistForLab(labId);
  }

  // ---------------- 会话确认 ----------------

  /** 会话清单：返回该会话的全部检查项及当前确认状态。 */
  async sessionChecklist(actor: AuthUser, sessionId: string) {
    const session = await this.prisma.v2Session.findFirst({
      where: { id: sessionId },
      select: { id: true, labId: true, studentId: true, status: true, sessionDate: true },
    });
    if (!session) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && session.studentId !== actor.id) {
      throw Errors.forbidden('只能查看自己会话的安全检查');
    }

    const labId = session.labId;
    const items = labId ? await this.checklistForLab(labId) : [];
    const records = await this.prisma.v2SafetyCheck.findMany({ where: { sessionId } });
    const byKey = new Map(records.map((r) => [r.itemKey, r]));

    const list = items.map((item) => {
      const rec = byKey.get(item.key);
      return {
        key: item.key,
        label: rec?.labelSnapshot ?? item.label,
        hint: item.hint,
        blocking: item.blocking,
        checked: rec?.checked ?? false,
        note: rec?.note ?? null,
        checked_at: rec?.checkedAt ?? null,
      };
    });
    const blocking = list.filter((x) => x.blocking);
    return {
      session_id: session.id,
      lab_id: labId,
      status: session.status,
      items: list,
      total: list.length,
      checked_count: list.filter((x) => x.checked).length,
      blocking_pending: blocking.filter((x) => !x.checked).length,
      all_blocking_done: blocking.every((x) => x.checked),
    };
  }

  /**
   * 逐项确认（或取消确认）。
   * 允许一次提交多项，便于弱网现场或教师代签时批量补录。
   */
  async confirm(
    actor: AuthUser,
    sessionId: string,
    body: { items?: Array<{ key: string; checked?: boolean; note?: string }> },
  ) {
    const session = await this.prisma.v2Session.findFirst({
      where: { id: sessionId },
      select: { id: true, labId: true, studentId: true, status: true },
    });
    if (!session) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && session.studentId !== actor.id) {
      throw Errors.forbidden('只能确认自己会话的安全检查');
    }
    if (session.status === 'cancelled') throw Errors.conflict('该会话已取消');

    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) throw Errors.validation('请至少提交一项检查结果');
    if (items.length > 100) throw Errors.validation('一次最多提交 100 项');

    const allowed = session.labId ? await this.checklistForLab(session.labId) : [];
    const allowedMap = new Map(allowed.map((i) => [i.key, i]));
    const now = new Date();

    for (const item of items) {
      const key = str(item.key, 64);
      const preset = allowedMap.get(key);
      if (!preset) {
        // 清单外的 key 一律忽略而不是报错：现场清单可能已经改过，
        // 旧客户端多传一项不该让整次提交失败。
        continue;
      }
      const checked = bool(item.checked);
      const note = str(item.note, 500) || null;
      await this.prisma.v2SafetyCheck.upsert({
        where: { sessionId_itemKey: { sessionId, itemKey: key } },
        create: {
          sessionId,
          itemKey: key,
          labelSnapshot: preset.label,
          blocking: preset.blocking,
          checked,
          note,
          checkedBy: checked ? actor.id : null,
          checkedAt: checked ? now : null,
        },
        update: {
          checked,
          note,
          checkedBy: checked ? actor.id : null,
          checkedAt: checked ? now : null,
        },
      });
    }

    return this.sessionChecklist(actor, sessionId);
  }

  /**
   * 阻断判定：阻断项是否全部确认。
   * 归档流程在推进到「已归档」前会调用这个方法。
   */
  async blockingPending(sessionId: string): Promise<number> {
    const session = await this.prisma.v2Session.findFirst({
      where: { id: sessionId },
      select: { labId: true },
    });
    if (!session?.labId) return 0;
    const items = await this.checklistForLab(session.labId);
    const blocking = items.filter((i) => i.blocking);
    if (!blocking.length) return 0;
    const done = await this.prisma.v2SafetyCheck.findMany({
      where: { sessionId, checked: true },
      select: { itemKey: true },
    });
    const doneKeys = new Set(done.map((r) => r.itemKey));
    return blocking.filter((i) => !doneKeys.has(i.key)).length;
  }

  /**
   * 漏斗用：进行中但安全检查未完成的会话。
   * 这类会话是「现场没做完安全确认」的卡点，需要管理员去催。
   */
  async pendingSessions(limit = 50): Promise<Row[]> {
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT s.id::text AS session_id,
             s.student_id::text AS student_id,
             u.name AS student_name,
             u.class_name,
             s.lab_id::text AS lab_id,
             l.name AS lab_name,
             s.session_date::text AS session_date,
             s.status
        FROM v2_sessions s
        JOIN users u ON u.id = s.student_id
        LEFT JOIN labs l ON l.id = s.lab_id
       WHERE s.status IN ('in_progress','completed')
         AND s.lab_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM v2_safety_check_items i
            WHERE i.lab_id = s.lab_id AND i.active AND i.blocking
              AND NOT EXISTS (
                SELECT 1 FROM v2_safety_checks c
                 WHERE c.session_id = s.id AND c.item_key = i.item_key AND c.checked
              )
         )
       ORDER BY s.session_date DESC
       LIMIT ${limit}
    `);
    return rows;
  }
}
