import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";

/**
 * V2.2 · 统一回收站（C 组）
 *
 * 口径：
 *  - 只补 V1 遗留模块（C1），V2 新增记录沿用各自既有删除逻辑；
 *  - 统一软删 + 写 v2_deletion_audit 审计（C2）；
 *  - 批量不限制条数（C3），但仍设 500 的硬上限防止一次请求把连接打满；
 *  - 删除前整行快照写 v2_recycle_bin，支持一键恢复（C4）；
 *  - 学生仅可删草稿/未提交（C5）；已审核通过禁删，须先撤销审核（C6）；
 *  - V2.6.8：教师有独立回收站，只看 / 只恢复自己删除的记录；管理员仍看全量。
 *
 * 表白名单是硬约束：所有表名从常量映射取，绝不拼接前端传来的字符串，
 * 避免 SQL 注入与误删审计表。
 */

const TABLES: Record<string, { table: string; title: string; guard?: string }> = {
  reservations: { table: "reservations", title: "预约" },
  experiment_requests: { table: "experiment_requests", title: "自主实验申请" },
  showcases: { table: "showcases", title: "成果" },
  courses: { table: "courses", title: "开放课" },
  enrollments: { table: "enrollments", title: "报名" },
  labs: { table: "labs", title: "实验室" },
  periods: { table: "periods", title: "节次" },
  users: { table: "users", title: "账号" },
  holidays: { table: "school_holidays", title: "假期" },
  feedback: { table: "feedbacks", title: "意见反馈" },
  notifications: { table: "notifications", title: "通知" },
};

/**
 * 学生只能删「未提交 / 草稿」状态的记录；教师与管理员不受此限。
 *
 * V2.4.30：原来这里只存了一段 SQL 条件字符串，batchDelete 里却只拿它判断
 * 「这个模块是否允许学生删」，从没真正比较过 status —— 学生因此可以删掉
 * 自己已通过的申请、已发布的成果，和注释口径不符。改成结构化白名单并真正校验。
 */
const DRAFT_STATUSES: Record<string, string[]> = {
  reservations: ["pending", "cancelled"],
  experiment_requests: ["pending", "withdrawn"],
  showcases: ["draft", "pending_review"],
};

/**
 * 已审核通过的记录禁删（C6）。
 *
 * V2.4.30：自主实验申请从这里移除。管理员清理历史申请时，
 * 「已通过」也要能删——申请单本身只是审核流水，删掉不影响已经生成的
 * 预约与成长会话（外键方向是申请 → 预约，不是反过来），且全程软删 +
 * 整行快照，随时可从回收站恢复。预约仍保留禁删，避免抹掉排课依据。
 */
const APPROVED_BLOCK: Record<string, string> = {
  reservations: "status = 'approved'",
};

/**
 * 意见反馈：仅管理员可删。
 *
 * V2.4.30：取消「已回复 / 已关闭禁删」的限制。原先的顾虑是沟通记录要留痕，
 * 但软删 + 快照已经完整留痕了，反而让后台里那些已回复的测试反馈永远删不掉。
 * 现在任意状态都可删，删完照样进回收站可恢复。
 */
const ADMIN_ONLY: string[] = ["users", "labs", "periods", "holidays", "feedback"];

/** 学生自助恢复的时限：删除后 7 天内可恢复。 */
const STUDENT_RESTORE_DAYS = 7;

/**
 * 回收站保留期（天）。
 *
 * 为什么要限：v2_recycle_bin 每条存的是被删记录的整行 JSONB 快照，
 * 只增不减的话表会一直涨，而且留着快照就等于留着"可以随时翻回去"的全部数据。
 *
 * 口径：
 *  - 180 天是「彻底放弃」的期限——超期后快照被清理，原记录保持软删状态不可恢复；
 *  - 已恢复的记录快照没有价值，保留 30 天后清理（给审计留个尾巴）；
 *  - 清理只动 v2_recycle_bin，v2_deletion_audit 是操作留痕，永久保留不删。
 */
const RECYCLE_RETENTION_DAYS = 180;
const RECYCLE_RESTORED_KEEP_DAYS = 30;

export const RECYCLE_MODULES = Object.keys(TABLES);

type Row = Record<string, unknown>;

@Injectable()
export class RecycleBinService {
  private readonly logger = new Logger(RecycleBinService.name);

  constructor(private readonly prisma: PrismaService) {}

  private resolve(module: string) {
    const t = TABLES[module];
    if (!t) throw Errors.validation("不支持的记录类型");
    return t;
  }

  private assertPermission(actor: AuthUser, module: string) {
    // 账号与实验室属于主数据，只有管理员能删；其余教师可删。
    if (ADMIN_ONLY.includes(module) && actor.role !== "admin") {
      throw Errors.forbidden("仅管理员可删除该类记录");
    }
    if (actor.role === "student" && !Object.keys(DRAFT_STATUSES).includes(module)) {
      throw Errors.forbidden("学生只能删除自己未提交的记录");
    }
  }

