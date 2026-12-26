import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { currentSchoolYear } from "./v2-rubric-presets";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

function str(v: unknown, max = 200): string {
  return String(v ?? "").slice(0, max).trim();
}
function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function bool(v: unknown): boolean {
  return v === true || v === "true" || v === 1 || v === "1";
}

/**
 * 家长可见的内容维度。
 *
 * 默认**全部可见** —— 家长是孩子的支持者，不是审计员。
 * 「不给家长看」必须由学生或教师明确设置，且要能随时改回来。
 */
export const DIGEST_SCOPES = [
  { key: "projects", label: "课题档案", note: "孩子正在做哪些课题" },
  { key: "records", label: "实验记录", note: "每一次实验的问题、方案与反思" },
  { key: "contributions", label: "共建贡献", note: "孩子在班级共建里的发言与分享" },
  { key: "failures", label: "失败档案", note: "孩子试了几次才成功（一般建议保留）" },
  { key: "scales", label: "量表结果", note: "能力量表的原始分与维度分" },
  { key: "assessments", label: "教师评语", note: "老师写给孩子的评语" },
  { key: "report", label: "成长报告", note: "学期成长报告全文" },
] as const;

export const FEEDBACK_KINDS = [
  { key: "ack", label: "看过了", note: "让老师知道家长已看到" },
  { key: "praise", label: "想说两句", note: "一句鼓励或感谢" },
  { key: "concern", label: "有点疑问", note: "希望老师关注或回复" },
  { key: "suggest", label: "提个建议", note: "对课程或活动的建议" },
] as const;

/**
 * V2.4 · 家长端反馈回传（灵感 7）
 *
 * 三件事：
 *  1. 家长链接有效期与停用开关 —— 学期结束就停用，不必删链接；
 *  2. 一句话回执 —— 家长在简报页写一句话，直接回到学生端；
 *  3. 「哪些内容不给家长看」—— 按维度逐项开关，由学生或教师设置。
 *
 * 刻意不做的事：不把家长的回执汇总成任何量化结论；
 * 不让家长的回执变成对孩子的评价记录（回执只有家长自己看得到，
 * 老师看到的是「家长说了什么」，不是「家长打了多少分」）。
 */
@Injectable()
export class ParentFeedbackService {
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

  private resolveStudent(actor: AuthUser, raw: unknown): string {
    if (actor.role === "student") return actor.id;
    const v = str(raw, 64);
    if (!v) throw Errors.validation("请先选择学生");
    return v;
  }

  // ==========================================================
  // 1. 家长链接：有效期与停用开关
  // ==========================================================

