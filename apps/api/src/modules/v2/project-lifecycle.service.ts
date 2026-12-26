import { Injectable, Optional } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { currentSchoolYear } from "./v2-rubric-presets";
import { YearArchiveGuard, assertYearWritable } from "./year-archive.guard";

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

/** 申报书字段定义（一项一项列出来，学生照着填）。 */
export interface ProposalField {
  key: string;
  label: string;
  type?: "text" | "textarea" | "number";
  required?: boolean;
  placeholder?: string;
  /** 填写提示：告诉学生这一栏想看到什么，而不是只给一个框 */
  guide?: string;
  min_len?: number;
  max_len?: number;
}

/**
 * V2.4 · 课题全周期 + 跨班组队 + 结题答辩包（灵感 6）
 *
 * 一句话：把「立项」从一个动作变成一条有材料、有责任人、有证据的流水线。
 *
 * 四件事：
 *  1. 申报书模板 —— 管理员维护字段（问题、假设、方案、预期成果…），
 *     学生照着填，填完自动带出课题，不用再手写一遍。
 *  2. 导师匹配 —— 申报提交后按学科 + 方向推荐导师，
 *     导师接受 / 婉拒，留痕。匹配是「推荐」，不是「派活」。
 *  3. 跨班组队 —— 一个课题可以跨班组队，成员申请 → 队长确认 → 教师审批，
 *     审批通过才把成员写进课题（跨班是教学决策，不是技术决定）。
 *  4. 结题答辩包 —— 一键把课题的申报书、实验记录、失败档案、量表、
 *     评语、授权材料打成一个快照包，答辩时不会因为后续改动而变样。
 *
 * 刻意不做的事：不替学生写申报内容（模板给的是提示，不是范文）；
 * 不自动指派导师（必须导师本人同意）；不跨班自动放行（必须教师审批）。
 */