  /** 批量软删：逐条取快照 → 写回收站 → 软删 → 写审计。 */
  async batchDelete(actor: AuthUser, module: string, ids: string[]) {
    const t = this.resolve(module);
    this.assertPermission(actor, module);
    const unique = [...new Set(ids.map((x) => String(x).trim()).filter(Boolean))].slice(0, 500);
    if (unique.length === 0) throw Errors.validation("请选择要删除的记录");

    let deleted = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of unique) {
      try {
        // 1. 取删除前整行快照。
        // 不能 SELECT * 直接取行：reservations 有 tstzrange 列 during，Prisma 的
        // $queryRaw 反序列化不了 range 类型，会抛 "Failed to deserialize column"，
        // 线上表现就是预约怎么都删不掉、只回一句数据库错误。改成在 PG 侧把整行
        // 转成 JSON 文本再取回：留痕字段一个不少，也绕开了驱动对特殊列类型的限制。
        const rows = await this.prisma.$queryRaw<Array<{ payload: string }>>(
          Prisma.sql`
            SELECT row_to_json(t)::text AS payload
              FROM (
                SELECT * FROM ${Prisma.raw(t.table)}
                 WHERE id = ${id}::uuid AND deleted_at IS NULL LIMIT 1
              ) t
          `,
        );
        const rawPayload: unknown = rows[0]?.payload;
        const row: Row | undefined = rawPayload
          ? (JSON.parse(String(rawPayload)) as Row)
          : undefined;
        if (!row) {
          skipped.push({ id, reason: "不存在或已删除" });
          continue;
        }
        // 2. 学生只能删自己的草稿 / 未提交记录
        if (actor.role === "student") {
          const draftStatuses = DRAFT_STATUSES[module];
          if (!draftStatuses) {
            skipped.push({ id, reason: "无权删除" });
            continue;
          }
          if (String(row.user_id ?? "") !== actor.id) {
            skipped.push({ id, reason: "只能删除自己的记录" });
            continue;
          }
          if (!draftStatuses.includes(String(row.status))) {
            skipped.push({ id, reason: "只能删除自己未提交的记录" });
            continue;
          }
        }
        const approvedCond = APPROVED_BLOCK[module];
        if (approvedCond && (row.status === "approved" || row.status === "completed")) {
          skipped.push({ id, reason: "已审核通过，请先撤销审核再删除" });
          continue;
        }
        // 3. 快照 + 审计 + 软删，同一事务保证一致
        const title = String(row.title ?? row.name ?? row.principal ?? id).slice(0, 200);
        const payload = JSON.stringify(row, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO v2_recycle_bin (module, resource_id, title, payload, actor_id, actor_name, deleted_at)
            VALUES (${module}, ${id}::uuid, ${title}, ${payload}::jsonb, ${actor.id}::uuid, ${actor.name}, now())
          `);
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO v2_deletion_audit (actor_id, actor_name, module, resource_id, title, mode)
            VALUES (${actor.id}::uuid, ${actor.name}, ${module}, ${id}::uuid, ${title}, 'soft')
          `);
          await tx.$executeRaw(Prisma.sql`
            UPDATE ${Prisma.raw(t.table)} SET deleted_at = now() WHERE id = ${id}::uuid
          `);
        });
        deleted += 1;
      } catch (err) {
        const mapped = mapPgError(err);
        skipped.push({ id, reason: (mapped?.message ?? (err as Error).message).slice(0, 120) });
      }
    }
    return { total: unique.length, deleted, skipped };
  }

  /**
   * 回收站列表（默认只列未恢复项）。
   * 学生只看自己删的且只在 7 天内；教师看自己删的（完整保留期内）；管理员看全量。
   */
  async list(actor: AuthUser, q: Record<string, string | undefined>) {
    const module = String(q.module ?? "").trim();
    const isStudent = actor.role === "student";
    const isTeacher = actor.role === "teacher";
    const scopedActor = isStudent || isTeacher;
    const items = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT id::text, module, resource_id::text, title, actor_name, actor_id::text, deleted_at, restored_at,
             (deleted_at + make_interval(days => ${RECYCLE_RETENTION_DAYS})) AS expires_at
        FROM v2_recycle_bin
       WHERE restored_at IS NULL
         ${module ? Prisma.sql`AND module = ${module}` : Prisma.empty}
         ${scopedActor
           ? Prisma.sql`AND actor_id = ${actor.id}::uuid
                       ${isStudent
                         ? Prisma.sql`AND deleted_at > now() - make_interval(days => ${STUDENT_RESTORE_DAYS})`
                         : Prisma.empty}`
           : Prisma.empty}
       ORDER BY deleted_at DESC
       LIMIT 300
    `).catch((err) => {
      throw mapPgError(err) ?? err;
    });
    return {
      items,
      modules: RECYCLE_MODULES.map((k) => ({ key: k, label: TABLES[k].title })),
      student_scope: isStudent,
      teacher_scope: isTeacher,
      actor_scope: scopedActor ? "self" : "all",
      student_restore_days: STUDENT_RESTORE_DAYS,
      retention_days: RECYCLE_RETENTION_DAYS,
    };
  }

  /**
   * 一键恢复：按模块白名单把 deleted_at 置回 NULL。
   * 学生可恢复自己删的、且删除未超过 7 天的记录；
   * 教师可恢复自己删的（完整保留期内）；管理员可恢复任意。
   */
  async restore(actor: AuthUser, id: string) {
    const isStudent = actor.role === "student";
    const isTeacher = actor.role === "teacher";
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT id::text, module, resource_id::text, actor_id::text, deleted_at
        FROM v2_recycle_bin
       WHERE id = ${id}::uuid AND restored_at IS NULL LIMIT 1
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("回收站记录不存在或已恢复");
    if (isStudent || isTeacher) {
      if (String(row.actor_id ?? "") !== actor.id) {
        throw Errors.forbidden("只能恢复自己删除的记录");
      }
    }
    if (isStudent) {
      const days = Number((row.deleted_at as Date | null)?.getTime?.() ?? 0);
      const ageDays = days > 0 ? (Date.now() - days) / 86400000 : 0;
      if (ageDays > STUDENT_RESTORE_DAYS) {
        throw Errors.conflict(`删除已超过 ${STUDENT_RESTORE_DAYS} 天，请联系老师或管理员恢复`);
      }
    }
    const t = this.resolve(String(row.module));
    const resourceId = String(row.resource_id);

    // V2.4.35 / 迁移 0042：users.principal 的唯一性改成了「仅存活账号唯一」的
    // 部分唯一索引，软删账号让出登录名，同名不同人重新注册会拿到全新 id，
    // 从而不继承前一个人的成长档案。反过来看，一旦登录名已被新账号使用，
    // 再把旧墓碑恢复成存活就会撞唯一索引；即便强行改登录名恢复成功，
    // 出现的也是「两个真人共用一个身份 + 旧档案被翻出来」的混淆。
    // 所以这里显式预检并给出可读的拒绝原因，不让 PG 的裸 23505 变成 500。
    if (t.table === "users") {
      const clash = await this.prisma.$queryRaw<Array<{ n: number }>>(Prisma.sql`
        SELECT count(*)::int AS n
          FROM users u_old
          JOIN users u_live
            ON u_live.principal = u_old.principal
           AND u_live.deleted_at IS NULL
           AND u_live.id <> u_old.id
         WHERE u_old.id = ${resourceId}::uuid
      `);
      if (Number(clash[0]?.n ?? 0) > 0) {
        throw Errors.conflict(
          "该登录名已由新账号使用，为避免身份混淆，不能恢复这个旧账号",
          "PRINCIPAL_REUSED",
        );
      }
    }

    await this.prisma.$transaction([
      this.prisma.$executeRaw(Prisma.sql`
        UPDATE ${Prisma.raw(t.table)} SET deleted_at = NULL WHERE id = ${resourceId}::uuid
      `),
      this.prisma.$executeRaw(Prisma.sql`
        UPDATE v2_recycle_bin SET restored_at = now(), restored_by = ${actor.id}::uuid
         WHERE id = ${id}::uuid
      `),
    ]);
    return { ok: true };
  }

  /**
   * 清理超期的回收站快照。
   *
   * 分两种：
   *  - 已恢复的：快照已无价值（恢复动作本身记在审计表里），留 30 天后清；
   *  - 未恢复且超过保留期：视为「彻底放弃」，清掉快照，原记录保持软删不可恢复。
   *
   * 只删 v2_recycle_bin。v2_deletion_audit 是操作留痕，永久保留不删。
   */
  async pruneExpired(): Promise<{ removed: number }> {
    try {
      const removed = await this.prisma.$executeRaw(Prisma.sql`
        DELETE FROM v2_recycle_bin
         WHERE (restored_at IS NOT NULL
                AND restored_at < now() - make_interval(days => ${RECYCLE_RESTORED_KEEP_DAYS}))
            OR (restored_at IS NULL
                AND deleted_at < now() - make_interval(days => ${RECYCLE_RETENTION_DAYS}))
      `);
      if (removed > 0) {
        this.logger.log(`回收站清理：移除 ${removed} 条超期快照`);
      }
      return { removed };
    } catch (err) {
      // 清理失败不该让定时任务崩掉，明天还会再试
      this.logger.warn(`回收站清理失败：${(err as Error).message.slice(0, 160)}`);
      return { removed: 0 };
    }
  }

  /** 每天 03:10（北京时间）清理一次超期快照。 */
  @Cron("10 3 * * *", { name: "recycle_bin_prune", timeZone: "Asia/Shanghai" })
  async runPrune(): Promise<void> {
    await this.pruneExpired();
  }
}