  /** 订阅列表（含有效期与停用状态）。 */
  async listSubscriptions(actor: AuthUser, q: Q) {
    const studentId = actor.role === "student" ? actor.id : str(q.student_id, 64) || null;
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT d.id::text, d.student_id::text, d.school_year, d.term, d.channel, d.enabled,
             d.expires_at, d.disabled_reason, d.last_viewed_at, d.created_at,
             u.name AS student_name
        FROM v2_digest_subscriptions d JOIN users u ON u.id = d.student_id
       ${studentId ? Prisma.sql`WHERE d.student_id = ${studentId}::uuid` : Prisma.empty}
       ORDER BY d.created_at DESC LIMIT 100
    `);
    const now = Date.now();
    return {
      items: rows.map((r) => {
        const expires = r.expires_at ? new Date(String(r.expires_at)).getTime() : null;
        return {
          id: str(r.id, 64),
          student_id: str(r.student_id, 64),
          student_name: str(r.student_name, 80),
          school_year: str(r.school_year, 16),
          term: str(r.term, 8),
          channel: str(r.channel, 16),
          enabled: bool(r.enabled),
          expires_at: r.expires_at ?? null,
          expired: expires !== null && expires < now,
          disabled_reason: str(r.disabled_reason, 200) || null,
          last_viewed_at: r.last_viewed_at ?? null,
          created_at: r.created_at,
        };
      }),
    };
  }

  /**
   * 设置有效期与启停。
   * 停用不删链接 —— 万一家长只是这学期不看，下学期还能开回来。
   */
  async updateSubscription(actor: AuthUser, id: string, body: Row) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, student_id::text FROM v2_digest_subscriptions
       WHERE id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("订阅不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能管理自己的家长链接");
    }
    const enabled = body.enabled === undefined ? undefined : bool(body.enabled);
    const expiresAt = body.expires_at === undefined
      ? undefined
      : (body.expires_at ? new Date(str(body.expires_at, 40)) : null);
    const reason = body.disabled_reason === undefined
      ? undefined
      : str(body.disabled_reason, 200) || null;

    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw Errors.validation("有效期格式不正确");
    }
    await this.exec(Prisma.sql`
      UPDATE v2_digest_subscriptions
         SET enabled = COALESCE(${enabled ?? null}, enabled),
             expires_at = CASE WHEN ${expiresAt === undefined} THEN expires_at
                               ELSE ${expiresAt ? expiresAt.toISOString() : null}::timestamptz END,
             disabled_reason = CASE WHEN ${reason === undefined} THEN disabled_reason
                                   ELSE ${reason} END,
             updated_at = now()
       WHERE id = ${id}::uuid
    `);
    return { ok: true };
  }

  // ==========================================================
  // 2. 可见性配置
  // ==========================================================

  /** 读取可见性配置（缺省项补成「可见」）。 */
  async getVisibility(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT scope, visible, note, updated_at FROM v2_digest_visibility
       WHERE student_id = ${studentId}::uuid
    `);
    const map = new Map(rows.map((r) => [str(r.scope, 24), r]));
    return {
      student_id: studentId,
      items: DIGEST_SCOPES.map((s) => {
        const row = map.get(s.key);
        return {
          scope: s.key,
          label: s.label,
          note: s.note,
          visible: row ? bool(row.visible) : true,
          remark: row ? str(row.note, 300) || null : null,
          updated_at: row?.updated_at ?? null,
        };
      }),
    };
  }

  /** 设置某一维度的可见性。 */
  async setVisibility(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const scope = str(body.scope, 24);
    if (!DIGEST_SCOPES.some((s) => s.key === scope)) {
      throw Errors.validation("内容维度不正确");
    }
    const visible = body.visible === undefined ? true : bool(body.visible);
    const note = str(body.note, 300) || null;
    await this.exec(Prisma.sql`
      INSERT INTO v2_digest_visibility (student_id, scope, visible, note, created_at, updated_at)
      VALUES (${studentId}::uuid, ${scope}, ${visible}, ${note}, now(), now())
      ON CONFLICT (student_id, scope) DO UPDATE
        SET visible = EXCLUDED.visible, note = EXCLUDED.note, updated_at = now()
    `);
    return { ok: true, scope, visible };
  }

  /** 批量设置。 */
  async setVisibilityBatch(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) throw Errors.validation("请至少选择一项");
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const scope = str((item as Row).scope, 24);
      if (!DIGEST_SCOPES.some((s) => s.key === scope)) {
        throw Errors.validation("内容维度不正确");
      }
      const visible = bool((item as Row).visible);
      const note = str((item as Row).note, 300) || null;
      await this.exec(Prisma.sql`
        INSERT INTO v2_digest_visibility (student_id, scope, visible, note, created_at, updated_at)
        VALUES (${studentId}::uuid, ${scope}, ${visible}, ${note}, now(), now())
        ON CONFLICT (student_id, scope) DO UPDATE
          SET visible = EXCLUDED.visible, note = EXCLUDED.note, updated_at = now()
      `);
    }
    return { ok: true, count: items.length };
  }

  // ==========================================================
  // 3. 家长回执
  // ==========================================================

  /** 家长写回执（凭 token，无需账号）。 */
  async submitFeedback(token: string, body: Row) {
    const subs = await this.rows<Row>(Prisma.sql`
      SELECT id::text, student_id::text, enabled, expires_at FROM v2_digest_subscriptions
       WHERE token = ${token}
    `);
    const sub = subs[0];
    if (!sub) throw Errors.notFound("链接无效");
    if (!bool(sub.enabled)) throw Errors.forbidden("该链接已停用，无法提交回执");
    if (sub.expires_at && new Date(String(sub.expires_at)).getTime() < Date.now()) {
      throw Errors.forbidden("该链接已过期");
    }
    const kind = str(body.kind, 16) || "ack";
    if (!FEEDBACK_KINDS.some((k) => k.key === kind)) {
      throw Errors.validation("回执类型不正确");
    }
    const content = str(body.content, 1000);
    if (!content) throw Errors.validation("请写点什么，哪怕只是一句「看过了」");
    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_parent_feedback
        (student_id, subscription_id, kind, content, created_at)
      VALUES (${str(sub.student_id, 64)}::uuid, ${str(sub.id, 64)}::uuid,
              ${kind}, ${content}, now())
      RETURNING id::text AS id
    `);
    // 记录家长最近一次查看
    await this.exec(Prisma.sql`
      UPDATE v2_digest_subscriptions SET last_viewed_at = now() WHERE id = ${str(sub.id, 64)}::uuid
    `);
    return { ok: true, id: inserted[0]?.id };
  }

  /** 回执列表（学生看自己的；教师可看指定学生）。 */
  async listFeedback(actor: AuthUser, q: Q) {
    const studentId = actor.role === "student" ? actor.id : str(q.student_id, 64) || null;
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT f.id::text, f.student_id::text, f.kind, f.content, f.read_at, f.created_at,
             u.name AS student_name
        FROM v2_parent_feedback f JOIN users u ON u.id = f.student_id
       WHERE f.deleted_at IS NULL
         ${studentId ? Prisma.sql`AND f.student_id = ${studentId}::uuid` : Prisma.empty}
       ORDER BY f.created_at DESC LIMIT 100
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id, 64),
        student_id: str(r.student_id, 64),
        student_name: str(r.student_name, 80),
        kind: str(r.kind, 16),
        kind_label: FEEDBACK_KINDS.find((k) => k.key === str(r.kind, 16))?.label ?? "回执",
        content: str(r.content, 1000),
        read_at: r.read_at ?? null,
        created_at: r.created_at,
      })),
    };
  }

  /** 标记已读（学生端点开即已读）。 */
  async markRead(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text FROM v2_parent_feedback
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("回执不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能标记自己的回执");
    }
    await this.exec(Prisma.sql`
      UPDATE v2_parent_feedback SET read_at = COALESCE(read_at, now())
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  async removeFeedback(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text FROM v2_parent_feedback
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("回执不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能删除自己的回执");
    }
    await this.exec(Prisma.sql`
      UPDATE v2_parent_feedback SET deleted_at = now() WHERE id = ${id}::uuid
    `);
    return { ok: true };
  }

  // ==========================================================
  // 4. 家长视角的简报内容（按可见性裁剪）
  // ==========================================================

  /**
   * 家长看到的简报内容。
   *
   * 与 `growth-suite.service.ts` 的 `digestContent` 相比：
   *  - 按 `v2_digest_visibility` 裁剪；
   *  - 检查有效期；
   *  - 记录最近查看时间；
   *  - 带上已收到的回执（家长自己写的）。
   */
  async digestContent(token: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT d.id::text, d.student_id::text, d.school_year, d.term, d.enabled, d.expires_at,
             u.name AS student_name, u.class_name
        FROM v2_digest_subscriptions d JOIN users u ON u.id = d.student_id
       WHERE d.token = ${token}
    `);
    const sub = rows[0];
    if (!sub) throw Errors.notFound("订阅链接无效");
    if (!bool(sub.enabled)) {
      throw Errors.forbidden("该订阅已关闭，如需恢复请联系班主任");
    }
    const expiresAt = sub.expires_at ? new Date(String(sub.expires_at)) : null;
    if (expiresAt && expiresAt.getTime() < Date.now()) {
      throw Errors.forbidden("该链接已过期，如需继续查看请联系班主任");
    }
    const studentId = str(sub.student_id, 64);
    const year = str(sub.school_year, 16);
    const term = str(sub.term, 8);

    // 可见性
    const visRows = await this.rows<Row>(Prisma.sql`
      SELECT scope, visible FROM v2_digest_visibility WHERE student_id = ${studentId}::uuid
    `);
    const hidden = new Set(
      visRows.filter((r) => !bool(r.visible)).map((r) => str(r.scope, 24)),
    );
    const can = (scope: string) => !hidden.has(scope);

    const projects = can("projects")
      ? await this.rows<Row>(Prisma.sql`
          SELECT p.id::text, p.title, p.summary, p.status, p.progress
            FROM v2_projects p
           WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND p.deleted_at IS NULL
           ORDER BY p.created_at DESC LIMIT 50
        `)
      : [];
    const records = can("records")
      ? await this.rows<Row>(Prisma.sql`
          SELECT r.id::text, r.question, r.reflection, r.happened_at, p.title AS project_title
            FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
           WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND r.deleted_at IS NULL
           ORDER BY r.happened_at DESC NULLS LAST LIMIT 50
        `)
      : [];
    const contributions = can("contributions")
      ? await this.rows<Row>(Prisma.sql`
          SELECT id::text, post_type, title, body, created_at FROM v2_cobuild_posts
           WHERE author_id = ${studentId}::uuid AND deleted_at IS NULL
           ORDER BY created_at DESC LIMIT 30
        `)
      : [];
    const failures = can("failures")
      ? await this.rows<Row>(Prisma.sql`
          SELECT id::text, category, symptom, status, occurred_on FROM v2_failure_cases
           WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL
           ORDER BY occurred_on DESC NULLS LAST LIMIT 30
        `)
      : [];
    const scales = can("scales")
      ? await this.rows<Row>(Prisma.sql`
          SELECT id::text, instrument, round, raw_total, administered_at FROM v2_scale_results
           WHERE student_id = ${studentId}::uuid AND school_year = ${year}
           ORDER BY administered_at DESC LIMIT 20
        `)
      : [];
    const assessments = can("assessments")
      ? await this.rows<Row>(Prisma.sql`
          SELECT a.id::text, a.assessor_role, a.round, a.comment, a.created_at,
                 u.name AS assessor_name
            FROM v2_assessments a LEFT JOIN users u ON u.id = a.assessor_id
           WHERE a.assessor_id = ${studentId}::uuid AND a.school_year = ${year}
           ORDER BY a.created_at DESC LIMIT 30
        `)
      : [];

    const myFeedback = await this.rows<Row>(Prisma.sql`
      SELECT id::text, kind, content, created_at FROM v2_parent_feedback
       WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 20
    `);

    await this.exec(Prisma.sql`
      UPDATE v2_digest_subscriptions SET last_viewed_at = now() WHERE id = ${str(sub.id, 64)}::uuid
    `);

    return {
      student_name: str(sub.student_name, 80),
      class_name: str(sub.class_name, 64) || null,
      school_year: year,
      term,
      expires_at: expiresAt ? expiresAt.toISOString() : null,
      hidden_scopes: [...hidden],
      projects,
      records,
      contributions,
      failures,
      scales,
      assessments,
      my_feedback: myFeedback.map((f) => ({
        id: str(f.id, 64),
        kind: str(f.kind, 16),
        content: str(f.content, 1000),
        created_at: f.created_at,
      })),
    };
  }

  /** 学生端概览：家长链接状态 + 未读回执数。 */
  async overview(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const year = str(body.school_year, 16) || currentSchoolYear();
    const subs = await this.rows<Row>(Prisma.sql`
      SELECT id::text, token, enabled, expires_at, last_viewed_at FROM v2_digest_subscriptions
       WHERE student_id = ${studentId}::uuid AND school_year = ${year}
    `);
    const unread = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cnt FROM v2_parent_feedback
       WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL AND read_at IS NULL
    `);
    const total = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cnt FROM v2_parent_feedback
       WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL
    `);
    const visRows = await this.rows<Row>(Prisma.sql`
      SELECT scope, visible FROM v2_digest_visibility WHERE student_id = ${studentId}::uuid
    `);
    const hidden = visRows.filter((r) => !bool(r.visible)).map((r) => str(r.scope, 24));
    return {
      student_id: studentId,
      school_year: year,
      links: subs.map((s) => ({
        id: str(s.id, 64),
        token: str(s.token, 48),
        enabled: bool(s.enabled),
        expired: s.expires_at ? new Date(String(s.expires_at)).getTime() < Date.now() : false,
        expires_at: s.expires_at ?? null,
        last_viewed_at: s.last_viewed_at ?? null,
      })),
      unread_feedback: num(unread[0]?.cnt, 0),
      total_feedback: num(total[0]?.cnt, 0),
      hidden_scopes: hidden,
      scopes: DIGEST_SCOPES,
    };
  }
}
