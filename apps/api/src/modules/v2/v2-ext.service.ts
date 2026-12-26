import { Injectable, Optional } from "@nestjs/common";
import { randomUUID } from "crypto";
import { Prisma } from "../../generated/prisma";
import { cleanRichTextForStore } from "../../common/utils/rich-text";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { csvDocument } from "../../common/utils/csv";
import { isUuid, localDay, requireUuid } from "../../common/utils/validate";
import { ClassRegistryService } from "../classes/classes.service";
import { RUBRIC_DIMENSIONS, currentSchoolYear } from "./v2-rubric-presets";
import { YearArchiveGuard, assertYearWritable, assertProjectYearWritable, assertEntityYearWritable } from "./year-archive.guard";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

const TAG_COLORS = ["blue", "green", "gold", "red", "purple", "cyan"];

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function clamp(v: unknown, min: number, max: number, fallback: number): number {
  return Math.min(max, Math.max(min, num(v, fallback)));
}
function str(v: unknown, max = 500): string {
  return String(v ?? "").slice(0, max).trim();
}
function json<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v === "object") return v as T;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

/**
 * V2.0 增强层。全部走 0017_v2_ext 新建的表，不碰 V1 表、不改动 V2 原有十个接口。
 * 所有查询按登录角色做范围隔离：学生只看自己的数据，教师/管理员看全校。
 */
