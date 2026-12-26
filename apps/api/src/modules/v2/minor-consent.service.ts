import { Injectable, Logger, Optional } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { randomBytes } from "crypto";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { NotificationsRepository } from "../notifications/notifications.repository";
import { currentSchoolYear } from "./v2-rubric-presets";
import { YearArchiveGuard, assertYearWritable, assertEntityYearWritable } from "./year-archive.guard";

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
 * 授权范围枚举。
 * public 必须显式出现才能对外公开 —— school 是底线，photo 单独管影像。
 */
export const CONSENT_SCOPES = ["school", "public", "photo"] as const;
export type ConsentScope = (typeof CONSENT_SCOPES)[number];

export const CONSENT_SCOPE_LABELS: Record<ConsentScope, string> = {
  school: "校内展示",
  public: "可对外公开（含互联网）",
  photo: "含照片、影像等肖像内容",
};

export const CONSENT_STATUS_LABELS: Record<string, string> = {
  pending: "待家长签署",
  signed: "已签署待核验",
  verified: "已核验生效",
  rejected: "已驳回",
  expired: "已到期失效",
  revoked: "家长已撤回",
};

function parseScopes(raw: unknown): ConsentScope[] {
  const parts = String(raw ?? "")
    .split(/[,，\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const out = new Set<ConsentScope>();
  for (const p of parts) {
    if ((CONSENT_SCOPES as readonly string[]).includes(p)) out.add(p as ConsentScope);
  }
  // school 是底线：任何授权都默认含校内展示
  out.add("school");
  return [...out];
}

function scopesOf(raw: unknown): string {
  return parseScopes(raw).join(",");
}

/**
 * V2.4 · 未成年人授权完整闭环（灵感 5）
 *
 * 一句话：把「授权」从一个手填字段变成一份可签署、可核验、可到期、可撤回的记录，
 * 并且撤回时真的会把公开内容收回来。
 *
 * 四个能力：
 *  1. 电子签署 —— 家长凭一次性链接（免账号）签署授权书，留痕签名文本与时间；
 *  2. 批量核验 —— 教师/管理员看到「待核验队列」，一批一批地处理，而不是一条条去改；
 *  3. 到期提醒 —— 授权有有效期，到期前提醒家长续签，到期后自动失效并收回公开内容；
 *  4. 家长撤回 —— 家长凭链接自助撤回；撤回后系统自动把该学生名下已公开的
 *     成果下架（改回校内可见），并撤销其家长简报链接。
 *
 * 与成果侧的口径衔接：
 *  - `showcases.contains_minors = true` 的成果，是否能对外公开，取决于
 *    该学生是否存在一条 status='verified' 且 scope 含 'public' 且未过期的授权；
 *  - 授权不存在或已失效时，公开列表与详情页一律按「未核验」处理（fail closed）。
 *
 * 刻意不做的事：不存家长身份证号等敏感信息；不做电子签名的法律效力认定；
 * 不替家长判断「该不该授权」；不因为授权到期就删数据，只收回公开范围。
 */
@Injectable()
export class MinorConsentService {
  private readonly logger = new Logger(MinorConsentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notes: NotificationsRepository,
    @Optional() private readonly yearGuard?: YearArchiveGuard,
  ) {}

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

  /** 教师 / 管理员。 */
  private assertStaff(actor: AuthUser): void {
    if (actor.role === "student") {
      throw Errors.forbidden("授权核验仅对教师与管理员开放");
    }
  }

  private resolveStudent(actor: AuthUser, raw: unknown): string {
    if (actor.role === "student") return actor.id;
    const v = str(raw, 64);
    if (!v) throw Errors.validation("请先选择学生");
    return v;
  }

  // ==========================================================
  // 1 · 查询
  // ==========================================================

  /**
   * 授权列表。
   * 学生：只看自己的。学生端看到的是「我的授权状态」，不含管理员内部备注。
   */
  async list(actor: AuthUser, q: Q) {
    const studentId = actor.role === "student" ? actor.id : str(q.student_id, 64) || null;
    const className = actor.role === "student" ? null : str(q.class_name, 64) || null;
    const status = str(q.status, 16);
    const limit = Math.min(300, Math.max(1, num(q.limit, 100)));

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text, c.school_year,
             c.guardian_name, c.guardian_relation, c.guardian_contact,
             c.scope, c.status, c.signature_text, c.signed_at, c.signed_by,
             c.verified_at, c.verify_note, c.valid_from, c.expires_at,
             c.revoked_at, c.revoke_reason, c.note, c.created_at,
             u.name AS student_name, u.class_name,
             (SELECT count(*) FROM v2_consent_events e
               WHERE e.consent_id = c.id)::int AS event_count,
             CASE
               WHEN c.status = 'verified' AND c.expires_at IS NOT NULL AND c.expires_at < now()
                 THEN true ELSE false
             END AS overdue
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id AND u.deleted_at IS NULL
       WHERE c.deleted_at IS NULL
         ${studentId ? Prisma.sql`AND c.student_id = ${studentId}::uuid` : Prisma.empty}
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
         ${status ? Prisma.sql`AND c.status = ${status}` : Prisma.empty}
       ORDER BY c.created_at DESC
       LIMIT ${limit}
    `);

    return {
      items: rows.map((r) => this.dto(r, actor.role === "student")),
      scope_labels: CONSENT_SCOPE_LABELS,
      status_labels: CONSENT_STATUS_LABELS,
    };
  }

  /** 单条授权详情，含事件流水。 */
  async detail(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text, c.school_year,
             c.guardian_name, c.guardian_relation, c.guardian_contact,
             c.scope, c.status, c.signature_text, c.signed_at, c.signed_by,
             c.verified_at, c.verify_note, c.valid_from, c.expires_at,
             c.revoked_at, c.revoke_reason, c.note, c.created_at,
             u.name AS student_name, u.class_name,
             (SELECT count(*) FROM v2_consent_events e WHERE e.consent_id = c.id)::int AS event_count,
             false AS overdue
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id AND u.deleted_at IS NULL
       WHERE c.id = ${id}::uuid AND c.deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("授权记录不存在");
    const studentId = str(row.student_id);
    if (actor.role === "student" && actor.id !== studentId) {
      throw Errors.forbidden("只能查看自己的授权记录");
    }
    const events = await this.rows<Row>(Prisma.sql`
      SELECT e.id::text, e.event, e.detail, e.actor_name, e.created_at, e.payload
        FROM v2_consent_events e
       WHERE e.consent_id = ${id}::uuid
       ORDER BY e.created_at DESC
       LIMIT 200
    `);
    return {
      ...this.dto(row, actor.role === "student"),
      events: events.map((e) => ({
        id: str(e.id),
        event: str(e.event),
        detail: e.detail ? str(e.detail) : null,
        actor_name: e.actor_name ? str(e.actor_name) : null,
        created_at: new Date(e.created_at as never).toISOString(),
        payload: (e.payload ?? {}) as Record<string, unknown>,
      })),
    };
  }

  /**
   * 当前生效的授权（用于成果侧判定）。
   * 只认 verified + 未过期 + 含指定 scope 的记录。
   */
  async effective(studentId: string, scope: ConsentScope): Promise<boolean> {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cnt
        FROM v2_consent_records
       WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL
         AND status = 'verified'
         AND (expires_at IS NULL OR expires_at > now())
         AND ${scope} = ANY(string_to_array(scope, ','))
    `);
    return num(rows[0]?.cnt) > 0;
  }

  /**
   * 授权总览：给管理员一屏看清「多少人有授权、多少待核验、多少即将到期、多少已撤回」。
   */
  async overview(actor: AuthUser, q: Q) {
    this.assertStaff(actor);
    const className = str(q.class_name, 64);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.status, count(*)::int AS cnt
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id AND u.deleted_at IS NULL
       WHERE c.deleted_at IS NULL
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
       GROUP BY c.status
    `);
    const byStatus: Record<string, number> = {};
    for (const r of rows) byStatus[str(r.status)] = num(r.cnt);

    const soon = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.expires_at, c.guardian_name, u.name AS student_name, u.class_name
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id AND u.deleted_at IS NULL
       WHERE c.deleted_at IS NULL AND c.status = 'verified'
         AND c.expires_at IS NOT NULL AND c.expires_at > now()
         AND c.expires_at < now() + interval '30 days'
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
       ORDER BY c.expires_at ASC
       LIMIT 50
    `);

    // 无授权但已有对外公开成果的学生 —— 这是真正的风险清单
    const risky = await this.rows<Row>(Prisma.sql`
      SELECT u.id::text AS student_id, u.name AS student_name, u.class_name,
             count(s.id)::int AS public_count
        FROM users u
        JOIN showcases s ON s.author_id = u.id AND s.deleted_at IS NULL
       WHERE u.deleted_at IS NULL AND u.role = 'student'
         AND s.contains_minors = true AND s.visibility = 'internet_public'
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
         AND NOT EXISTS (
           SELECT 1 FROM v2_consent_records c
            WHERE c.student_id = u.id AND c.deleted_at IS NULL
              AND c.status = 'verified'
              AND (c.expires_at IS NULL OR c.expires_at > now())
              AND 'public' = ANY(string_to_array(c.scope, ','))
         )
       GROUP BY u.id, u.name, u.class_name
       ORDER BY public_count DESC
       LIMIT 50
    `);

    const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
    return {
      total,
      by_status: byStatus,
      verified: byStatus.verified ?? 0,
      pending_sign: (byStatus.pending ?? 0) + (byStatus.signed ?? 0),
      revoked: byStatus.revoked ?? 0,
      expiring_soon: soon.length,
      risky_students: risky.length,
      status_labels: CONSENT_STATUS_LABELS,
      scope_labels: CONSENT_SCOPE_LABELS,
      expiring_items: soon.map((r) => ({
        id: str(r.id),
        student_name: str(r.student_name),
        class_name: r.class_name ? str(r.class_name) : null,
        guardian_name: str(r.guardian_name),
        expires_at: new Date(r.expires_at as never).toISOString(),
      })),
      risky_items: risky.map((r) => ({
        student_id: str(r.student_id),
        student_name: str(r.student_name),
        class_name: r.class_name ? str(r.class_name) : null,
        public_count: num(r.public_count),
      })),
    };
  }

  // ==========================================================
  // 2 · 创建与签署
  // ==========================================================

  /**
   * 登记一条授权（教师/管理员代为发起）。
   * 发起后生成一次性家长链接，家长凭链接签署或撤回。
   */
  async create(actor: AuthUser, body: Row) {
    this.assertStaff(actor);
    const studentId = this.resolveStudent(actor, body.student_id);
    const guardianName = str(body.guardian_name, 80);
    if (!guardianName) throw Errors.validation("请填写监护人姓名");
    const scope = scopesOf(body.scope);
    const year = str(body.school_year, 16) || currentSchoolYear();
    await assertYearWritable(this.yearGuard, year);
    const token = randomBytes(16).toString("hex");

    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_consent_records
        (student_id, school_year, guardian_name, guardian_relation, guardian_contact,
         scope, status, access_token, valid_from, expires_at, note, created_by)
      VALUES (
        ${studentId}::uuid, ${year}, ${guardianName},
        ${str(body.guardian_relation, 24) || "parent"},
        ${str(body.guardian_contact, 120) || null},
        ${scope}, 'pending', ${token}, now(),
        ${body.expires_at ? str(body.expires_at, 30) : null}::timestamptz,
        ${str(body.note, 1000) || null}, ${actor.id}::uuid)
      RETURNING id::text
    `);
    const id = str(out[0]?.id);
    if (!id) throw Errors.internal("授权记录创建失败");

    await this.event(id, studentId, "created", `由 ${actor.name} 发起授权登记`, actor.id, actor.name);
    return {
      id,
      access_token: token,
      sign_url: `/v2/consent/${token}`,
      status: "pending",
      scope,
    };
  }

  /**
   * 家长电子签署（凭 token，免账号）。
   * 签署内容记签名文本与时间，作为留痕。
   */
  async sign(token: string, body: Row) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text, c.status, c.guardian_name, c.scope, c.expires_at,
             u.name AS student_name
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id
       WHERE c.access_token = ${token} AND c.deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("授权链接无效或已失效");
    await assertEntityYearWritable(this.yearGuard, 'consent', str(row.id));
    if (str(row.status) !== "pending") {
      throw Errors.conflict("该授权已签署或已失效，如需变更请联系学校重新发起");
    }
    const signer = str(body.signed_by, 80);
    if (!signer) throw Errors.validation("请填写签署人姓名");
    const agreed = Array.isArray(body.agreed_items) ? body.agreed_items.map((v) => str(v, 60)) : [];
    if (!agreed.length) throw Errors.validation("请勾选授权条款");

    const signatureText = [
      `签署人：${signer}`,
      `同意条款：${agreed.join("、")}`,
      str(body.note, 500) ? `备注：${str(body.note, 500)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    await this.exec(Prisma.sql`
      UPDATE v2_consent_records
         SET status = 'signed', signature_text = ${signatureText},
             signed_at = now(), signed_by = ${signer}, updated_at = now()
       WHERE id = ${str(row.id)}::uuid AND status = 'pending'
    `);
    await this.event(
      str(row.id),
      str(row.student_id),
      "signed",
      `${signer} 已签署授权，等待学校核验`,
      null,
      signer,
      { agreed_items: agreed },
    );
    // 通知管理员：有新的授权待核验。这条是「待办型」通知，核验后要闭环。
    await this.notifyAdminsPending(str(row.id), str(row.student_id));
    return { ok: true, status: "signed" };
  }

  // ==========================================================
  // 3 · 核验（单个 / 批量）
  // ==========================================================

  /** 核验通过。授权生效后，学生成果才能对外公开。 */
  async verify(actor: AuthUser, id: string, body: Row) {
    this.assertStaff(actor);
    await assertEntityYearWritable(this.yearGuard, 'consent', id);
    const row = await this.prisma.v2ConsentRecord.findUnique({
      where: { id },
      select: { id: true, studentId: true, status: true, deletedAt: true },
    });
    if (!row || row.deletedAt) throw Errors.notFound("授权记录不存在");
    if (row.status !== "signed" && row.status !== "pending") {
      throw Errors.conflict("只有已签署或待签署的授权可以核验");
    }
    const expiresAt = body.expires_at ? new Date(str(body.expires_at, 30)) : null;
    await this.exec(Prisma.sql`
      UPDATE v2_consent_records
         SET status = 'verified', verified_by = ${actor.id}::uuid, verified_at = now(),
             verify_note = ${str(body.note, 1000) || null},
             expires_at = COALESCE(${expiresAt ? expiresAt.toISOString() : null}::timestamptz, expires_at),
             updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    await this.event(
      id,
      row.studentId,
      "verified",
      `${actor.name} 核验通过`,
      actor.id,
      actor.name,
      { expires_at: expiresAt ? expiresAt.toISOString() : null },
    );
    // 授权生效 → 该学生名下含未成年人的成果同步为「授权已核验」
    await this.refreshShowcaseConsent(row.studentId);
    await this.resolvePending(id);
    return this.detail(actor, id);
  }

  /** 驳回。 */
  async reject(actor: AuthUser, id: string, body: Row) {
    this.assertStaff(actor);
    await assertEntityYearWritable(this.yearGuard, 'consent', id);
    const row = await this.prisma.v2ConsentRecord.findUnique({
      where: { id },
      select: { id: true, studentId: true, status: true, deletedAt: true },
    });
    if (!row || row.deletedAt) throw Errors.notFound("授权记录不存在");
    // 与 verify()/batchVerify() 对称：只有待核验的授权可以驳回。
    // 已 verified 的记录若被 reject 回退，成果侧 consent_status 仍停留在
    // verified（reject 不做 refreshShowcaseConsent），会出现「授权已驳回、
    // 成果仍外网公开」的不一致；这类生效授权必须走 revoke（会收回公开内容）。
    if (row.status !== "signed" && row.status !== "pending") {
      throw Errors.conflict("只有已签署或待签署的授权可以驳回");
    }
    const reason = str(body.reason, 1000);
    if (!reason) throw Errors.validation("请填写驳回理由");
    await this.exec(Prisma.sql`
      UPDATE v2_consent_records
         SET status = 'rejected', verify_note = ${reason},
             verified_by = ${actor.id}::uuid, verified_at = now(), updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    await this.event(id, row.studentId, "rejected", reason, actor.id, actor.name);
    await this.resolvePending(id);
    return this.detail(actor, id);
  }

  /**
   * 批量核验队列。
   * 教师/管理员一次看到「哪些学生已签署待核」，逐条或批量通过。
   */
  async queue(actor: AuthUser, q: Q) {
    this.assertStaff(actor);
    const className = str(q.class_name, 64);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text, c.guardian_name, c.guardian_relation,
             c.scope, c.status, c.signed_at, c.signed_by, c.created_at,
             u.name AS student_name, u.class_name
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id AND u.deleted_at IS NULL
       WHERE c.deleted_at IS NULL AND c.status IN ('signed','pending')
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
       ORDER BY c.signed_at NULLS LAST, c.created_at ASC
       LIMIT 200
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id),
        student_id: str(r.student_id),
        student_name: str(r.student_name),
        class_name: r.class_name ? str(r.class_name) : null,
        guardian_name: str(r.guardian_name),
        guardian_relation: str(r.guardian_relation),
        scope: str(r.scope),
        scope_labels: parseScopes(r.scope).map((s) => CONSENT_SCOPE_LABELS[s]),
        status: str(r.status),
        status_label: CONSENT_STATUS_LABELS[str(r.status)] ?? str(r.status),
        signed_at: r.signed_at ? new Date(r.signed_at as never).toISOString() : null,
        signed_by: r.signed_by ? str(r.signed_by) : null,
        created_at: new Date(r.created_at as never).toISOString(),
      })),
    };
  }

  /**
   * 批量核验：一次给多条授权盖章。
   * 单条失败不影响其它条 —— 批量操作最怕「一条错全批回滚」。
   */
  async batchVerify(actor: AuthUser, body: Row) {
    this.assertStaff(actor);
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => str(v, 64)).filter(Boolean) : [];
    if (!ids.length) throw Errors.validation("请至少选择一条授权");
    for (const cid of ids) await assertEntityYearWritable(this.yearGuard, 'consent', cid);
    const expiresAt = body.expires_at ? new Date(str(body.expires_at, 30)) : null;
    const note = str(body.note, 1000) || null;

    let succeeded = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    // 一次批量取出全部目标记录，避免逐条 findUnique 的 N+1。
    const rows = await this.prisma.v2ConsentRecord.findMany({
      where: { id: { in: ids } },
      select: { id: true, studentId: true, status: true, deletedAt: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of ids) {
      const row = byId.get(id);
      if (!row || row.deletedAt) {
        skipped.push({ id, reason: "记录不存在" });
        continue;
      }
      if (row.status !== "signed" && row.status !== "pending") {
        skipped.push({ id, reason: `当前状态「${CONSENT_STATUS_LABELS[row.status] ?? row.status}」不可核验` });
        continue;
      }
      await this.exec(Prisma.sql`
        UPDATE v2_consent_records
           SET status = 'verified', verified_by = ${actor.id}::uuid, verified_at = now(),
               verify_note = ${note},
               expires_at = COALESCE(${expiresAt ? expiresAt.toISOString() : null}::timestamptz, expires_at),
               updated_at = now()
         WHERE id = ${id}::uuid AND deleted_at IS NULL
      `);
      await this.event(id, row.studentId, "verified", `${actor.name} 批量核验通过`, actor.id, actor.name);
      await this.refreshShowcaseConsent(row.studentId);
      await this.resolvePending(id);
      succeeded += 1;
    }
    return { total: ids.length, succeeded, skipped };
  }

  // ==========================================================
  // 4 · 到期提醒与到期失效
  // ==========================================================

  /**
   * 到期扫描：
   *  - 30 天内到期且仍是 verified 的 → 生成提醒（事件 + 通知）；
   *  - 已过期且仍是 verified 的 → 置为 expired，并收回该学生的公开内容。
   */
  async scanExpiry(actor: AuthUser | null) {
    const expiring = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text, c.expires_at, c.guardian_name,
             u.name AS student_name, u.class_name
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id AND u.deleted_at IS NULL
       WHERE c.deleted_at IS NULL AND c.status = 'verified'
         AND c.expires_at IS NOT NULL AND c.expires_at > now()
         AND c.expires_at < now() + interval '30 days'
       LIMIT 200
    `);

    let reminded = 0;
    for (const r of expiring) {
      const id = str(r.id);
      // 同一条授权每天只提醒一次
      const already = await this.rows<Row>(Prisma.sql`
        SELECT count(*)::int AS cnt FROM v2_consent_events
         WHERE consent_id = ${id}::uuid AND event = 'reminder_sent'
           AND created_at > now() - interval '1 day'
      `);
      if (num(already[0]?.cnt) > 0) continue;
      const days = Math.max(
        0,
        Math.ceil((new Date(r.expires_at as never).getTime() - Date.now()) / 86400000),
      );
      await this.event(
        id,
        str(r.student_id),
        "reminder_sent",
        `授权将于 ${days} 天后到期，请提醒监护人续签`,
        actor?.id ?? null,
        actor?.name ?? "系统",
        { days },
      );
      reminded += 1;
    }

    const overdue = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text
        FROM v2_consent_records c
       WHERE c.deleted_at IS NULL AND c.status = 'verified'
         AND c.expires_at IS NOT NULL AND c.expires_at <= now()
       LIMIT 200
    `);

    let expired = 0;
    let hidden = 0;
    for (const r of overdue) {
      const id = str(r.id);
      const studentId = str(r.student_id);
      await this.exec(Prisma.sql`
        UPDATE v2_consent_records
           SET status = 'expired', updated_at = now()
         WHERE id = ${id}::uuid AND status = 'verified'
      `);
      await this.event(id, studentId, "expired", "授权到期，自动失效", actor?.id ?? null, actor?.name ?? "系统");
      expired += 1;
      const n = await this.hidePublicContent(studentId, "授权到期自动失效", id);
      hidden += n;
      await this.refreshShowcaseConsent(studentId);
    }

    return { reminded, expired, hidden };
  }

  // ==========================================================
  // 5 · 家长撤回
  // ==========================================================

  /**
   * 家长撤回（凭 token，免账号）。
   * 撤回后：授权置 revoked，并把该学生名下已对外公开的成果收回为校内可见。
   */
  async revokeByToken(token: string, body: Row) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.student_id::text, c.status, c.guardian_name, u.name AS student_name
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id
       WHERE c.access_token = ${token} AND c.deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("授权链接无效或已失效");
    await assertEntityYearWritable(this.yearGuard, 'consent', str(row.id));
    const status = str(row.status);
    if (status === "revoked") throw Errors.conflict("该授权已撤回");
    if (status === "expired") throw Errors.conflict("该授权已到期失效");
    const reason = str(body.reason, 1000) || "家长主动撤回";
    const studentId = str(row.student_id);

    await this.exec(Prisma.sql`
      UPDATE v2_consent_records
         SET status = 'revoked', revoked_at = now(), revoke_reason = ${reason}, updated_at = now()
       WHERE id = ${str(row.id)}::uuid AND deleted_at IS NULL
    `);
    await this.event(
      str(row.id),
      studentId,
      "revoked",
      reason,
      null,
      str(body.actor_name, 80) || str(row.guardian_name),
    );
    const hidden = await this.hidePublicContent(studentId, "家长撤回授权", str(row.id));
    return { ok: true, status: "revoked", hidden_public_items: hidden };
  }

  /**
   * 收回该学生名下已对外公开的内容。
   *
   * 只改可见性与发布状态，不删数据 —— 撤回授权不等于删除成果。
   * 同时停用其家长简报订阅：简报是给家长看的，撤回后继续发没有依据。
   */
  async hidePublicContent(studentId: string, reason: string, consentId?: string): Promise<number> {
    const changed = await this.exec(Prisma.sql`
      UPDATE showcases
         SET visibility = 'school_only',
             status = 'pending_review',
             updated_at = now()
       WHERE author_id = ${studentId}::uuid AND deleted_at IS NULL
         AND visibility = 'internet_public'
    `);
    if (changed > 0) {
      // 「内容被收回」这件事必须记在**触发它的那条授权**上。
      // 早先的实现用 `ORDER BY created_at DESC LIMIT 1` 去找授权 id，
      // 结果挂到了这个学生最新建的那条上 —— 撤回 A 的授权，
      // 流水却记到了 B 上，追溯时完全对不上。这里显式传入 consentId。
      if (consentId) {
        await this.event(consentId, studentId, "content_hidden",
          `${reason}，已收回 ${changed} 项对外公开内容`, null, "系统", { count: changed });
      }
    }
    // 停用家长简报订阅
    await this.exec(Prisma.sql`
      UPDATE v2_digest_subscriptions SET enabled = false, updated_at = now()
       WHERE student_id = ${studentId}::uuid AND enabled = true
    `);
    // 同步成果侧的授权状态：不再算「已核验」
    await this.refreshShowcaseConsent(studentId);
    return changed;
  }

  /** 管理员代为撤回（家长当面提出、线下操作）。 */
  async revoke(actor: AuthUser, id: string, body: Row) {
    this.assertStaff(actor);
    await assertEntityYearWritable(this.yearGuard, 'consent', id);
    const row = await this.prisma.v2ConsentRecord.findUnique({
      where: { id },
      select: { id: true, studentId: true, status: true, deletedAt: true },
    });
    if (!row || row.deletedAt) throw Errors.notFound("授权记录不存在");
    const reason = str(body.reason, 1000) || "监护人线下提出撤回";
    await this.exec(Prisma.sql`
      UPDATE v2_consent_records
         SET status = 'revoked', revoked_at = now(), revoke_reason = ${reason},
             revoked_by = ${actor.id}::uuid, updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    await this.event(id, row.studentId, "revoked", reason, actor.id, actor.name);
    const hidden = await this.hidePublicContent(row.studentId, "监护人撤回授权", id);
    return { ok: true, status: "revoked", hidden_public_items: hidden };
  }

  // ==========================================================
  // 6 · 家长免账号入口
  // ==========================================================

  /**
   * 家长凭 token 查看授权状态（免账号）。
   * 只暴露这一个孩子的授权信息，不返回其他任何数据。
   */
  async publicView(token: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.status, c.scope, c.guardian_name, c.signed_at, c.signed_by,
             c.expires_at, c.revoked_at, c.revoke_reason, c.created_at,
             u.name AS student_name, u.class_name, u.grade
        FROM v2_consent_records c
        JOIN users u ON u.id = c.student_id
       WHERE c.access_token = ${token} AND c.deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("授权链接无效或已失效");
    return {
      student_name: str(row.student_name),
      class_name: row.class_name ? str(row.class_name) : null,
      grade: row.grade ? str(row.grade) : null,
      guardian_name: str(row.guardian_name),
      status: str(row.status),
      status_label: CONSENT_STATUS_LABELS[str(row.status)] ?? str(row.status),
      scope: parseScopes(row.scope),
      scope_labels: parseScopes(row.scope).map((s) => CONSENT_SCOPE_LABELS[s]),
      signed_at: row.signed_at ? new Date(row.signed_at as never).toISOString() : null,
      signed_by: row.signed_by ? str(row.signed_by) : null,
      expires_at: row.expires_at ? new Date(row.expires_at as never).toISOString() : null,
      revoked_at: row.revoked_at ? new Date(row.revoked_at as never).toISOString() : null,
      revoke_reason: row.revoke_reason ? str(row.revoke_reason) : null,
      can_sign: str(row.status) === "pending",
      can_revoke: ["pending", "signed", "verified"].includes(str(row.status)),
    };
  }

  /** 家长可签署的授权条款清单（免账号，固定文案）。 */
  agreementItems() {
    return {
      items: [
        { key: "school_display", label: "同意学校在校内展示本人参与项目的成果" },
        { key: "public_publish", label: "同意相关成果在互联网上公开展示" },
        { key: "photo_use", label: "同意在上述展示中使用本人照片、影像等肖像内容" },
        { key: "withdraw", label: "知悉监护人可随时撤回本授权，撤回后相关内容将收回" },
      ],
    };
  }

  // ==========================================================
  // 定时：到期扫描
  // ==========================================================

  /**
   * 每天 08:10（北京时间）扫描授权到期。
   *
   * 两条铁律：
   *  1. 失败不抛 —— 定时任务崩掉不该影响服务；
   *  2. 提醒一天只发一次 —— 同一条授权不会每天重复打扰管理员。
   */
  @Cron("10 8 * * *", { name: "minor_consent_expiry", timeZone: "Asia/Shanghai" })
  async runExpiryScan(): Promise<void> {
    try {
      const r = await this.scanExpiry(null);
      if (r.reminded || r.expired) {
        this.logger.log(
          `授权到期扫描：提醒 ${r.reminded} 条、失效 ${r.expired} 条、收回公开内容 ${r.hidden} 项`,
        );
      }
    } catch (err) {
      this.logger.warn(`授权到期扫描失败：${(err as Error).message.slice(0, 160)}`);
    }
  }

  // ==========================================================
  // 内部
  // ==========================================================

  /** 通知管理员：有新的授权待核验。 */
  private async notifyAdminsPending(consentId: string, studentId: string): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: "admin", status: "active", deletedAt: null },
        select: { id: true },
      });
      if (admins.length === 0) return;
      const student = await this.prisma.user.findUnique({
        where: { id: studentId },
        select: { name: true, className: true },
      });
      for (const a of admins) {
        await this.notes.insertIgnore(this.prisma, {
          userId: a.id,
          event: "consent_pending",
          resourceType: "consent",
          resourceId: consentId,
          dedupeKey: `${a.id}:consent_pending:${consentId}`,
          title: "有新的未成年人授权待核验",
          body: `${student?.name ?? "一名学生"}（${student?.className ?? "未分班"}）的监护人已签署授权，请及时核验。`,
        });
      }
    } catch (err) {
      // 通知发不出去不影响授权本身
      this.logger.warn(`授权待办通知发送失败：${(err as Error).message.slice(0, 120)}`);
    }
  }

  /** 核验/驳回后关闭对应的待办通知，避免铃铛一直挂着。 */
  private async resolvePending(consentId: string): Promise<void> {
    try {
      await this.notes.resolvePending(this.prisma, "consent", consentId, ["consent_pending"]);
    } catch (err) {
      this.logger.warn(`授权待办通知闭环失败：${(err as Error).message.slice(0, 120)}`);
    }
  }

  /**
   * 把学生级授权同步到其名下成果的 consent_status 字段。
   *
   * 成果表上原本就有一个手填的 consent_status 字段，公开列表与详情页都按它过滤。
   * 这里不去改成果侧的口径（那会牵动首页、公开列表与后台筛选），
   * 而是在授权状态变化时同步回写，保证「授权生效 → 成果可公开、
   * 授权失效 → 成果立刻不可公开」这条链是自动的，而不是靠管理员记得去改。
   *
   * 刻意「实算」而不是「按操作增量改」：
   *  - 一个学生可能有多条授权记录（不同学年、不同范围）；
   *  - 范围里没有 public 的授权（比如只授权校内展示）不能让成果对外公开；
   *  - 增量改法在这两种情况下都会算错。
   * 所以每次都从授权记录重新推导当前应当的结论。
   */
  private async refreshShowcaseConsent(studentId: string): Promise<void> {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cnt
        FROM v2_consent_records
       WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL
         AND status = 'verified'
         AND (expires_at IS NULL OR expires_at > now())
         AND 'public' = ANY(string_to_array(scope, ','))
    `);
    const allowed = num(rows[0]?.cnt) > 0;
    await this.exec(Prisma.sql`
      UPDATE showcases
         SET consent_status = ${allowed ? "verified" : "unverified"}, updated_at = now()
       WHERE author_id = ${studentId}::uuid AND deleted_at IS NULL
         AND contains_minors = true
         AND consent_status <> ${allowed ? "verified" : "unverified"}
    `);
  }

  private async event(
    consentId: string,
    studentId: string,
    event: string,
    detail: string,
    actorId: string | null,
    actorName: string | null,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    await this.exec(Prisma.sql`
      INSERT INTO v2_consent_events
        (consent_id, student_id, event, detail, actor_id, actor_name, payload, created_at)
      VALUES (
        ${consentId}::uuid, ${studentId}::uuid, ${event}, ${detail},
        ${actorId ? actorId : null}::uuid, ${actorName}, ${JSON.stringify(payload)}::jsonb, now())
    `);
  }

  private dto(r: Row, studentView: boolean) {
    const status = str(r.status);
    const scopes = parseScopes(r.scope);
    return {
      id: str(r.id),
      student_id: str(r.student_id),
      student_name: str(r.student_name),
      class_name: r.class_name ? str(r.class_name) : null,
      school_year: str(r.school_year),
      guardian_name: str(r.guardian_name),
      guardian_relation: str(r.guardian_relation),
      // 监护人联系方式只在管理端可见
      guardian_contact: studentView ? null : r.guardian_contact ? str(r.guardian_contact) : null,
      scope: scopes.join(","),
      scope_list: scopes,
      scope_labels: scopes.map((s) => CONSENT_SCOPE_LABELS[s]),
      status,
      status_label: CONSENT_STATUS_LABELS[status] ?? status,
      signature_text: r.signature_text ? str(r.signature_text, 2000) : null,
      signed_at: r.signed_at ? new Date(r.signed_at as never).toISOString() : null,
      signed_by: r.signed_by ? str(r.signed_by) : null,
      verified_at: r.verified_at ? new Date(r.verified_at as never).toISOString() : null,
      verify_note: studentView ? null : r.verify_note ? str(r.verify_note) : null,
      valid_from: r.valid_from ? new Date(r.valid_from as never).toISOString() : null,
      expires_at: r.expires_at ? new Date(r.expires_at as never).toISOString() : null,
      revoked_at: r.revoked_at ? new Date(r.revoked_at as never).toISOString() : null,
      revoke_reason: r.revoke_reason ? str(r.revoke_reason) : null,
      overdue: r.overdue === true,
      event_count: num(r.event_count),
      note: studentView ? null : r.note ? str(r.note) : null,
      created_at: new Date(r.created_at as never).toISOString(),
    };
  }
}