@Injectable()
export class ProjectLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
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

  private assertStaff(actor: AuthUser): void {
    if (actor.role !== "admin" && actor.role !== "teacher") {
      throw Errors.forbidden("只有教师或管理员可以执行此操作");
    }
  }

  // ==========================================================
  // 1. 申报书模板
  // ==========================================================

  /** 模板列表。学生看到的是「当前阶段 + 学科」的模板。 */
  async templates(actor: AuthUser, q: Q) {
    const subject = str(q.subject, 32);
    const stage = str(q.stage, 16);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, name, subject, stage, summary, fields, is_default, sort_no, created_at
        FROM v2_proposal_templates
       WHERE deleted_at IS NULL
         ${subject ? Prisma.sql`AND subject = ${subject}` : Prisma.empty}
         ${stage ? Prisma.sql`AND (stage IS NULL OR stage = ${stage})` : Prisma.empty}
       ORDER BY sort_no, name
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id, 64),
        name: str(r.name, 80),
        subject: str(r.subject, 32),
        stage: str(r.stage, 16) || null,
        summary: str(r.summary, 500) || null,
        fields: this.parseFields(r.fields),
        is_default: bool(r.is_default),
        sort_no: num(r.sort_no),
        created_at: r.created_at,
      })),
    };
  }

  private parseFields(raw: unknown): ProposalField[] {
    let list: unknown = raw;
    if (typeof raw === "string") {
      try {
        list = JSON.parse(raw);
      } catch {
        list = [];
      }
    }
    if (!Array.isArray(list)) return [];
    const out: ProposalField[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const f = item as Record<string, unknown>;
      const key = str(f.key, 40);
      const label = str(f.label, 80);
      if (!key || !label) continue;
      out.push({
        key,
        label,
        type: (str(f.type, 16) || "text") as ProposalField["type"],
        required: bool(f.required),
        placeholder: str(f.placeholder, 200) || undefined,
        guide: str(f.guide, 500) || undefined,
        min_len: num(f.min_len, 0) || undefined,
        max_len: num(f.max_len, 4000) || undefined,
      });
    }
    return out;
  }

  /** 新建 / 更新模板（管理员）。 */
  async saveTemplate(actor: AuthUser, body: Row, id?: string) {
    this.assertStaff(actor);
    const name = str(body.name, 80);
    if (!name) throw Errors.validation("请填写模板名称");
    const subject = str(body.subject, 32);
    if (!subject) throw Errors.validation("请填写学科");
    const fields = this.parseFields(body.fields);
    if (!fields.length) throw Errors.validation("模板至少要有一个字段");
    const summary = str(body.summary, 500) || null;
    const stage = str(body.stage, 16) || null;
    const isDefault = bool(body.is_default);
    const sortNo = num(body.sort_no, 0);

    if (id) {
      const changed = await this.exec(Prisma.sql`
        UPDATE v2_proposal_templates
           SET name = ${name}, subject = ${subject}, stage = ${stage}, summary = ${summary},
               fields = ${JSON.stringify(fields)}::JSONB,
               is_default = ${isDefault}, sort_no = ${sortNo}, updated_at = now()
         WHERE id = ${id}::uuid AND deleted_at IS NULL
      `);
      if (!changed) throw Errors.notFound("模板不存在");
      return { id, ok: true };
    }

    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_proposal_templates
        (name, subject, stage, summary, fields, is_default, sort_no, created_by, created_at, updated_at)
      VALUES (${name}, ${subject}, ${stage}, ${summary},
              ${JSON.stringify(fields)}::JSONB, ${isDefault}, ${sortNo},
              ${actor.id}::uuid, now(), now())
      RETURNING id::text AS id
    `);
    return { id: inserted[0]?.id, ok: true };
  }

  async removeTemplate(actor: AuthUser, id: string) {
    this.assertStaff(actor);
    const changed = await this.exec(Prisma.sql`
      UPDATE v2_proposal_templates SET deleted_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    if (!changed) throw Errors.notFound("模板不存在");
    return { ok: true, id };
  }

  // ==========================================================
  // 2. 申报书
  // ==========================================================

  /** 申报书列表。学生看自己的，教师看全部（可按状态筛）。 */
  async listProposals(actor: AuthUser, q: Q) {
    const status = str(q.status, 16);
    const subject = str(q.subject, 32);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT p.id::text, p.student_id::text, p.template_id::text, p.project_id::text, p.title,
             p.subject, p.answers, p.status, p.advisor_id::text, p.advisor_requested_at,
             p.advisor_decided_at, p.advisor_note, p.submitted_at, p.reviewed_at,
             p.review_note, p.created_at,
             u.name AS student_name, u.class_name AS student_class,
             a.name AS advisor_name,
             t.name AS template_name
        FROM v2_proposals p
        JOIN users u ON u.id = p.student_id
        LEFT JOIN users a ON a.id = p.advisor_id
        LEFT JOIN v2_proposal_templates t ON t.id = p.template_id
       WHERE p.deleted_at IS NULL
         ${actor.role === "student" ? Prisma.sql`AND p.student_id = ${actor.id}::uuid` : Prisma.empty}
         ${status ? Prisma.sql`AND p.status = ${status}` : Prisma.empty}
         ${subject ? Prisma.sql`AND p.subject = ${subject}` : Prisma.empty}
       ORDER BY p.created_at DESC
       LIMIT 200
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id, 64),
        student_id: str(r.student_id, 64),
        student_name: str(r.student_name, 80),
        student_class: str(r.student_class, 64) || null,
        template_id: str(r.template_id, 64) || null,
        template_name: str(r.template_name, 80) || null,
        project_id: str(r.project_id, 64) || null,
        title: str(r.title, 160),
        subject: str(r.subject, 32) || null,
        answers: this.parseAnswers(r.answers),
        status: str(r.status, 16),
        advisor_id: str(r.advisor_id, 64) || null,
        advisor_name: str(r.advisor_name, 80) || null,
        advisor_requested_at: r.advisor_requested_at ?? null,
        advisor_decided_at: r.advisor_decided_at ?? null,
        advisor_note: str(r.advisor_note, 500) || null,
        submitted_at: r.submitted_at ?? null,
        reviewed_at: r.reviewed_at ?? null,
        review_note: str(r.review_note, 1000) || null,
        created_at: r.created_at,
      })),
    };
  }

  private parseAnswers(raw: unknown): Record<string, string> {
    let obj: unknown = raw;
    if (typeof raw === "string") {
      try {
        obj = JSON.parse(raw);
      } catch {
        obj = {};
      }
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = typeof v === "string" ? v : String(v ?? "");
    }
    return out;
  }

  /** 学生新建申报书（基于模板）。 */
  async createProposal(actor: AuthUser, body: Row) {
    const studentId = actor.role === "student" ? actor.id : str(body.student_id, 64);
    if (!studentId) throw Errors.validation("请先选择学生");
    const title = str(body.title, 160);
    if (!title) throw Errors.validation("请填写课题名称");
    const templateId = str(body.template_id, 64) || null;

    let subject = str(body.subject, 32);
    let fields: ProposalField[] = [];
    if (templateId) {
      const tpl = await this.rows<Row>(Prisma.sql`
        SELECT id::text, subject, fields FROM v2_proposal_templates
         WHERE id = ${templateId}::uuid AND deleted_at IS NULL
      `);
      if (!tpl[0]) throw Errors.notFound("申报书模板不存在");
      subject = subject || str(tpl[0].subject, 32);
      fields = this.parseFields(tpl[0].fields);
    }
    if (!subject) throw Errors.validation("请填写学科");

    const answers = this.parseAnswers(body.answers);
    // 草稿允许不完整 —— 必填校验放在「提交」那一步。
    // 在创建时就拦是错的：学生写申报书要分几次写，先存草稿再补是正常用法。
    this.checkAnswerLimits(answers, fields);
    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_proposals
        (student_id, template_id, title, subject, answers, status, created_at, updated_at)
      VALUES (${studentId}::uuid, ${templateId ? templateId : null}::uuid, ${title}, ${subject},
              ${JSON.stringify(answers)}::JSONB, 'draft', now(), now())
      RETURNING id::text AS id
    `);
    return { id: inserted[0]?.id, status: "draft" };
  }

  /**
   * 长度检查。任何时候都做 —— 写太长就该当场拦，不能等提交。
   */
  private checkAnswerLimits(answers: Record<string, string>, fields: ProposalField[]): void {
    for (const f of fields) {
      const max = f.max_len ?? 4000;
      const v = (answers[f.key] ?? "").trim();
      if (max && v.length > max) {
        throw Errors.validation(`${f.label} 超出长度上限（${max} 字）`);
      }
    }
  }

  /**
   * 按模板校验必填项。缺项直接报错并说明缺哪一栏。
   *
   * 只在「提交」时调用 —— 草稿允许不完整，学生分几次写是正常用法。
   */
  private validateAnswers(
    answers: Record<string, string>,
    fields: ProposalField[],
  ): Record<string, string> {
    if (!fields.length) return answers;
    const missing: string[] = [];
    for (const f of fields) {
      const v = (answers[f.key] ?? "").trim();
      if (f.required && !v) {
        missing.push(f.label);
        continue;
      }
      const min = f.min_len ?? 0;
      if (min && v.length < min) {
        missing.push(`${f.label}（至少 ${min} 字）`);
        continue;
      }
    }
    if (missing.length) {
      throw Errors.validation(`还有必填项没填：${missing.join("、")}`);
    }
    return answers;
  }

  async updateProposal(actor: AuthUser, id: string, body: Row) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text, status, template_id::text FROM v2_proposals
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("申报书不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能修改自己的申报书");
    }
    // 已提交的申报书不改内容 —— 要改先撤回，避免评审中途内容漂移。
    if (str(row.status) === "submitted" && actor.role === "student") {
      throw Errors.conflict("申报书已提交，如需修改请先撤回");
    }
    let fields: ProposalField[] = [];
    if (row.template_id) {
      const tpl = await this.rows<Row>(Prisma.sql`
        SELECT fields FROM v2_proposal_templates WHERE id = ${str(row.template_id)}::uuid
      `);
      if (tpl[0]) fields = this.parseFields(tpl[0].fields);
    }
    const answers = this.parseAnswers(body.answers);
    this.checkAnswerLimits(answers, fields);
    const title = str(body.title, 160) || undefined;    await this.exec(Prisma.sql`
      UPDATE v2_proposals
         SET title = COALESCE(${title ?? null}, title),
             answers = ${JSON.stringify(answers)}::JSONB,
             updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  /** 提交申报书。 */
  async submitProposal(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text, status, answers, template_id::text FROM v2_proposals
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("申报书不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能提交自己的申报书");
    }
    if (str(row.status) === "submitted") throw Errors.conflict("申报书已提交");
    if (str(row.status) === "approved") throw Errors.conflict("申报书已通过，不能重复提交");
    let fields: ProposalField[] = [];
    if (row.template_id) {
      const tpl = await this.rows<Row>(Prisma.sql`
        SELECT fields FROM v2_proposal_templates WHERE id = ${str(row.template_id)}::uuid
      `);
      if (tpl[0]) fields = this.parseFields(tpl[0].fields);
    }
    this.validateAnswers(this.parseAnswers(row.answers), fields);
    await this.exec(Prisma.sql`
      UPDATE v2_proposals
         SET status = 'submitted', submitted_at = now(), updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    return { ok: true, status: "submitted" };
  }

  /** 撤回申报书（学生自己可以撤回，未评审前）。 */
  async withdrawProposal(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text, status FROM v2_proposals
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("申报书不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能撤回自己的申报书");
    }
    if (str(row.status) === "approved") throw Errors.conflict("已通过的申报书不能撤回");
    await this.exec(Prisma.sql`
      UPDATE v2_proposals SET status = 'withdrawn', updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  /**
   * 评审申报书。
   * 通过时顺带立项：生成 v2_projects + 按模板铺阶段节点。
   */
  async reviewProposal(actor: AuthUser, id: string, body: Row) {
    this.assertStaff(actor);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, student_id::text, title, subject, status, answers, template_id::text
        FROM v2_proposals WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("申报书不存在");
    const status = str(body.status, 16);
    if (!["approved", "rejected"].includes(status)) {
      throw Errors.validation("评审结论只能是 approved 或 rejected");
    }
    if (str(row.status) !== "submitted") {
      throw Errors.conflict("只有已提交的申报书可以评审");
    }
    const note = str(body.review_note, 1000) || null;

    if (status === "rejected") {
      await this.exec(Prisma.sql`
        UPDATE v2_proposals
           SET status = 'rejected', reviewed_at = now(), reviewed_by = ${actor.id}::uuid,
               review_note = ${note}, updated_at = now()
         WHERE id = ${id}::uuid AND deleted_at IS NULL
      `);
      return { ok: true, status: "rejected" };
    }

    // 通过 → 立项
    const studentId = str(row.student_id, 64);
    const year = currentSchoolYear();
    await assertYearWritable(this.yearGuard, year);
    const student = await this.rows<Row>(Prisma.sql`
      SELECT class_name, grade FROM users WHERE id = ${studentId}::uuid
    `);
    const className = str(student[0]?.class_name, 64) || null;
    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_projects
        (title, summary, owner_user_id, class_name, school_year, source, status, created_at, updated_at)
      VALUES (${str(row.title, 160)},
              ${this.summaryOf(this.parseAnswers(row.answers))},
              ${studentId}::uuid, ${className}, ${year}, 'proposal', 'active', now(), now())
      RETURNING id::text AS id
    `);
    const projectId = inserted[0]?.id;
    if (!projectId) throw Errors.validation("立项失败，请重试");
    await this.exec(Prisma.sql`
      UPDATE v2_proposals
         SET status = 'approved', project_id = ${projectId}::uuid, reviewed_at = now(),
             reviewed_by = ${actor.id}::uuid, review_note = ${note}, updated_at = now()
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    // 课题成员：申报人 + 已在组队里被批准的成员
    await this.exec(Prisma.sql`
      INSERT INTO v2_project_members (project_id, user_id, role_in_project)
      VALUES (${projectId}::uuid, ${studentId}::uuid, 'owner')
      ON CONFLICT DO NOTHING
    `);
    // 铺阶段节点
    const tpls = await this.rows<Row>(Prisma.sql`
      SELECT stage_key, title, requirement, sort_no FROM v2_stage_templates
       ORDER BY sort_no
    `);
    for (const t of tpls) {
      await this.exec(Prisma.sql`
        INSERT INTO v2_project_stages
          (project_id, stage_key, stage_no, title, requirement, status, created_at, updated_at)
        VALUES (${projectId}::uuid, ${str(t.stage_key, 24)}, ${num(t.sort_no) + 1},
                ${str(t.title, 160)}, ${str(t.requirement, 2000) || null}, 'todo', now(), now())
        ON CONFLICT (project_id, stage_key, stage_no) DO NOTHING
      `);
    }
    return { ok: true, status: "approved", project_id: projectId };
  }

  /** 从申报答案里挑一段当课题摘要（取最长的一段文字）。 */
  private summaryOf(answers: Record<string, string>): string | null {
    let best = "";
    for (const v of Object.values(answers)) {
      const t = v.trim();
      if (t.length > best.length) best = t;
    }
    return best ? best.slice(0, 500) : null;
  }

  // ==========================================================
  // 3. 导师匹配
  // ==========================================================

  /**
   * 导师档案（管理员维护）。
   *
   * 学生看不到这一份完整档案（含带教名额、内部备注）——
   * 学生只看「推荐谁」，那些是 recommendAdvisors 的输出。
   */
  async listAdvisors(actor: AuthUser) {
    if (actor.role === "student") return { items: [] };
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT a.id::text, a.teacher_id::text, a.subject, a.directions, a.capacity, a.active,
             a.note, u.name AS teacher_name, u.class_name AS teacher_group, u.grade,
             (SELECT count(*)::int FROM v2_proposals p
               WHERE p.advisor_id = a.teacher_id AND p.status = 'approved' AND p.deleted_at IS NULL
             ) AS current_load
        FROM v2_advisor_profiles a JOIN users u ON u.id = a.teacher_id
       WHERE a.deleted_at IS NULL AND u.deleted_at IS NULL
       ORDER BY a.subject, u.name
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id, 64),
        teacher_id: str(r.teacher_id, 64),
        teacher_name: str(r.teacher_name, 80),
        teacher_group: str(r.teacher_group, 64) || null,
        subject: str(r.subject, 32),
        directions: str(r.directions, 300) || null,
        capacity: num(r.capacity, 5),
        current_load: num(r.current_load, 0),
        active: bool(r.active),
        note: str(r.note, 500) || null,
      })),
    };
  }

  async saveAdvisor(actor: AuthUser, body: Row, id?: string) {
    this.assertStaff(actor);
    const teacherId = str(body.teacher_id, 64);
    if (!teacherId) throw Errors.validation("请选择指导老师");
    const subject = str(body.subject, 32);
    if (!subject) throw Errors.validation("请填写学科");
    const directions = str(body.directions, 300) || null;
    const capacity = Math.max(0, num(body.capacity, 5));
    const active = body.active === undefined ? true : bool(body.active);
    const note = str(body.note, 500) || null;

    if (id) {
      const changed = await this.exec(Prisma.sql`
        UPDATE v2_advisor_profiles
           SET teacher_id = ${teacherId}::uuid, subject = ${subject}, directions = ${directions},
               capacity = ${capacity}, active = ${active}, note = ${note}, updated_at = now()
         WHERE id = ${id}::uuid AND deleted_at IS NULL
      `);
      if (!changed) throw Errors.notFound("导师档案不存在");
      return { id, ok: true };
    }
    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_advisor_profiles
        (teacher_id, subject, directions, capacity, active, note, created_at, updated_at)
      VALUES (${teacherId}::uuid, ${subject}, ${directions}, ${capacity}, ${active}, ${note}, now(), now())
      RETURNING id::text AS id
    `);
    return { id: inserted[0]?.id, ok: true };
  }

  /**
   * 推荐导师：按学科 + 方向关键词打分。
   * 只做「推荐」，最终由导师本人接受 —— 系统不自动指派。
   */
  async recommendAdvisors(actor: AuthUser, body: Row) {
    const subject = str(body.subject, 32);
    const title = str(body.title, 160);
    const text = `${title} ${str(body.summary, 500)}`.toLowerCase();
    if (!subject && !title) throw Errors.validation("请提供学科或课题名称");

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT a.teacher_id::text, a.subject, a.directions, a.capacity, u.name AS teacher_name,
             u.class_name AS teacher_group,
             (SELECT count(*)::int FROM v2_proposals p
               WHERE p.advisor_id = a.teacher_id AND p.status = 'approved' AND p.deleted_at IS NULL
             ) AS current_load
        FROM v2_advisor_profiles a JOIN users u ON u.id = a.teacher_id
       WHERE a.deleted_at IS NULL AND a.active = TRUE AND u.deleted_at IS NULL
         ${subject ? Prisma.sql`AND a.subject = ${subject}` : Prisma.empty}
    `);

    const items = rows
      .map((r) => {
        const dirs = str(r.directions, 300);
        const hits = dirs
          ? dirs
              .split(/[,，、\s]+/)
              .map((d) => d.trim().toLowerCase())
              .filter((d) => d.length >= 2 && text.includes(d))
          : [];
        const load = num(r.current_load, 0);
        const cap = num(r.capacity, 5);
        // 打分：方向命中是主因，剩余名额是次因。超负荷的导师仍然列出，但排最后。
        let score = hits.length * 10;
        if (load < cap) score += 5;
        else score -= 20;
        return {
          teacher_id: str(r.teacher_id, 64),
          teacher_name: str(r.teacher_name, 80),
          teacher_group: str(r.teacher_group, 64) || null,
          subject: str(r.subject, 32),
          directions: dirs || null,
          capacity: cap,
          current_load: load,
          matched: hits,
          score,
          has_slot: load < cap,
        };
      })
      .sort((a, b) => b.score - a.score);

    return { items };
  }

  /** 学生请求导师（申请制，不自动指派）。 */
  async requestAdvisor(actor: AuthUser, proposalId: string, body: Row) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text, title, subject, status FROM v2_proposals
       WHERE id = ${proposalId}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("申报书不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("只能为自己的申报书申请导师");
    }
    const teacherId = str(body.teacher_id, 64);
    if (!teacherId) throw Errors.validation("请选择导师");
    const profile = await this.rows<Row>(Prisma.sql`
      SELECT id::text, capacity FROM v2_advisor_profiles
       WHERE teacher_id = ${teacherId}::uuid AND deleted_at IS NULL AND active = TRUE
    `);
    if (!profile[0]) throw Errors.validation("该导师暂不接受新的指导申请");
    const load = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cnt FROM v2_proposals
       WHERE advisor_id = ${teacherId}::uuid AND status = 'approved' AND deleted_at IS NULL
    `);
    if (num(load[0]?.cnt, 0) >= num(profile[0]?.capacity, 5)) {
      throw Errors.conflict("该导师指导名额已满，可以换一位或等其它同学结题后再申请");
    }
    await this.exec(Prisma.sql`
      UPDATE v2_proposals
         SET advisor_id = ${teacherId}::uuid, advisor_requested_at = now(),
             advisor_decided_at = NULL, advisor_note = NULL, updated_at = now()
       WHERE id = ${proposalId}::uuid AND deleted_at IS NULL
    `);
    return { ok: true, advisor_id: teacherId };
  }

  /** 导师决定：接受 / 婉拒。 */
  async decideAdvisor(actor: AuthUser, proposalId: string, body: Row) {
    this.assertStaff(actor);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT advisor_id::text, status FROM v2_proposals
       WHERE id = ${proposalId}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("申报书不存在");
    const advisorId = str(row.advisor_id, 64);
    if (!advisorId) throw Errors.validation("这份申报书还没有申请导师");
    if (actor.role === "teacher" && advisorId !== actor.id) {
      throw Errors.forbidden("只能处理指派给自己的申报书");
    }
    const accept = bool(body.accept);
    const note = str(body.note, 500) || null;
    await this.exec(Prisma.sql`
      UPDATE v2_proposals
         SET advisor_decided_at = now(), advisor_note = ${note}, updated_at = now()
       WHERE id = ${proposalId}::uuid AND deleted_at IS NULL
    `);
    // 导师接受了：把课题的指导老师字段同步上（申报已立项才有课题）
    if (accept) {
      const proj = await this.rows<Row>(Prisma.sql`
        SELECT project_id::text FROM v2_proposals WHERE id = ${proposalId}::uuid
      `);
      const projectId = str(proj[0]?.project_id, 64);
      if (projectId) {
        await this.exec(Prisma.sql`
          UPDATE v2_projects SET advisor_user_id = ${advisorId}::uuid, updated_at = now()
           WHERE id = ${projectId}::uuid AND deleted_at IS NULL
        `);
      }
    }
    return { ok: true, accepted: accept };
  }

  // ==========================================================
  // 4. 跨班组队
  // ==========================================================

  async listTeams(actor: AuthUser, q: Q) {
    const status = str(q.status, 16);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT t.id::text, t.name, t.owner_id::text, t.project_id::text, t.status, t.purpose,
             t.cross_class, t.class_names, t.approved_at, t.review_note, t.created_at,
             u.name AS owner_name, u.class_name AS owner_class,
             (SELECT count(*)::int FROM v2_team_members m
               WHERE m.team_id = t.id AND m.status = 'accepted') AS member_count
        FROM v2_teams t JOIN users u ON u.id = t.owner_id
       WHERE t.deleted_at IS NULL
         ${actor.role === "student" ? Prisma.sql`AND (t.owner_id = ${actor.id}::uuid OR EXISTS (
              SELECT 1 FROM v2_team_members m WHERE m.team_id = t.id AND m.student_id = ${actor.id}::uuid
            ))` : Prisma.empty}
         ${status ? Prisma.sql`AND t.status = ${status}` : Prisma.empty}
       ORDER BY t.created_at DESC
       LIMIT 200
    `);
    const ids = rows.map((r) => str(r.id, 64));
    const memberRows = ids.length
      ? await this.rows<Row>(Prisma.sql`
          SELECT id::text, team_id::text, student_id::text, role_in_team, status, class_name,
                 applied_at, decided_at, note
            FROM v2_team_members WHERE team_id = ANY(${ids}::uuid[])
           ORDER BY applied_at
        `)
      : [];
    const byTeam = new Map<string, Row[]>();
    for (const m of memberRows) {
      const key = str(m.team_id, 64);
      byTeam.set(key, [...(byTeam.get(key) ?? []), m]);
    }
    const studentIds = memberRows.map((m) => str(m.student_id, 64)).filter(Boolean);
    const nameRows = studentIds.length
      ? await this.rows<Row>(Prisma.sql`
          SELECT id::text, name, class_name FROM users
           WHERE id = ANY(${studentIds}::uuid[])
        `)
      : [];
    const nameMap = new Map(nameRows.map((n) => [str(n.id, 64), n]));

    return {
      items: rows.map((r) => {
        const key = str(r.id, 64);
        const members = (byTeam.get(key) ?? []).map((m) => {
          const u = nameMap.get(str(m.student_id, 64));
          return {
            id: str(m.id, 64),
            student_id: str(m.student_id, 64),
            student_name: str(u?.name, 80) || "—",
            class_name: str(m.class_name, 64) || str(u?.class_name, 64) || null,
            role_in_team: str(m.role_in_team, 16),
            status: str(m.status, 16),
            applied_at: m.applied_at,
            decided_at: m.decided_at ?? null,
            note: str(m.note, 500) || null,
          };
        });
        return {
          id: key,
          name: str(r.name, 120),
          owner_id: str(r.owner_id, 64),
          owner_name: str(r.owner_name, 80),
          owner_class: str(r.owner_class, 64) || null,
          project_id: str(r.project_id, 64) || null,
          status: str(r.status, 16),
          purpose: str(r.purpose, 500) || null,
          cross_class: r.cross_class === null ? null : bool(r.cross_class),
          class_names: str(r.class_names, 300) || null,
          approved_at: r.approved_at ?? null,
          review_note: str(r.review_note, 1000) || null,
          created_at: r.created_at,
          member_count: num(r.member_count, 0),
          members,
        };
      }),
    };
  }

  /** 学生发起组队。 */
  async createTeam(actor: AuthUser, body: Row) {
    const ownerId = actor.role === "student" ? actor.id : str(body.owner_id, 64);
    if (!ownerId) throw Errors.validation("请先选择队长");
    const name = str(body.name, 120);
    if (!name) throw Errors.validation("请填写团队名称");
    const purpose = str(body.purpose, 500) || null;

    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_teams (name, owner_id, purpose, status, created_at, updated_at)
      VALUES (${name}, ${ownerId}::uuid, ${purpose}, 'forming', now(), now())
      RETURNING id::text AS id
    `);
    const teamId = inserted[0]?.id;
    if (!teamId) throw Errors.validation("创建组队失败，请重试");
    // 队长自动入队
    const owner = await this.rows<Row>(Prisma.sql`
      SELECT class_name FROM users WHERE id = ${ownerId}::uuid
    `);
    await this.exec(Prisma.sql`
      INSERT INTO v2_team_members
        (team_id, student_id, role_in_team, status, class_name, applied_at, decided_at)
      VALUES (${teamId}::uuid, ${ownerId}::uuid, 'leader', 'accepted',
              ${str(owner[0]?.class_name, 64) || null}, now(), now())
      ON CONFLICT (team_id, student_id) DO NOTHING
    `);
    return { id: teamId, status: "forming" };
  }

  /** 学生申请加入团队。 */
  async joinTeam(actor: AuthUser, teamId: string, body: Row) {
    const studentId = actor.role === "student" ? actor.id : str(body.student_id, 64);
    if (!studentId) throw Errors.validation("请先选择学生");
    const teams = await this.rows<Row>(Prisma.sql`
      SELECT id::text, status FROM v2_teams WHERE id = ${teamId}::uuid AND deleted_at IS NULL
    `);
    if (!teams[0]) throw Errors.notFound("组队不存在");
    if (!["forming", "pending"].includes(str(teams[0].status, 16))) {
      throw Errors.conflict("该组队已关闭，不能再加入");
    }
    const already = await this.rows<Row>(Prisma.sql`
      SELECT id::text, status FROM v2_team_members
       WHERE team_id = ${teamId}::uuid AND student_id = ${studentId}::uuid
    `);
    if (already[0]) {
      if (str(already[0].status) === "accepted") throw Errors.conflict("你已在该组里");
      throw Errors.conflict("你的申请已在处理中");
    }
    const stu = await this.rows<Row>(Prisma.sql`
      SELECT class_name FROM users WHERE id = ${studentId}::uuid
    `);
    await this.exec(Prisma.sql`
      INSERT INTO v2_team_members
        (team_id, student_id, role_in_team, status, class_name, applied_at, note)
      VALUES (${teamId}::uuid, ${studentId}::uuid, 'member', 'applied',
              ${str(stu[0]?.class_name, 64) || null}, now(), ${str(body.note, 500) || null})
      ON CONFLICT (team_id, student_id) DO NOTHING
    `);
    return { ok: true, status: "applied" };
  }

  /** 队长确认 / 拒绝成员申请。 */
  async decideMember(actor: AuthUser, teamId: string, memberId: string, body: Row) {
    const teams = await this.rows<Row>(Prisma.sql`
      SELECT owner_id::text, status FROM v2_teams WHERE id = ${teamId}::uuid AND deleted_at IS NULL
    `);
    const team = teams[0];
    if (!team) throw Errors.notFound("组队不存在");
    if (actor.role === "student" && str(team.owner_id) !== actor.id) {
      throw Errors.forbidden("只有队长可以确认成员申请");
    }
    const accept = bool(body.accept);
    const members = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text FROM v2_team_members
       WHERE id = ${memberId}::uuid AND team_id = ${teamId}::uuid
    `);
    if (!members[0]) throw Errors.notFound("成员申请不存在");
    await this.exec(Prisma.sql`
      UPDATE v2_team_members
         SET status = ${accept ? 'accepted' : 'rejected'}, decided_at = now()
       WHERE id = ${memberId}::uuid AND team_id = ${teamId}::uuid
    `);
    return { ok: true, accepted: accept };
  }

  /**
   * 教师审批组队。
   * 跨班是一个教学决策，所以必须教师批；审批通过才把成员写进课题。
   */
  async reviewTeam(actor: AuthUser, teamId: string, body: Row) {
    this.assertStaff(actor);
    const teams = await this.rows<Row>(Prisma.sql`
      SELECT id::text, name, owner_id::text, status FROM v2_teams
       WHERE id = ${teamId}::uuid AND deleted_at IS NULL
    `);
    const team = teams[0];
    if (!team) throw Errors.notFound("组队不存在");
    if (str(team.status) === "approved") throw Errors.conflict("该组队已审批通过");
    if (str(team.status) === "dissolved") throw Errors.conflict("该组队已解散");

    const members = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text, class_name FROM v2_team_members
       WHERE team_id = ${teamId}::uuid AND status = 'accepted'
    `);
    if (!members.length) throw Errors.validation("这个组还没有确认成员，无法审批");
    // 还有人没确认 —— 允许审批（已确认的部分可以先推进），但要在返回里说清楚，
    // 不能让教师以为「全队都同意了」。
    const pendingMembers = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cnt FROM v2_team_members
       WHERE team_id = ${teamId}::uuid AND status = 'applied'
    `);
    const pendingCount = num(pendingMembers[0]?.cnt, 0);

    const classes = [...new Set(members.map((m) => str(m.class_name, 64)).filter(Boolean))];
    const crossClass = classes.length > 1;
    const classNames = classes.join("、");
    const approve = body.approve === undefined ? true : bool(body.approve);
    const note = str(body.review_note, 1000) || null;

    if (!approve) {
      await this.exec(Prisma.sql`
        UPDATE v2_teams
           SET status = 'rejected', cross_class = ${crossClass}, class_names = ${classNames},
               review_note = ${note}, reviewed_at = now(), updated_at = now()
         WHERE id = ${teamId}::uuid AND deleted_at IS NULL
      `);
      return { ok: true, status: "rejected", cross_class: crossClass, class_names: classNames };
    }

    // 通过：需要一个课题承载这个团队。没有就按队名建一个。
    let projectId = str(
      (await this.rows<Row>(Prisma.sql`
        SELECT project_id::text FROM v2_teams WHERE id = ${teamId}::uuid
      `))[0]?.project_id,
      64,
    );
    if (!projectId) {
      await assertYearWritable(this.yearGuard, currentSchoolYear());
      const owner = await this.rows<Row>(Prisma.sql`
        SELECT class_name FROM users WHERE id = ${str(team.owner_id, 64)}::uuid
      `);
      const inserted = await this.rows<{ id: string }>(Prisma.sql`
        INSERT INTO v2_projects
          (title, summary, owner_user_id, class_name, school_year, source, status, created_at, updated_at)
        VALUES (${str(team.name, 120)}, ${str(body.purpose, 500) || null},
                ${str(team.owner_id, 64)}::uuid, ${str(owner[0]?.class_name, 64) || null},
                ${currentSchoolYear()}, 'team', 'active', now(), now())
        RETURNING id::text AS id
      `);
      projectId = inserted[0]?.id ?? "";
    }
    if (!projectId) throw Errors.validation("审批失败：课题创建未成功");

    for (const m of members) {
      await this.exec(Prisma.sql`
        INSERT INTO v2_project_members (project_id, user_id, role_in_project)
        VALUES (${projectId}::uuid, ${str(m.student_id, 64)}::uuid, 'member')
        ON CONFLICT DO NOTHING
      `);
    }
    await this.exec(Prisma.sql`
      UPDATE v2_teams
         SET status = 'approved', project_id = ${projectId}::uuid, cross_class = ${crossClass},
             class_names = ${classNames}, approved_at = now(), approved_by = ${actor.id}::uuid,
             review_note = ${note}, updated_at = now()
       WHERE id = ${teamId}::uuid AND deleted_at IS NULL
    `);
    return {
      ok: true,
      status: "approved",
      project_id: projectId,
      cross_class: crossClass,
      class_names: classNames,
      pending_members: pendingCount,
      note: pendingCount > 0 ? `还有 ${pendingCount} 名成员未确认，未写入课题` : null,
    };
  }

  async dissolveTeam(actor: AuthUser, teamId: string) {
    const teams = await this.rows<Row>(Prisma.sql`
      SELECT owner_id::text FROM v2_teams WHERE id = ${teamId}::uuid AND deleted_at IS NULL
    `);
    const team = teams[0];
    if (!team) throw Errors.notFound("组队不存在");
    if (actor.role === "student" && str(team.owner_id) !== actor.id) {
      throw Errors.forbidden("只有队长或管理员可以解散组队");
    }
    await this.exec(Prisma.sql`
      UPDATE v2_teams SET status = 'dissolved', updated_at = now()
       WHERE id = ${teamId}::uuid AND deleted_at IS NULL
    `);
    return { ok: true };
  }

  // ==========================================================
  // 5. 结题答辩包
  // ==========================================================

  /**
   * 生成结题答辩包（内容快照）。
   *
   * 答辩时最怕「上周答辩看到的东西，这周被改了」。所以这里生成的是
   * **快照**：生成那一刻的证据被原样存下来，之后再改也不会变。
   */
  async generateDefense(actor: AuthUser, projectId: string) {
    const projects = await this.rows<Row>(Prisma.sql`
      SELECT p.id::text, p.title, p.summary, p.class_name, p.school_year, p.status,
             p.owner_user_id::text, p.advisor_user_id::text,
             u.name AS student_name, u.class_name AS student_class, u.grade,
             a.name AS advisor_name
        FROM v2_projects p
        JOIN users u ON u.id = p.owner_user_id
        LEFT JOIN users a ON a.id = p.advisor_user_id
       WHERE p.id = ${projectId}::uuid AND p.deleted_at IS NULL
    `);
    const project = projects[0];
    if (!project) throw Errors.notFound("课题不存在");
    if (actor.role === "student" && str(project.owner_user_id) !== actor.id) {
      throw Errors.forbidden("只能为自己的课题生成答辩包");
    }

    const studentId = str(project.owner_user_id, 64);
    const records = await this.rows<Row>(Prisma.sql`
      SELECT id::text, version_no, question, hypothesis, plan, failure_note, iteration_note,
             reflection, happened_at
        FROM v2_experiment_records
       WHERE project_id = ${projectId}::uuid AND deleted_at IS NULL
       ORDER BY version_no
    `);
    const failures = await this.rows<Row>(Prisma.sql`
      SELECT id::text, version_no, attempt_no, category, symptom, cause, change, status, occurred_on
        FROM v2_failure_cases
       WHERE project_id = ${projectId}::uuid AND deleted_at IS NULL
       ORDER BY attempt_no
    `);
    const stages = await this.rows<Row>(Prisma.sql`
      SELECT id::text, stage_key, stage_no, title, requirement, status, submitted_at, reviewed_at,
             review_note
        FROM v2_project_stages
       WHERE project_id = ${projectId}::uuid
       ORDER BY stage_no
    `);
    const proposals = await this.rows<Row>(Prisma.sql`
      SELECT id::text, title, subject, answers, status, submitted_at, reviewed_at, review_note
        FROM v2_proposals
       WHERE project_id = ${projectId}::uuid AND deleted_at IS NULL
       ORDER BY created_at
    `);
    const assessments = await this.rows<Row>(Prisma.sql`
      SELECT a.id::text, a.assessor_role, a.round, a.dimension_scores, a.comment, a.created_at,
             u.name AS assessor_name
        FROM v2_assessments a LEFT JOIN users u ON u.id = a.assessor_id
       WHERE a.assessor_id = ${studentId}::uuid AND a.school_year = ${str(project.school_year, 16)}
       ORDER BY a.created_at
    `);
    const scales = await this.rows<Row>(Prisma.sql`
      SELECT id::text, instrument, round, raw_total, dimension_scores, administered_at
        FROM v2_scale_results
       WHERE student_id = ${studentId}::uuid AND school_year = ${str(project.school_year, 16)}
       ORDER BY administered_at
    `);
    const attachments = await this.rows<Row>(Prisma.sql`
      SELECT id::text, file_name, mime_type, size_bytes, created_at
        FROM v2_attachments
       WHERE project_id = ${projectId}::uuid
       ORDER BY created_at
    `);
    // 授权材料：这一栏是给答辩用的「合规证明」—— 成果是否已获家长授权
    const consents = await this.rows<Row>(Prisma.sql`
      SELECT id::text, scope, status, verified_at, expires_at
        FROM v2_consent_records
       WHERE student_id = ${studentId}::uuid AND deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 20
    `);

    const content = {
      project: {
        id: str(project.id, 64),
        title: str(project.title, 160),
        summary: str(project.summary, 1000) || null,
        class_name: str(project.class_name, 64) || null,
        school_year: str(project.school_year, 16),
        status: str(project.status, 16),
        student_name: str(project.student_name, 80),
        student_class: str(project.student_class, 64) || null,
        grade: str(project.grade, 32) || null,
        advisor_name: str(project.advisor_name, 80) || null,
      },
      proposals: proposals.map((p) => ({
        id: str(p.id, 64),
        title: str(p.title, 160),
        subject: str(p.subject, 32) || null,
        answers: this.parseAnswers(p.answers),
        status: str(p.status, 16),
        submitted_at: p.submitted_at ?? null,
        review_note: str(p.review_note, 1000) || null,
      })),
      records: records.map((r) => ({
        id: str(r.id, 64),
        version_no: num(r.version_no, 1),
        question: str(r.question, 1000) || null,
        hypothesis: str(r.hypothesis, 1000) || null,
        plan: str(r.plan, 2000) || null,
        failure_note: str(r.failure_note, 2000) || null,
        iteration_note: str(r.iteration_note, 2000) || null,
        reflection: str(r.reflection, 2000) || null,
        happened_at: r.happened_at ?? null,
      })),
      failures: failures.map((f) => ({
        id: str(f.id, 64),
        attempt_no: num(f.attempt_no, 1),
        version_no: num(f.version_no, 1),
        category: str(f.category, 32),
        symptom: str(f.symptom, 2000),
        cause: str(f.cause, 4000) || null,
        change: str(f.change, 4000) || null,
        status: str(f.status, 16),
        occurred_on: f.occurred_on ?? null,
      })),
      stages: stages.map((s) => ({
        id: str(s.id, 64),
        title: str(s.title, 160),
        requirement: str(s.requirement, 2000) || null,
        status: str(s.status, 16),
        submitted_at: s.submitted_at ?? null,
        reviewed_at: s.reviewed_at ?? null,
        review_note: str(s.review_note, 2000) || null,
      })),
      assessments: assessments.map((a) => ({
        id: str(a.id, 64),
        assessor_name: str(a.assessor_name, 80) || "—",
        assessor_role: str(a.assessor_role, 32) || null,
        round: num(a.round, 1),
        dimension_scores: a.dimension_scores ?? null,
        comment: str(a.comment, 2000) || null,
        created_at: a.created_at,
      })),
      scales: scales.map((s) => ({
        id: str(s.id, 64),
        instrument: str(s.instrument, 160),
        round: num(s.round, 1),
        raw_total: s.raw_total ?? null,
        dimension_scores: s.dimension_scores ?? null,
        administered_at: s.administered_at ?? null,
      })),
      attachments: attachments.map((a) => ({
        id: str(a.id, 64),
        file_name: str(a.file_name, 200),
        mime_type: str(a.mime_type, 100) || null,
        size: num(a.size_bytes, 0),
        created_at: a.created_at,
      })),
      consents: consents.map((c) => ({
        id: str(c.id, 64),
        scope: str(c.scope, 120),
        status: str(c.status, 16),
        verified_at: c.verified_at ?? null,
        expires_at: c.expires_at ?? null,
      })),
      summary: {
        record_count: records.length,
        failure_count: failures.length,
        resolved_failure_count: failures.filter((f) => str(f.status) === "resolved").length,
        stage_passed: stages.filter((s) => str(s.status) === "passed").length,
        stage_total: stages.length,
        assessment_count: assessments.length,
        attachment_count: attachments.length,
      },
      generated_at: new Date().toISOString(),
    };

    const last = await this.rows<Row>(Prisma.sql`
      SELECT max(version_no)::int AS v FROM v2_defense_packages
       WHERE project_id = ${projectId}::uuid AND deleted_at IS NULL
    `);
    const versionNo = num(last[0]?.v, 0) + 1;
    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_defense_packages
        (project_id, student_id, title, content, version_no, generated_by, generated_at)
      VALUES (${projectId}::uuid, ${studentId}::uuid, ${str(project.title, 160)},
              ${JSON.stringify(content)}::JSONB, ${versionNo}, ${actor.id}::uuid, now())
      RETURNING id::text AS id
    `);
    return {
      id: inserted[0]?.id,
      version_no: versionNo,
      summary: content.summary,
    };
  }

  /** 答辩包列表。 */
  async listDefenses(actor: AuthUser, q: Q) {
    const projectId = str(q.project_id, 64);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT d.id::text, d.project_id::text, d.student_id::text, d.title, d.version_no,
             d.generated_at, u.name AS student_name,
             d.content->'summary' AS summary
        FROM v2_defense_packages d JOIN users u ON u.id = d.student_id
       WHERE d.deleted_at IS NULL
         ${projectId ? Prisma.sql`AND d.project_id = ${projectId}::uuid` : Prisma.empty}
         ${actor.role === "student" ? Prisma.sql`AND d.student_id = ${actor.id}::uuid` : Prisma.empty}
       ORDER BY d.generated_at DESC
       LIMIT 100
    `);
    return {
      items: rows.map((r) => ({
        id: str(r.id, 64),
        project_id: str(r.project_id, 64),
        student_id: str(r.student_id, 64),
        student_name: str(r.student_name, 80),
        title: str(r.title, 160),
        version_no: num(r.version_no, 1),
        generated_at: r.generated_at,
        summary: r.summary ?? null,
      })),
    };
  }

  /** 答辩包详情（返回快照原文）。 */
  async defenseDetail(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT d.id::text, d.project_id::text, d.student_id::text, d.title, d.content,
             d.version_no, d.generated_at
        FROM v2_defense_packages d
       WHERE d.id = ${id}::uuid AND d.deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound("答辩包不存在");
    if (actor.role === "student" && str(row.student_id) !== actor.id) {
      throw Errors.forbidden("不能查看他人的答辩包");
    }
    let content: unknown = row.content;
    if (typeof content === "string") {
      try {
        content = JSON.parse(content);
      } catch {
        content = {};
      }
    }
    return {
      id: str(row.id, 64),
      project_id: str(row.project_id, 64),
      student_id: str(row.student_id, 64),
      title: str(row.title, 160),
      version_no: num(row.version_no, 1),
      generated_at: row.generated_at,
      content: content ?? {},
    };
  }
}