@Injectable()
export class V2ExtService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: ClassRegistryService,
    @Optional() private readonly yearGuard?: YearArchiveGuard,
  ) {}

  private async rows<T extends Row = Row>(sql: Prisma.Sql): Promise<T[]> {
    return this.prisma.$queryRaw<T[]>(sql);
  }
  private async exec(sql: Prisma.Sql): Promise<number> {
    return this.prisma.$executeRaw(sql);
  }
  private scope(actor: AuthUser, alias = "p"): Prisma.Sql {
    if (actor.role === "student") return Prisma.sql` AND ${Prisma.raw(alias)}.owner_user_id = ${actor.id}::uuid`;
    return Prisma.empty;
  }
  private async feed(
    actor: AuthUser,
    module: string,
    action: string,
    title: string,
    targetType?: string,
    targetId?: string,
  ) {
    await this.exec(Prisma.sql`
      INSERT INTO v2_activity_feed (actor_id, actor_name, module, action, title, target_type, target_id)
      VALUES (${actor.id}::uuid, ${actor.name}, ${module}, ${action}, ${title}, ${targetType ?? null}, ${targetId ? Prisma.sql`${targetId}::uuid` : Prisma.sql`NULL`})
    `).catch(() => undefined);
  }
  private async notify(userId: string, title: string, body: string, link: string) {
    await this.exec(Prisma.sql`
      INSERT INTO v2_notifications (user_id, title, body, link)
      VALUES (${userId}::uuid, ${title}, ${body}, ${link})
    `).catch(() => undefined);
  }

  // ---------------------------------------------------------------- 总览 / 横向

  async overview(actor: AuthUser) {
    const year = currentSchoolYear();
    const scope = this.scope(actor);
    const isStudent = actor.role === "student";
    // 学生端总览只统计与自己相关的量表 / 分享 / 评论，动态流也只看自己的，
    // 避免把全校学生的姓名、测评与分享情况暴露给任意学生账号。
    const studentScope = Prisma.sql` AND s.student_id=${actor.id}::uuid`;
    const shareScope = Prisma.sql` AND g.student_id=${actor.id}::uuid`;
    const commentScope = Prisma.sql` AND cm.author_id=${actor.id}::uuid`;
    const feedScope = isStudent
      ? Prisma.sql` WHERE actor_id=${actor.id}::uuid`
      : Prisma.empty;
    const [cards] = await this.rows<{
      projects: bigint; active_projects: bigint; records: bigint; quick: bigint;
      posts: bigint; pending_posts: bigint; scales: bigint; shares: bigint; comments: bigint;
    }>(Prisma.sql`
      SELECT
        (SELECT count(*) FROM v2_projects p WHERE p.deleted_at IS NULL ${scope}) AS projects,
        (SELECT count(*) FROM v2_projects p WHERE p.deleted_at IS NULL AND p.status='active' ${scope}) AS active_projects,
        (SELECT count(*) FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
          WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL AND COALESCE(r.is_quick,false)=false AND p.source<>'quick' ${scope}) AS records,
        (SELECT count(*) FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
          WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL AND (COALESCE(r.is_quick,false)=true OR p.source='quick') ${scope}) AS quick,
        (SELECT count(*) FROM v2_cobuild_posts c WHERE c.deleted_at IS NULL
           ${isStudent ? Prisma.sql`AND (c.review_status='approved' OR c.author_id=${actor.id}::uuid)` : Prisma.empty}) AS posts,
        (SELECT count(*) FROM v2_cobuild_posts c WHERE c.deleted_at IS NULL AND c.review_status='pending'
           ${isStudent ? Prisma.sql`AND c.author_id=${actor.id}::uuid` : Prisma.empty}) AS pending_posts,
        (SELECT count(*) FROM v2_scale_results s WHERE s.school_year=${year} ${isStudent ? studentScope : Prisma.empty}) AS scales,
        (SELECT count(*) FROM v2_growth_report_shares g WHERE g.revoked_at IS NULL AND g.expires_at>now() ${isStudent ? shareScope : Prisma.empty}) AS shares,
        (SELECT count(*) FROM v2_comments cm WHERE cm.deleted_at IS NULL ${isStudent ? commentScope : Prisma.empty}) AS comments
    `);
    const feed = await this.rows(Prisma.sql`
      SELECT id::text, actor_name, module, action, title, target_type, target_id::text, created_at
        FROM v2_activity_feed ${feedScope} ORDER BY created_at DESC LIMIT 12
    `);
    const notices = await this.rows(Prisma.sql`
      SELECT id::text, title, body, link, is_read, created_at
        FROM v2_notifications WHERE user_id=${actor.id}::uuid
       ORDER BY created_at DESC LIMIT 8
    `);
    const dims = await this.rows(Prisma.sql`
      SELECT s.dimension_scores FROM v2_scale_results s WHERE s.school_year=${year}
        ${isStudent ? studentScope : Prisma.empty} LIMIT 200
    `);
    const toNum = (v: bigint | number | undefined) => Number(v ?? 0);
    return {
      school_year: year,
      cards: {
        projects: toNum(cards?.projects),
        active_projects: toNum(cards?.active_projects),
        records: toNum(cards?.records),
        quick: toNum(cards?.quick),
        posts: toNum(cards?.posts),
        pending_posts: toNum(cards?.pending_posts),
        scales: toNum(cards?.scales),
        shares: toNum(cards?.shares),
        comments: toNum(cards?.comments),
      },
      scale_samples: dims.length,
      feed,
      notices,
      modules: [
        { key: "projects", label: "课题档案", href: "projects", hint: "标签 · 里程碑 · 进度 · 看板" },
        { key: "quick", label: "随手记", href: "quick", hint: "时间轴 · 心情标签 · 一键转课题" },
        { key: "cobuild", label: "班级共建", href: "cobuild", hint: "评论 · 点赞 · 置顶精华" },
        { key: "data", label: "量表统计", href: "data", hint: "模板 · 批量录入 · 前后测对比" },
        { key: "report", label: "成长报告", href: "report", hint: "章节 · 汇编 · 分享管理" },
      ],
    };
  }

  async globalSearch(actor: AuthUser, q: Q) {
    const kw = str(q.q, 60);
    if (!kw) return { items: [] };
    const like = `%${kw.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const scope = this.scope(actor);
    const isStudent = actor.role === "student";
    // 成果 / 参赛：学生只见自己的，教师与管理员看全校（成果限已发布）。
    // 用户目录：仅教师/管理员可搜，且不投影 phone / email 等敏感列。
    const showcaseScope: Prisma.Sql = isStudent
      ? Prisma.sql` AND s.author_id = ${actor.id}::uuid`
      : Prisma.sql` AND s.status = 'published'`;
    const activityScope: Prisma.Sql = isStudent
      ? Prisma.sql` AND a.student_id = ${actor.id}::uuid`
      : Prisma.empty;
    const userScope: Prisma.Sql = isStudent
      ? Prisma.sql` AND false`
      : Prisma.empty;
    const rows = await this.rows(Prisma.sql`
      SELECT 'project' AS kind, p.id::text AS id, p.title, p.summary AS excerpt, p.created_at
        FROM v2_projects p WHERE p.deleted_at IS NULL AND (p.title ILIKE ${like} OR COALESCE(p.summary,'') ILIKE ${like}) ${scope}
      UNION ALL
      SELECT 'quick' AS kind, r.id::text, COALESCE(r.question,'随手记'), COALESCE(r.reflection,r.plan), r.created_at
        FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
       WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL AND (COALESCE(r.question,'') ILIKE ${like} OR COALESCE(r.plan,'') ILIKE ${like}
          OR COALESCE(r.reflection,'') ILIKE ${like} OR COALESCE(r.failure_note,'') ILIKE ${like}) ${scope}
      UNION ALL
      SELECT 'cobuild' AS kind, c.id::text, c.title, c.body, c.created_at
        FROM v2_cobuild_posts c WHERE c.deleted_at IS NULL AND c.review_status='approved'
         AND (c.title ILIKE ${like} OR COALESCE(c.body,'') ILIKE ${like})
      UNION ALL
      SELECT 'showcase' AS kind, s.id::text, s.title, COALESCE(s.summary, LEFT(COALESCE(s.content,''),200)), s.created_at
        FROM showcases s
       WHERE s.deleted_at IS NULL ${showcaseScope}
         AND (s.title ILIKE ${like} OR COALESCE(s.summary,'') ILIKE ${like})
      UNION ALL
      SELECT 'activity' AS kind, a.id::text, a.work_title, a.description, a.created_at
        FROM activity_submissions a
       WHERE a.deleted_at IS NULL ${activityScope}
         AND (a.work_title ILIKE ${like} OR COALESCE(a.description,'') ILIKE ${like})
      UNION ALL
      SELECT 'user' AS kind, u.id::text, u.name, CONCAT_WS(' / ', COALESCE(u.class_name,''), COALESCE(u.grade,'')), u.created_at
        FROM users u
       WHERE u.deleted_at IS NULL ${userScope}
         AND (u.name ILIKE ${like} OR COALESCE(u.class_name,'') ILIKE ${like})
      ORDER BY created_at DESC LIMIT 40
    `);
    return { items: rows };
  }

  async markNoticesRead(actor: AuthUser, body: Row) {
    const ids = Array.isArray(body.ids)
      ? body.ids.map((x) => str(x, 64)).filter((id) => isUuid(id)).slice(0, 100)
      : [];
    if (ids.length) {
      await this.exec(Prisma.sql`
        UPDATE v2_notifications SET is_read=true
         WHERE user_id=${actor.id}::uuid
           AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      `);
    } else if (!Array.isArray(body.ids)) {
      // 只有「没传 ids」才代表全部已读；传了空数组 / 全非法 id 不应误清所有通知。
      await this.exec(Prisma.sql`UPDATE v2_notifications SET is_read=true WHERE user_id=${actor.id}::uuid`);
    }
    return { updated: true };
  }

  async listFeed(actor: AuthUser, q: Q) {
    const scope = actor.role === "student"
      ? Prisma.sql`WHERE actor_id=${actor.id}::uuid`
      : Prisma.empty;
    return {
      items: await this.rows(Prisma.sql`
        SELECT id::text, actor_name, module, action, title, target_type, target_id::text, created_at
          FROM v2_activity_feed ${scope}
         ORDER BY created_at DESC LIMIT ${clamp(q.limit, 1, 100, 20)}
      `),
    };
  }

  // ---------------------------------------------------------------- 课题档案

  async listProjects(actor: AuthUser, q: Q) {
    const scope = this.scope(actor);
    const kw = str(q.keyword, 60);
    const like = `%${kw.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const tag = str(q.tag, 32);
    const status = str(q.status, 16);
    const sort = str(q.sort, 20);
    const order: Prisma.Sql =
      sort === "progress" ? Prisma.sql`p.progress DESC, p.updated_at DESC`
      : sort === "oldest" ? Prisma.sql`p.created_at ASC`
      : sort === "title" ? Prisma.sql`p.title ASC`
      : Prisma.sql`p.updated_at DESC`;
    const rows = await this.rows(Prisma.sql`
      SELECT p.id::text, p.title, p.summary, p.class_name, p.school_year, p.status,
             p.source, p.progress, p.cover_color, p.tags, p.keywords,
             p.started_on, p.ended_on, p.view_count, p.created_at, p.updated_at,
             u.name AS owner_name, ad.name AS advisor_name,
             (SELECT count(*) FROM v2_experiment_records r WHERE r.project_id=p.id AND r.deleted_at IS NULL)::int AS record_count,
             (SELECT count(*) FROM v2_project_members m WHERE m.project_id=p.id)::int AS member_count,
             (SELECT count(*) FROM v2_project_milestones ms WHERE ms.project_id=p.id AND ms.status='done')::int AS milestone_done,
             (SELECT count(*) FROM v2_project_milestones ms WHERE ms.project_id=p.id)::int AS milestone_total
        FROM v2_projects p
        LEFT JOIN users u ON u.id=p.owner_user_id
        LEFT JOIN users ad ON ad.id=p.advisor_user_id
       WHERE p.deleted_at IS NULL ${scope}
         ${kw ? Prisma.sql`AND (p.title ILIKE ${like} OR COALESCE(p.summary,'') ILIKE ${like} OR COALESCE(p.keywords,'') ILIKE ${like})` : Prisma.empty}
         ${tag ? Prisma.sql`AND ${tag} = ANY(p.tags)` : Prisma.empty}
         ${status && status !== "all" ? Prisma.sql`AND p.status = ${status}` : Prisma.empty}
       ORDER BY ${order} LIMIT ${clamp(q.limit, 1, 200, 60)} OFFSET ${clamp(q.offset, 0, 100000, 0)}
    `);
    // total 必须是筛选后的总条数，不能是本页 rows.length——否则分页器永远只有一页。
    const [tagRows, totalRow] = await Promise.all([
      this.rows<{ tag: string; n: bigint }>(Prisma.sql`
        SELECT tag, count(*)::bigint AS n FROM v2_project_tags GROUP BY tag ORDER BY n DESC, tag LIMIT 30
      `),
      this.rows<{ n: bigint }>(Prisma.sql`
        SELECT count(*)::bigint AS n FROM v2_projects p
         WHERE p.deleted_at IS NULL ${scope}
           ${kw ? Prisma.sql`AND (p.title ILIKE ${like} OR COALESCE(p.summary,'') ILIKE ${like} OR COALESCE(p.keywords,'') ILIKE ${like})` : Prisma.empty}
           ${tag ? Prisma.sql`AND ${tag} = ANY(p.tags)` : Prisma.empty}
           ${status && status !== "all" ? Prisma.sql`AND p.status = ${status}` : Prisma.empty}
      `),
    ]);
    const board: Record<string, Row[]> = { active: [], archived: [], closed: [] };
    for (const r of rows) {
      const k = String(r.status ?? "active");
      if (board[k]) board[k].push(r);
    }
    return {
      items: rows,
      board,
      tags: tagRows.map((t) => ({ tag: t.tag, count: Number(t.n) })),
      total: Number(totalRow[0]?.n ?? 0),
    };
  }

  async patchProject(actor: AuthUser, id: string, body: Row) {
    await this.assertProjectOwner(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    const sets: Prisma.Sql[] = [];
    if (body.progress !== undefined) sets.push(Prisma.sql`progress=${clamp(body.progress, 0, 100, 0)}`);
    if (body.cover_color !== undefined) sets.push(Prisma.sql`cover_color=${str(body.cover_color, 16) || "blue"}`);
    if (body.keywords !== undefined) sets.push(Prisma.sql`keywords=${str(body.keywords, 500)}`);
    if (body.started_on !== undefined) sets.push(Prisma.sql`started_on=${body.started_on ? Prisma.sql`${str(body.started_on, 10)}::date` : Prisma.sql`NULL`}`);
    if (body.ended_on !== undefined) sets.push(Prisma.sql`ended_on=${body.ended_on ? Prisma.sql`${str(body.ended_on, 10)}::date` : Prisma.sql`NULL`}`);
    if (body.status !== undefined) sets.push(Prisma.sql`status=${str(body.status, 16) || "active"}`);
    if (sets.length === 0) return { updated: false };
    await this.exec(Prisma.sql`UPDATE v2_projects SET ${Prisma.join(sets, ", ")}, updated_at=now() WHERE id=${id}::uuid`);
    await this.feed(actor, "projects", "patch", `更新课题「${str(body.title, 60) || "档案"}」`, "project", id);
    return { updated: true };
  }

  private async assertProjectOwner(actor: AuthUser, id: string) {
    const [row] = await this.rows<{ owner_user_id: string; title: string }>(Prisma.sql`
      SELECT owner_user_id::text, title FROM v2_projects WHERE id=${id}::uuid AND deleted_at IS NULL
    `);
    if (!row) throw Errors.notFound("课题不存在");
    if (actor.role === "student" && row.owner_user_id !== actor.id) throw Errors.forbidden();
    return row;
  }

  async setTags(actor: AuthUser, id: string, body: Row) {
    await this.assertProjectOwner(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    const raw = Array.isArray(body.tags) ? (body.tags as unknown[]) : [];
    const tags = [...new Set(raw.map((t) => str(t, 32)).filter(Boolean))].slice(0, 12);
    // 删标签 + 逐条插 + 更新主表必须原子：以前中途任一语句失败，
    // 会出现关联表空了但主表 tags 还是旧值（或反过来）的不一致状态。
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`DELETE FROM v2_project_tags WHERE project_id=${id}::uuid`);
      if (tags.length) {
        const values = tags.map(
          (tag) => Prisma.sql`(${id}::uuid, ${tag}, ${TAG_COLORS[tag.length % TAG_COLORS.length]})`,
        );
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO v2_project_tags (project_id, tag, color) VALUES ${Prisma.join(values, ", ")}
          ON CONFLICT (project_id, tag) DO NOTHING
        `);
      }
      await tx.$executeRaw(Prisma.sql`UPDATE v2_projects SET tags=${tags}::text[], updated_at=now() WHERE id=${id}::uuid`);
    });
    return { tags };
  }

  async milestones(actor: AuthUser, id: string) {
    await this.assertProjectOwner(actor, id);
    return {
      items: await this.rows(Prisma.sql`
        SELECT id::text, title, detail, due_date, status, sort_no, created_at
          FROM v2_project_milestones WHERE project_id=${id}::uuid ORDER BY sort_no, created_at
      `),
    };
  }

  async createMilestone(actor: AuthUser, id: string, body: Row) {
    await this.assertProjectOwner(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    const title = str(body.title, 160);
    if (!title) throw Errors.validation("请填写里程碑名称");
    const status = ["todo", "doing", "done"].includes(String(body.status)) ? String(body.status) : "todo";
    const [row] = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_project_milestones (project_id, title, detail, due_date, status, sort_no, created_by)
      VALUES (${id}::uuid, ${title}, ${str(body.detail, 2000) || null},
              ${body.due_date ? Prisma.sql`${str(body.due_date, 10)}::date` : Prisma.sql`NULL`},
              ${status}, ${clamp(body.sort_no, 0, 999, 0)}, ${actor.id}::uuid)
      RETURNING id::text
    `);
    await this.feed(actor, "projects", "milestone", `新增里程碑「${title}」`, "project", id);
    return { id: row?.id };
  }

  async patchMilestone(actor: AuthUser, id: string, mid: string, body: Row) {
    await this.assertProjectOwner(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    const sets: Prisma.Sql[] = [];
    if (body.title !== undefined) sets.push(Prisma.sql`title=${str(body.title, 160)}`);
    if (body.detail !== undefined) sets.push(Prisma.sql`detail=${str(body.detail, 2000)}`);
    if (body.status !== undefined) sets.push(Prisma.sql`status=${["todo", "doing", "done"].includes(String(body.status)) ? String(body.status) : "todo"}`);
    if (body.due_date !== undefined) sets.push(Prisma.sql`due_date=${body.due_date ? Prisma.sql`${str(body.due_date, 10)}::date` : Prisma.sql`NULL`}`);
    if (sets.length === 0) return { updated: false };
    await this.exec(Prisma.sql`
      UPDATE v2_project_milestones SET ${Prisma.join(sets, ", ")}, updated_at=now()
       WHERE id=${mid}::uuid AND project_id=${id}::uuid
    `);
    return { updated: true };
  }

  async deleteMilestone(actor: AuthUser, id: string, mid: string) {
    await this.assertProjectOwner(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    await this.exec(Prisma.sql`DELETE FROM v2_project_milestones WHERE id=${mid}::uuid AND project_id=${id}::uuid`);
    return { deleted: true };
  }

  async duplicateProject(actor: AuthUser, id: string) {
    const row = await this.assertProjectOwner(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    // 复制涉及项目、成员、标签三张表，必须同事务，否则失败会留下没有成员的空壳课题。
    const nid = await this.prisma.$transaction(async (tx) => {
      const [created] = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        INSERT INTO v2_projects (title, owner_user_id, advisor_user_id, class_name, school_year, source, summary, keywords, cover_color)
        SELECT title || '（副本）', owner_user_id, advisor_user_id, class_name, school_year, source, summary, keywords, cover_color
          FROM v2_projects WHERE id=${id}::uuid
        RETURNING id::text
      `);
      const newId = created?.id;
      if (!newId) throw Errors.internal("复制课题失败");
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO v2_project_members (project_id, user_id, role_in_project)
        SELECT ${newId}::uuid, user_id, role_in_project FROM v2_project_members WHERE project_id=${id}::uuid
        ON CONFLICT DO NOTHING
      `);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO v2_project_tags (project_id, tag, color)
        SELECT ${newId}::uuid, tag, color FROM v2_project_tags WHERE project_id=${id}::uuid
        ON CONFLICT DO NOTHING
      `);
      return newId;
    });
    await this.feed(actor, "projects", "duplicate", `复制课题「${row.title}」`, "project", nid);
    return { id: nid };
  }

  async exportProject(actor: AuthUser, id: string) {
    const p = await this.assertProjectOwner(actor, id);
    const records = await this.rows(Prisma.sql`
      SELECT version_no, question, hypothesis, plan, failure_note, iteration_note, reflection, happened_at
        FROM v2_experiment_records WHERE project_id=${id}::uuid AND deleted_at IS NULL ORDER BY version_no
    `);
    const ms = await this.rows(Prisma.sql`
      SELECT title, status, due_date FROM v2_project_milestones WHERE project_id=${id}::uuid ORDER BY sort_no
    `);
    const lines = [
      `# ${p.title}`, "",
      "## 里程碑", ...ms.map((m) => `- [${m.status === "done" ? "x" : " "}] ${m.title}${m.due_date ? `（${String(m.due_date).slice(0, 10)}）` : ""}`),
      "", "## 实验档案",
    ];
    for (const r of records) {
      lines.push("", `### 第 ${r.version_no} 版${r.happened_at ? ` · ${String(r.happened_at).slice(0, 10)}` : ""}`);
      const pairs: [string, unknown][] = [
        ["研究问题", r.question], ["假设", r.hypothesis], ["方案", r.plan],
        ["失败记录", r.failure_note], ["迭代说明", r.iteration_note], ["反思", r.reflection],
      ];
      for (const [k, v] of pairs) if (v) lines.push(`**${k}**：${String(v)}`, "");
    }
    return { title: p.title, markdown: lines.join("\n") };
  }

  // ---------------------------------------------------------------- 通用评论 / 点赞

  async comments(actor: AuthUser, q: Q) {
    const targetType = str(q.target_type, 24);
    const targetId = str(q.target_id, 64);
    if (!targetType || !targetId) return { items: [] };
    requireUuid(targetId, "评论对象");
    const rows = await this.rows(Prisma.sql`
      SELECT c.id::text, c.body, c.author_id::text, c.author_name, c.parent_id::text, c.created_at
        FROM v2_comments c
       WHERE c.target_type=${targetType} AND c.target_id=${targetId}::uuid AND c.deleted_at IS NULL
       ORDER BY c.created_at ASC LIMIT 200
    `);
    return { items: rows, mine_id: actor.id };
  }

  async addComment(actor: AuthUser, body: Row) {
    const targetType = str(body.target_type, 24);
    const targetId = str(body.target_id, 64);
    const text = str(body.body, 2000);
    if (!["cobuild", "record", "project"].includes(targetType) || !text) {
      throw Errors.validation("评论内容不能为空");
    }
    requireUuid(targetId, "评论对象");
    const parentId = body.parent_id ? requireUuid(str(body.parent_id, 64), "父评论") : null;
    const [row] = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_comments (target_type, target_id, author_id, author_name, body, parent_id)
      VALUES (${targetType}, ${targetId}::uuid, ${actor.id}::uuid, ${actor.name}, ${text},
              ${parentId ? Prisma.sql`${parentId}::uuid` : Prisma.sql`NULL`})
      RETURNING id::text
    `);
    if (targetType === "cobuild") {
      await this.exec(Prisma.sql`UPDATE v2_cobuild_posts SET comments_count=comments_count+1, updated_at=now() WHERE id=${targetId}::uuid`);
    }
    await this.feed(actor, targetType === "cobuild" ? "cobuild" : "projects", "comment", "发表了一条评论", targetType, targetId);
    return { id: row?.id };
  }

  async deleteComment(actor: AuthUser, id: string) {
    const [row] = await this.rows<{ author_id: string; target_type: string; target_id: string }>(Prisma.sql`
      SELECT author_id::text, target_type, target_id::text FROM v2_comments WHERE id=${id}::uuid
    `);
    if (!row) throw Errors.notFound("评论不存在");
    if (row.author_id !== actor.id && actor.role === "student") throw Errors.forbidden();
    await this.exec(Prisma.sql`UPDATE v2_comments SET deleted_at=now() WHERE id=${id}::uuid`);
    if (row.target_type === "cobuild") {
      await this.exec(Prisma.sql`UPDATE v2_cobuild_posts SET comments_count=GREATEST(comments_count-1,0) WHERE id=${row.target_id}::uuid`);
    }
    return { deleted: true };
  }

  async toggleReaction(actor: AuthUser, body: Row) {
    const targetType = str(body.target_type, 24);
    const targetId = str(body.target_id, 64);
    if (!["cobuild", "record", "project"].includes(targetType)) {
      throw Errors.validation("不支持的点赞对象");
    }
    requireUuid(targetId, "点赞对象");
    // 原来「先 SELECT 再 INSERT/DELETE」在并发双击下会两条都走到插入分支，
    // ON CONFLICT DO NOTHING 之后仍无条件 likes_count+1，计数越点越高。
    // 改成单条原子语句：由 RETURNING / 删除行数决定计数是否变化。
    return this.prisma.$transaction(async (tx) => {
      const removed = await tx.$executeRaw(Prisma.sql`
        DELETE FROM v2_reactions
         WHERE target_type=${targetType} AND target_id=${targetId}::uuid
           AND user_id=${actor.id}::uuid AND kind='like'
      `);
      if (removed > 0) {
        if (targetType === "cobuild") {
          await tx.$executeRaw(Prisma.sql`UPDATE v2_cobuild_posts SET likes_count=GREATEST(likes_count-1,0) WHERE id=${targetId}::uuid`);
        }
        return { liked: false };
      }
      const added = await tx.$queryRaw<{ n: number }[]>(Prisma.sql`
        INSERT INTO v2_reactions (target_type, target_id, user_id, kind)
        VALUES (${targetType}, ${targetId}::uuid, ${actor.id}::uuid, 'like')
        ON CONFLICT DO NOTHING RETURNING 1 AS n
      `);
      if (added.length > 0 && targetType === "cobuild") {
        await tx.$executeRaw(Prisma.sql`UPDATE v2_cobuild_posts SET likes_count=likes_count+1 WHERE id=${targetId}::uuid`);
      }
      return { liked: true };
    });
  }

  // ---------------------------------------------------------------- 随手记

  async quickTimeline(actor: AuthUser, q: Q) {
    const kw = str(q.keyword, 60);
    const like = `%${kw.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const month = str(q.month, 7);
    const tag = str(q.tag, 32);
    const scope = this.scope(actor, "p");
    const rows = await this.rows(Prisma.sql`
      SELECT r.id::text, r.project_id::text, r.version_no, r.question, r.hypothesis, r.plan,
             r.failure_note, r.iteration_note, r.reflection, r.happened_at, r.created_at,
             r.tags, r.mood, r.location, p.title AS project_title
        FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
       WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL AND (COALESCE(r.is_quick,false)=true OR p.source='quick') ${scope}
         ${kw ? Prisma.sql`AND (COALESCE(r.question,'') ILIKE ${like} OR COALESCE(r.plan,'') ILIKE ${like} OR COALESCE(r.reflection,'') ILIKE ${like})` : Prisma.empty}
         ${month ? Prisma.sql`AND to_char(COALESCE(r.happened_at, r.created_at::date),'YYYY-MM')=${month}` : Prisma.empty}
         ${tag ? Prisma.sql`AND ${tag} = ANY(r.tags)` : Prisma.empty}
       ORDER BY COALESCE(r.happened_at, r.created_at::date) DESC, r.created_at DESC
       LIMIT ${clamp(q.limit, 1, 200, 100)}
    `);
    const groups: Record<string, Row[]> = {};
    for (const r of rows) {
      const key = String(r.happened_at ?? r.created_at).slice(0, 7);
      (groups[key] ??= []).push(r);
    }
    return { items: rows, groups };
  }

  async quickStats(actor: AuthUser) {
    const scope = this.scope(actor, "p");
    // 数据库 to_char(created_at,'YYYY-MM-DD') 走的是服务器本地时区，
    // 而 Node 的 toISOString() 是 UTC，跨零点时会把「今天已记录」算成没有。
    const today = localDay();
    const [row] = await this.rows<{ total: bigint; this_month: bigint; tagged: bigint }>(Prisma.sql`
      SELECT count(*)::bigint AS total,
             count(*) FILTER (WHERE to_char(r.created_at,'YYYY-MM')=to_char(now(),'YYYY-MM'))::bigint AS this_month,
             count(*) FILTER (WHERE cardinality(r.tags)>0)::bigint AS tagged
        FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
       WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL AND (COALESCE(r.is_quick,false)=true OR p.source='quick') ${scope}
    `);
    const days = await this.rows<{ d: string }>(Prisma.sql`
      SELECT DISTINCT to_char(r.created_at,'YYYY-MM-DD') AS d
        FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
       WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL AND (COALESCE(r.is_quick,false)=true OR p.source='quick') ${scope}
       ORDER BY d DESC LIMIT 120
    `);
    let streak = 0;
    const cursor = new Date();
    // 今天还没写也允许从昨天开始算连续，符合「连续记录」的直觉。
    const startOffset = days.some((d) => d.d === today) ? 0 : 1;
    const seen = new Set(days.map((d) => d.d));
    for (let i = startOffset; i < 400; i += 1) {
      cursor.setTime(Date.now() - i * 86_400_000);
      if (!seen.has(localDay(cursor))) break;
      streak += 1;
    }
    return { total: Number(row?.total ?? 0), this_month: Number(row?.this_month ?? 0), tagged: Number(row?.tagged ?? 0), streak };
  }

  async patchQuick(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'record', id);
    const [owner] = await this.rows(Prisma.sql`
      SELECT p.owner_user_id::text AS owner FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id WHERE r.id=${id}::uuid
    `);
    if (!owner) throw Errors.notFound("随手记不存在");
    if (actor.role === "student" && String((owner as Row).owner) !== actor.id) throw Errors.forbidden();
    const sets: Prisma.Sql[] = [];
    if (body.tags !== undefined) {
      const tags = [...new Set((Array.isArray(body.tags) ? body.tags : []).map((t) => str(t, 32)).filter(Boolean))].slice(0, 12);
      sets.push(Prisma.sql`tags=${tags}::text[]`);
    }
    if (body.mood !== undefined) sets.push(Prisma.sql`mood=${str(body.mood, 16) || null}`);
    if (body.location !== undefined) sets.push(Prisma.sql`location=${str(body.location, 120) || null}`);
    if (body.reflection !== undefined) sets.push(Prisma.sql`reflection=${str(body.reflection, 4000)}`);
    if (sets.length === 0) return { updated: false };
    await this.exec(Prisma.sql`UPDATE v2_experiment_records SET ${Prisma.join(sets, ", ")}, updated_at=now() WHERE id=${id}::uuid`);
    return { updated: true };
  }

  /** 随手记一键升级为正式课题：保留原记录，另建课题并把记录挂过去。 */
  async promoteQuick(actor: AuthUser, id: string, body: Row) {
    requireUuid(id, "随手记");
    await assertYearWritable(this.yearGuard, currentSchoolYear());
    const [rec] = await this.rows<{
      question: string | null; plan: string | null; project_id: string; owner_user_id: string;
    }>(Prisma.sql`
      SELECT r.question, r.plan, r.project_id::text, p.owner_user_id::text
        FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
       WHERE r.id=${id}::uuid AND r.deleted_at IS NULL
    `);
    if (!rec) throw Errors.notFound("随手记不存在");
    // 学生只能升级自己的随手记：以前只校验「记录存在」，
    // 任何学生传别人的 id 都能把那条记录改挂到自己新建的课题下。
    if (actor.role === "student" && rec.owner_user_id !== actor.id) throw Errors.forbidden();
    const title = str(body.title, 160) || str(rec.question, 80) || "由随手记转入的课题";
    // 新建课题 + 建成员 + 迁移记录必须原子，否则会出现「记录已迁走但课题没建成」的丢失。
    const newId = await this.prisma.$transaction(async (tx) => {
      const [p] = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        INSERT INTO v2_projects (title, owner_user_id, class_name, school_year, source, summary)
        VALUES (${title}, ${actor.id}::uuid, ${null}, ${currentSchoolYear()}, 'quick', ${str(rec.plan, 2000) || null})
        RETURNING id::text
      `);
      if (!p?.id) throw Errors.internal("升级课题失败");
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO v2_project_members (project_id, user_id, role_in_project)
        VALUES (${p.id}::uuid, ${actor.id}::uuid, 'owner') ON CONFLICT DO NOTHING
      `);
      // 记录整体迁到新课题，避免仍挂在 source='quick' 的归集课题下被继续当成随手记
      await tx.$executeRaw(Prisma.sql`
        UPDATE v2_experiment_records SET is_quick=false, project_id=${p.id}::uuid, updated_at=now()
         WHERE id=${id}::uuid
      `);
      return p.id;
    });
    await this.feed(actor, "quick", "promote", `随手记升级为课题「${title}」`, "project", newId);
    return { id: newId, title };
  }

  // ---------------------------------------------------------------- 班级共建

  /**
   * 班级共建列表。
   *
   * 教师只看得到两拨内容：自己带的班 + 自己发的。
   *
   * 以前不按角色区分，等于全校共建对任何教师全量可见 ——
   * 而共建里常常带着别班的现场照片、进度与复盘，属于越权。
   *
   * 老师自己发的那些为什么留着：老师发帖时 class_name 取的是教研组
   * （teachers 那格存的是教研组，不是班），自动补班级在多班场景下没有意义，
   * 所以改成「按作者兜底」——他能看见自己发的，但别班发的看不见。
   */
  async cobuildList(actor: AuthUser, q: Q) {
    const kw = str(q.keyword, 60);
    const like = `%${kw.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const cls = str(q.class_name, 64);
    const type = str(q.post_type, 24);
    const status = str(q.status, 16);
    const sort = str(q.sort, 16);
    const mine = q.mine === "1";
    const order: Prisma.Sql = sort === "hot" ? Prisma.sql`c.likes_count DESC, c.comments_count DESC, c.created_at DESC`
      : Prisma.sql`c.is_pinned DESC, c.created_at DESC`;
    const teacherScope = await this.teacherCobuildScope(actor);
    const rows = await this.rows(Prisma.sql`
      SELECT c.id::text, c.post_type, c.class_name, c.title, c.body, c.attachments,
             c.author_id::text, c.display_name, c.review_status, c.reject_note,
             c.is_pinned, c.is_featured, c.likes_count, c.comments_count, c.created_at,
             EXISTS (SELECT 1 FROM v2_reactions v WHERE v.target_type='cobuild' AND v.target_id=c.id AND v.user_id=${actor.id}::uuid) AS liked
        FROM v2_cobuild_posts c
       WHERE c.deleted_at IS NULL
         ${actor.role === "student" ? Prisma.sql`AND (c.review_status='approved' OR c.author_id=${actor.id}::uuid)` : Prisma.empty}
         ${teacherScope}
         ${kw ? Prisma.sql`AND (c.title ILIKE ${like} OR COALESCE(c.body,'') ILIKE ${like})` : Prisma.empty}
         ${cls ? Prisma.sql`AND c.class_name=${cls}` : Prisma.empty}
         ${type ? Prisma.sql`AND c.post_type=${type}` : Prisma.empty}
         ${status && status !== "all" ? Prisma.sql`AND c.review_status=${status}` : Prisma.empty}
         ${mine ? Prisma.sql`AND c.author_id=${actor.id}::uuid` : Prisma.empty}
       ORDER BY ${order} LIMIT ${clamp(q.limit, 1, 200, 60)}
    `);
    return { items: rows };
  }

  /**
   * 教师的共建可见范围：自己带的班 + 自己发的。
   * 管理员与学生不受这一层限制（管理员看全校，学生看已审核与自己发的）。
   */
  private async teacherCobuildScope(actor: AuthUser): Promise<Prisma.Sql> {
    if (actor.role !== "teacher") return Prisma.empty;
    const names = await this.classes.teacherClassNames(actor.id);
    if (!names.length) {
      // 一个班都不带 → 只能看自己发的。
      return Prisma.sql`AND c.author_id=${actor.id}::uuid`;
    }
    return Prisma.sql`AND (c.class_name IN (${Prisma.join(names.map((n) => Prisma.sql`${n}`), ", ")}) OR c.author_id=${actor.id}::uuid)`;
  }

  async cobuildFlag(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'cobuild', id);
    if (actor.role === "student") throw Errors.forbidden();
    const sets: Prisma.Sql[] = [];
    if (body.is_pinned !== undefined) sets.push(Prisma.sql`is_pinned=${Boolean(body.is_pinned)}`);
    if (body.is_featured !== undefined) sets.push(Prisma.sql`is_featured=${Boolean(body.is_featured)}`);
    if (sets.length === 0) return { updated: false };
    await this.exec(Prisma.sql`UPDATE v2_cobuild_posts SET ${Prisma.join(sets, ", ")}, updated_at=now() WHERE id=${id}::uuid`);
    return { updated: true };
  }

  async cobuildBatchReview(actor: AuthUser, body: Row) {
    if (actor.role === "student") throw Errors.forbidden();
    const ids = (Array.isArray(body.ids) ? (body.ids as unknown[]) : [])
      .map((x) => str(x, 64))
      .filter((x): x is string => isUuid(x))
      .slice(0, 50);
    if (!ids.length) throw Errors.validation("请选择要审核的内容");
    for (const cid of ids) await assertEntityYearWritable(this.yearGuard, 'cobuild', cid);
    const action = body.action === "reject" ? "rejected" : "approved";
    const note = str(body.note, 500);
    // 单条 SQL 批量更新 + 一次取回作者：以前是 N 次 UPDATE + N 次 SELECT。
    const posts = await this.rows<{ id: string; author_id: string; title: string }>(Prisma.sql`
      UPDATE v2_cobuild_posts SET review_status=${action},
             reject_note=${action === "rejected" ? note || null : null},
             reviewed_by=${actor.id}::uuid, reviewed_at=now(), updated_at=now()
       WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) AND deleted_at IS NULL
      RETURNING id::text, author_id::text, title
    `);
    for (const post of posts) {
      await this.notify(
        post.author_id,
        action === "approved" ? "共建内容已通过" : "共建内容需修改",
        `${post.title}${note ? ` · ${note}` : ""}`,
        "cobuild",
      );
    }
    // 待办通知闭环：审核完管理员铃铛里的「待审共建」必须消失（与预约 / 自主实验同机制）。
    if (posts.length) {
      await this.prisma.notification.updateMany({
        where: {
          resourceType: "cobuild",
          resourceId: { in: posts.map((x) => x.id) },
          event: "cobuild_pending",
          resolvedAt: null,
        },
        data: { resolvedAt: new Date(), readAt: new Date() },
      }).catch(() => undefined);
    }
    await this.feed(actor, "cobuild", "review", `批量${action === "approved" ? "通过" : "驳回"} ${posts.length} 条共建内容`);
    return { updated: posts.length };
  }

  // ---------------------------------------------------------------- 量表统计

  async scaleTemplates() {
    return {
      items: await this.rows(Prisma.sql`
        SELECT id::text, instrument, name, description, dimensions, max_score, status,
               created_by::text, created_at
          FROM v2_scale_templates ORDER BY status, name
      `),
    };
  }

  async createScaleTemplate(actor: AuthUser, body: Row) {
    if (actor.role === "student") throw Errors.forbidden();
    const instrument = str(body.instrument, 64);
    const name = str(body.name, 120);
    const dims = json<unknown[]>(body.dimensions, []);
    if (!instrument || !name || dims.length === 0) throw Errors.validation("量表编号、名称与维度不能为空");
    await this.exec(Prisma.sql`
      INSERT INTO v2_scale_templates (instrument, name, description, dimensions, max_score, created_by)
      VALUES (${instrument}, ${name}, ${str(body.description, 1000) || null}, ${JSON.stringify(dims)}::jsonb,
              ${clamp(body.max_score, 1, 10000, 100)}, ${actor.id}::uuid)
      ON CONFLICT (instrument) DO UPDATE SET name=EXCLUDED.name, dimensions=EXCLUDED.dimensions,
        description=EXCLUDED.description, max_score=EXCLUDED.max_score,
        created_by=EXCLUDED.created_by, updated_at=now()
    `);
    await this.feed(actor, "data", "template", `新增量表模板「${name}」`);
    return { created: true };
  }

  async scaleBatch(actor: AuthUser, body: Row) {
    if (actor.role === "student") throw Errors.forbidden();
    const items = (Array.isArray(body.items) ? (body.items as Row[]) : []).slice(0, 200);
    const year = str(body.school_year, 16) || currentSchoolYear();
    await assertYearWritable(this.yearGuard, year);
    let n = 0;
    let skipped = 0;
    for (const it of items) {
      const sid = str(it.student_id, 64);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)) {
        skipped += 1;
        continue;
      }
      const scores = json<Record<string, number>>(it.dimension_scores, {});
      const total = Object.values(scores).reduce((a, b) => a + num(b), 0);
      n += await this.exec(Prisma.sql`
        INSERT INTO v2_scale_results
          (student_id, school_year, round, instrument, dimension_scores, raw_total, administered_by, administered_at, note, class_name, batch_no)
        VALUES (${sid}::uuid, ${year}, ${str(it.round, 8) === "post" ? "post" : "pre"},
                ${str(it.instrument, 64)}, ${JSON.stringify(scores)}::jsonb, ${total}, ${actor.id}::uuid,
                now()::date, ${str(it.note, 500) || null}, ${str(it.class_name, 64) || null}, ${str(it.batch_no, 32) || null})
      `);
    }
    await this.feed(actor, "data", "batch", `批量录入 ${n} 条量表数据`);
    return { inserted: n, skipped };
  }

  /** 量表含学生个人测评数据，学生账号一律不可读取全校统计。 */
  private assertScaleReader(actor: AuthUser) {
    if (actor.role === "student") throw Errors.forbidden("量表统计仅对教师与管理员开放");
  }

  async scaleAnalytics(actor: AuthUser, q: Q) {
    this.assertScaleReader(actor);
    const year = str(q.school_year, 16) || currentSchoolYear();
    const instrument = str(q.instrument, 64);
    const rows = await this.rows<{
      student_id: string; round: string; instrument: string; dimension_scores: Row;
      raw_total: number; class_name: string | null; administered_at: string;
    }>(Prisma.sql`
      SELECT student_id::text, round, instrument, dimension_scores, raw_total, class_name, administered_at
        FROM v2_scale_results WHERE school_year=${year}
         ${instrument ? Prisma.sql`AND instrument=${instrument}` : Prisma.empty}
       ORDER BY administered_at DESC LIMIT 1000
    `);
    const dimAgg: Record<string, { pre: number[]; post: number[] }> = {};
    const classAgg: Record<string, { pre: number[]; post: number[] }> = {};
    for (const r of rows) {
      const scores = json<Record<string, number>>(r.dimension_scores, {});
      for (const [k, v] of Object.entries(scores)) {
        (dimAgg[k] ??= { pre: [], post: [] })[r.round === "post" ? "post" : "pre"].push(num(v));
      }
      const cls = r.class_name || "未分班";
      (classAgg[cls] ??= { pre: [], post: [] })[r.round === "post" ? "post" : "pre"].push(num(r.raw_total));
    }
    const avg = (a: number[]) => (a.length ? Number((a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)) : 0);
    return {
      school_year: year,
      sample_count: rows.length,
      dimensions: Object.entries(dimAgg).map(([key, v]) => ({
        key, pre: avg(v.pre), post: avg(v.post), gain: Number((avg(v.post) - avg(v.pre)).toFixed(2)),
        pre_n: v.pre.length, post_n: v.post.length,
      })),
      classes: Object.entries(classAgg).map(([name, v]) => ({
        name, pre: avg(v.pre), post: avg(v.post), gain: Number((avg(v.post) - avg(v.pre)).toFixed(2)), n: v.pre.length + v.post.length,
      })),
      // 以前把分布写死成 0~110 分的 11 个桶，量表满分可配到 10000，
      // 高分样本会被全部丢掉。改为按本批样本实际最大值自适应分成 10 桶。
      distribution: (() => {
        const max = Math.max(10, ...rows.map((r) => num(r.raw_total)));
        const step = Math.ceil(max / 10);
        return Array.from({ length: 10 }, (_, i) => ({
          bucket: `${i * step}-${(i + 1) * step}`,
          count: rows.filter((r) => {
            const v = num(r.raw_total);
            return v >= i * step && (i === 9 ? v <= (i + 1) * step : v < (i + 1) * step);
          }).length,
        }));
      })(),
    };
  }

  async scaleExport(actor: AuthUser, q: Q): Promise<string> {
    this.assertScaleReader(actor);
    const year = str(q.school_year, 16) || currentSchoolYear();
    const rows = await this.rows(Prisma.sql`
      SELECT s.student_id::text, u.name, s.class_name, s.round, s.instrument, s.raw_total,
             s.dimension_scores, s.administered_at, s.note
        FROM v2_scale_results s LEFT JOIN users u ON u.id=s.student_id
       WHERE s.school_year=${year} ORDER BY s.administered_at DESC LIMIT 2000
    `);
    const head = ["学号/账号", "姓名", "班级", "轮次", "量表", "总分", "维度得分", "测评日期", "备注"];
    const body = rows.map((r) => [
      r.student_id, r.name, r.class_name, r.round === "post" ? "后测" : "前测",
      r.instrument, r.raw_total, JSON.stringify(r.dimension_scores),
      String(r.administered_at ?? "").slice(0, 10), r.note,
    ]);
    return csvDocument(head, body);
  }

  async patchStat(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'stat', id);
    if (actor.role === "student") throw Errors.forbidden();
    const sets: Prisma.Sql[] = [];
    for (const k of ["experiment_count", "student_participation_count", "exhibition_count"]) {
      if (body[k] !== undefined) sets.push(Prisma.sql`${Prisma.raw(k)}=${clamp(body[k], 0, 100000, 0)}`);
    }
    if (body.note !== undefined) sets.push(Prisma.sql`note=${str(body.note, 1000)}`);
    if (sets.length === 0) return { updated: false };
    await this.exec(Prisma.sql`UPDATE v2_activity_stats SET ${Prisma.join(sets, ", ")}, updated_at=now() WHERE id=${id}::uuid`);
    return { updated: true };
  }

  async deleteStat(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'stat', id);
    if (actor.role !== "admin") throw Errors.forbidden();
    await this.exec(Prisma.sql`DELETE FROM v2_activity_stats WHERE id=${id}::uuid`);
    return { deleted: true };
  }

  // ---------------------------------------------------------------- 成长报告

  /**
   * 学生强制看自己；教师/管理员可指定他人，但必须是合法 UUID。
   *
   * 写入方向（saveReportSection）不能沿用「缺省即操作者自己」——
   * 那会把教师写的评语落到教师自己名下，学生的报告里永远看不到，
   * 而且教师本人还是个合法的 users.id，数据库层面不会报错，
   * 属于「静默写错地方」的缺陷。所以写操作单独要求显式指定学生。
   */
  private reportStudent(actor: AuthUser, raw: unknown): string {
    if (actor.role === "student") return actor.id;
    const v = str(raw, 64);
    return v ? requireUuid(v, "学生") : actor.id;
  }

  /** 写报告章节时用的学生解析：教师/管理员必须显式指定学生。 */
  private reportStudentForWrite(actor: AuthUser, raw: unknown): string {
    if (actor.role === "student") return actor.id;
    const v = str(raw, 64);
    if (!v) throw Errors.validation("请先选择要为其撰写报告章节的学生");
    return requireUuid(v, "学生");
  }

  async reportSections(actor: AuthUser, q: Q) {
    const studentId = this.reportStudent(actor, q.student_id);
    const year = str(q.school_year, 16) || currentSchoolYear();
    return {
      school_year: year,
      student_id: studentId,
      items: await this.rows(Prisma.sql`
        SELECT id::text, section_key, title, body, is_html, author_name, sort_no, updated_at
          FROM v2_report_sections WHERE student_id=${studentId}::uuid AND school_year=${year}
         ORDER BY sort_no, created_at
      `),
    };
  }

  async saveReportSection(actor: AuthUser, body: Row) {
    const studentId = this.reportStudentForWrite(actor, body.student_id);
    const year = str(body.school_year, 16) || currentSchoolYear();
    await assertYearWritable(this.yearGuard, year);
    const key = str(body.section_key, 32);
    const title = str(body.title, 120);
    if (!key || !title) throw Errors.validation("章节标识与标题不能为空");
    // 富文本章节先过白名单清洗再落库；纯文本章节原样存。
    // is_html 是标记位：没有它，历史纯文本章节会被当 HTML 渲染。
    const isHtml = body.is_html === true || body.is_html === "true";
    const content = isHtml
      ? cleanRichTextForStore(str(body.body, 60000), 60000)
      : str(body.body, 8000);
    await this.exec(Prisma.sql`
      INSERT INTO v2_report_sections (student_id, school_year, section_key, title, body, is_html, author_id, author_name, sort_no)
      VALUES (${studentId}::uuid, ${year}, ${key}, ${title}, ${content}, ${isHtml},
              ${actor.id}::uuid, ${actor.name}, ${clamp(body.sort_no, 0, 99, 0)})
      ON CONFLICT (student_id, school_year, section_key)
      DO UPDATE SET title=EXCLUDED.title, body=EXCLUDED.body, is_html=EXCLUDED.is_html,
                    author_id=EXCLUDED.author_id,
                    author_name=EXCLUDED.author_name, sort_no=EXCLUDED.sort_no, updated_at=now()
    `);
    await this.feed(actor, "report", "section", `撰写报告章节「${title}」`);
    return { saved: true };
  }

  async fullReport(actor: AuthUser, q: Q) {
    const studentId = this.reportStudent(actor, q.student_id);
    const year = str(q.school_year, 16) || currentSchoolYear();
    const [stu] = await this.rows<{ name: string; class_name: string | null }>(Prisma.sql`
      SELECT name, class_name FROM users WHERE id=${studentId}::uuid
    `);
    const projects = await this.rows(Prisma.sql`
      SELECT id::text, title, status, progress, tags, summary, created_at
        FROM v2_projects WHERE owner_user_id=${studentId}::uuid AND deleted_at IS NULL AND school_year=${year}
       ORDER BY created_at DESC LIMIT 50
    `);
    const records = await this.rows(Prisma.sql`
      SELECT r.id::text, r.version_no, r.happened_at, r.reflection, p.title AS project_title
        FROM v2_experiment_records r JOIN v2_projects p ON p.id=r.project_id
       WHERE p.owner_user_id=${studentId}::uuid AND r.deleted_at IS NULL
       ORDER BY r.created_at DESC LIMIT 100
    `);
    const scales = await this.rows(Prisma.sql`
      SELECT round, instrument, dimension_scores, raw_total FROM v2_scale_results
       WHERE student_id=${studentId}::uuid AND school_year=${year} ORDER BY administered_at
    `);
    const sections = await this.rows(Prisma.sql`
      SELECT section_key, title, body, is_html, author_name FROM v2_report_sections
       WHERE student_id=${studentId}::uuid AND school_year=${year} ORDER BY sort_no
    `);
    const assessments = await this.rows<{ dimension_scores: Row; assessor_role: string; round: string }>(Prisma.sql`
      SELECT a.dimension_scores, a.assessor_role, a.round
        FROM v2_assessments a JOIN v2_experiment_records r ON r.id=a.record_id
        JOIN v2_projects p ON p.id=r.project_id
       WHERE p.owner_user_id=${studentId}::uuid AND a.school_year=${year} LIMIT 300
    `);
    const dim: Record<string, Record<string, number[]>> = {};
    for (const a of assessments) {
      const scores = json<Record<string, string>>(a.dimension_scores, {});
      for (const [k, v] of Object.entries(scores)) {
        // 只接受 L1–L4，非法/空值不能当成 0 级混进平均（此前会把平均拉低）
        const m = /^L?([1-4])$/i.exec(String(v ?? "").trim());
        if (!m) continue;
        ((dim[k] ??= {})[a.assessor_role] ??= []).push(Number(m[1]));
      }
    }
    const avg = (arr: number[]) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : 0);
    // 雷达口径修正：未评用 null，不能显示成 L0（L0 不存在，会被前端当成 0 级画在中心）；
    // 维度必须带中文名，此前 label=key 会显示成 D1…D6。
    const bak = (byRole: Record<string, number[]> | undefined, role: string) => {
      const arr = byRole?.[role] ?? [];
      return arr.length ? `L${Math.max(1, Math.round(avg(arr)))}` : null;
    };
    const radar = RUBRIC_DIMENSIONS.map((d) => ({
      key: d.key,
      label: d.label,
      teacher: bak(dim[d.key], "teacher"),
      self: bak(dim[d.key], "self"),
      peer: bak(dim[d.key], "peer"),
    }));
    return {
      school_year: year,
      student: { id: studentId, name: stu?.name ?? "", class_name: stu?.class_name ?? null },
      cards: {
        projects: projects.length,
        records: records.length,
        scales: scales.length,
        sections: sections.length,
        avg_progress: projects.length
          ? Math.round(projects.reduce((a, p) => a + num(p.progress), 0) / projects.length)
          : 0,
      },
      radar,
      projects,
      timeline: records,
      scales,
      sections,
    };
  }

  async shares(actor: AuthUser, q: Q) {
    if (actor.role === "student") return this.sharesQuery(actor.id);
    const raw = str(q.student_id, 64);
    return this.sharesQuery(raw ? requireUuid(raw, "学生") : undefined);
  }

  private async sharesQuery(studentId?: string) {
    return {
      items: await this.rows(Prisma.sql`
        SELECT g.id::text, g.student_id::text, g.school_year, g.expires_at::text, g.created_at,
               g.revoked_at, g.view_count, g.note, g.last_accessed_at, u.name AS student_name,
               (g.expires_at > now() AND g.revoked_at IS NULL) AS active
          FROM v2_growth_report_shares g LEFT JOIN users u ON u.id=g.student_id
         WHERE 1=1
           ${studentId ? Prisma.sql`AND g.student_id=${studentId}::uuid` : Prisma.empty}
         ORDER BY g.created_at DESC LIMIT 50
      `),
    };
  }

  async shareAction(actor: AuthUser, id: string, body: Row) {
    requireUuid(id, "分享链接");
    const action = str(body.action, 16);
    if (!["revoke", "extend", "note"].includes(action)) {
      throw Errors.validation("未知的分享操作");
    }
    // 以前任何登录账号传别人的分享 id 都能吊销 / 续期，属于越权写。
    // 学生只能操作自己的链接，教师与管理员可管理全校。
    const [own] = await this.rows<{ student_id: string }>(Prisma.sql`
      SELECT student_id::text FROM v2_growth_report_shares WHERE id=${id}::uuid
    `);
    if (!own) throw Errors.notFound("分享链接不存在");
    if (actor.role === "student" && own.student_id !== actor.id) throw Errors.forbidden();

    if (action === "revoke") {
      await this.exec(Prisma.sql`UPDATE v2_growth_report_shares SET revoked_at=now() WHERE id=${id}::uuid`);
    } else if (action === "extend") {
      await this.exec(Prisma.sql`
        UPDATE v2_growth_report_shares SET expires_at=now()+make_interval(days => ${clamp(body.days, 1, 90, 14)})
         WHERE id=${id}::uuid
      `);
    } else {
      await this.exec(Prisma.sql`UPDATE v2_growth_report_shares SET note=${str(body.note, 200)} WHERE id=${id}::uuid`);
    }
    await this.feed(actor, "report", action, `分享链接${action === "revoke" ? "已吊销" : action === "extend" ? "已续期" : "备注已更新"}`);
    return { updated: true };
  }

  // ---------------------------------------------------------------- 记录删除（v35）

  /** 删除审计：硬删也能追溯谁、何时、删了什么；旁路失败绝不阻断删除本身。 */
  private async auditDelete(
    actor: AuthUser,
    module: string,
    id: string,
    title: string,
    mode: "soft" | "hard",
  ) {
    await this.exec(Prisma.sql`
      INSERT INTO v2_deletion_audit (actor_id, actor_name, module, resource_id, title, mode)
      VALUES (${actor.id}::uuid, ${actor.name}, ${module}, ${id}::uuid, ${str(title, 200)}, ${mode})
    `).catch(() => undefined);
  }

  /** 学生只能删自己的记录；教师 / 管理员可管理全校。 */
  private assertDeleteOwner(actor: AuthUser, ownerId: string, label: string) {
    if (actor.role === "student" && ownerId !== actor.id) {
      throw Errors.forbidden(`只能删除自己的${label}`);
    }
  }

  async deleteProject(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'project', id);
    requireUuid(id, "课题");
    const [row] = await this.rows<{ owner_user_id: string; title: string }>(Prisma.sql`
      SELECT owner_user_id::text, title FROM v2_projects WHERE id=${id}::uuid AND deleted_at IS NULL
    `);
    if (!row) throw Errors.notFound("课题不存在或已删除");
    this.assertDeleteOwner(actor, row.owner_user_id, "课题");
    await this.exec(Prisma.sql`UPDATE v2_projects SET deleted_at=now(), updated_at=now() WHERE id=${id}::uuid`);
    await this.auditDelete(actor, "projects", id, row.title, "soft");
    await this.feed(actor, "projects", "delete", `删除课题「${row.title}」`, "project", id);
    return { deleted: true };
  }

  async deleteQuick(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'quick', id);
    requireUuid(id, "随手记");
    const [row] = await this.rows<{ created_by: string; title: string }>(Prisma.sql`
      SELECT created_by::text, COALESCE(question, '随手记') AS title
        FROM v2_experiment_records WHERE id=${id}::uuid AND deleted_at IS NULL
    `);
    if (!row) throw Errors.notFound("随手记不存在或已删除");
    this.assertDeleteOwner(actor, row.created_by, "随手记");
    await this.exec(Prisma.sql`
      UPDATE v2_experiment_records SET deleted_at=now(), updated_at=now() WHERE id=${id}::uuid
    `);
    await this.auditDelete(actor, "quick", id, row.title, "soft");
    await this.feed(actor, "quick", "delete", `删除随手记「${row.title}」`);
    return { deleted: true };
  }

  async deleteCobuild(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'cobuild', id);
    requireUuid(id, "共建内容");
    const [row] = await this.rows<{ author_id: string; title: string }>(Prisma.sql`
      SELECT author_id::text, title FROM v2_cobuild_posts WHERE id=${id}::uuid AND deleted_at IS NULL
    `);
    if (!row) throw Errors.notFound("共建内容不存在或已删除");
    this.assertDeleteOwner(actor, row.author_id, "共建内容");
    await this.exec(Prisma.sql`UPDATE v2_cobuild_posts SET deleted_at=now(), updated_at=now() WHERE id=${id}::uuid`);
    await this.auditDelete(actor, "cobuild", id, row.title, "soft");
    await this.feed(actor, "cobuild", "delete", `删除共建内容「${row.title}」`);
    return { deleted: true };
  }

  /** 编辑共建：学生改完需重新审核，教师 / 管理员保持原状态。 */
  async updateCobuild(actor: AuthUser, id: string, body: Row) {
    requireUuid(id, "共建内容");
    const [row] = await this.rows<{ author_id: string }>(Prisma.sql`
      SELECT author_id::text FROM v2_cobuild_posts WHERE id=${id}::uuid AND deleted_at IS NULL
    `);
    if (!row) throw Errors.notFound("共建内容不存在或已删除");
    this.assertDeleteOwner(actor, row.author_id, "共建内容");
    const title = str(body.title, 160);
    if (!title) throw Errors.validation("标题不能为空");
    const text = str(body.body, 8000);
    const type = str(body.post_type, 24);
    const postType = ["topic", "plan", "failure_note", "knowledge"].includes(type) ? type : "topic";
    const displayName = str(body.display_name, 64) || actor.name;
    const reReview = actor.role === "student"
      ? Prisma.sql`, review_status='pending', reviewed_by=NULL, reviewed_at=NULL, reject_note=NULL`
      : Prisma.empty;
    await this.exec(Prisma.sql`
      UPDATE v2_cobuild_posts
         SET title=${title}, body=${text || null}, post_type=${postType},
             display_name=${displayName}, updated_at=now() ${reReview}
       WHERE id=${id}::uuid
    `);
    await this.feed(actor, "cobuild", "edit", `编辑共建内容「${title}」`, "cobuild", id);
    return { updated: true };
  }

  /** 量表记录清单：让「量表统计」也能逐条删除，而不只是看聚合图表。 */
  async listScaleRecords(actor: AuthUser, q: Q) {
    this.assertScaleReader(actor);
    const year = str(q.school_year, 16) || currentSchoolYear();
    return {
      items: await this.rows(Prisma.sql`
        SELECT s.id::text, u.name AS student_name, s.class_name, s.round, s.instrument,
               s.raw_total, s.administered_at, s.batch_no, s.note, s.created_at
          FROM v2_scale_results s LEFT JOIN users u ON u.id=s.student_id
         WHERE s.school_year=${year}
         ORDER BY s.created_at DESC LIMIT ${clamp(q.limit, 1, 200, 50)}
      `),
    };
  }

  async deleteScaleResult(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'scaleResult', id);
    requireUuid(id, "量表记录");
    if (actor.role === "student") throw Errors.forbidden();
    const [row] = await this.rows<{ instrument: string; student_name: string | null }>(Prisma.sql`
      SELECT s.instrument, u.name AS student_name FROM v2_scale_results s
        LEFT JOIN users u ON u.id=s.student_id WHERE s.id=${id}::uuid
    `);
    if (!row) throw Errors.notFound("量表记录不存在");
    await this.exec(Prisma.sql`DELETE FROM v2_scale_results WHERE id=${id}::uuid`);
    await this.auditDelete(actor, "scales", id, `${row.student_name ?? "学生"} · ${row.instrument}`, "hard");
    await this.feed(actor, "data", "delete", `删除量表记录「${row.instrument}」`);
    return { deleted: true };
  }

  async deleteScaleTemplate(actor: AuthUser, id: string) {
    requireUuid(id, "量表模板");
    if (actor.role !== "admin") throw Errors.forbidden();
    const [row] = await this.rows<{ name: string; created_by: string | null }>(Prisma.sql`
      SELECT name, created_by::text FROM v2_scale_templates WHERE id=${id}::uuid
    `);
    if (!row) throw Errors.notFound("量表模板不存在");
    if (!row.created_by) throw Errors.conflict("内置量表模板不可删除");
    await this.exec(Prisma.sql`DELETE FROM v2_scale_templates WHERE id=${id}::uuid`);
    await this.auditDelete(actor, "scale_templates", id, row.name, "hard");
    await this.feed(actor, "data", "delete", `删除量表模板「${row.name}」`);
    return { deleted: true };
  }

  async deleteReportSection(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'reportSection', id);
    requireUuid(id, "报告章节");
    const [row] = await this.rows<{ student_id: string; title: string }>(Prisma.sql`
      SELECT student_id::text, title FROM v2_report_sections WHERE id=${id}::uuid
    `);
    if (!row) throw Errors.notFound("报告章节不存在");
    this.assertDeleteOwner(actor, row.student_id, "报告章节");
    // 该表有 (student_id, school_year, section_key) 唯一约束，软删会挡住重建同章节，故硬删。
    await this.exec(Prisma.sql`DELETE FROM v2_report_sections WHERE id=${id}::uuid`);
    await this.auditDelete(actor, "report_sections", id, row.title, "hard");
    await this.feed(actor, "report", "delete", `删除报告章节「${row.title}」`);
    return { deleted: true };
  }

  async deleteShare(actor: AuthUser, id: string) {
    await assertEntityYearWritable(this.yearGuard, 'share', id);
    requireUuid(id, "分享链接");
    const [row] = await this.rows<{ student_id: string; school_year: string }>(Prisma.sql`
      SELECT student_id::text, school_year FROM v2_growth_report_shares WHERE id=${id}::uuid
    `);
    if (!row) throw Errors.notFound("分享链接不存在");
    this.assertDeleteOwner(actor, row.student_id, "分享链接");
    // v2_share_access 有 ON DELETE CASCADE，访问日志会一并清掉。
    await this.exec(Prisma.sql`DELETE FROM v2_growth_report_shares WHERE id=${id}::uuid`);
    await this.auditDelete(actor, "shares", id, `${row.school_year} 成长报告分享`, "hard");
    await this.feed(actor, "report", "delete", "删除成长报告分享链接");
    return { deleted: true };
  }

  /** 生成一条演示用动态，便于空库也能看到工作台联动（不写业务数据）。 */
  async ping(actor: AuthUser) {
    return { ok: true, user: actor.name, role: actor.role, request_id: randomUUID() };
  }
}
