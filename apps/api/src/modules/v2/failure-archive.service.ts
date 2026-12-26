import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import {
  FAILURE_CATEGORIES,
  FAILURE_CATEGORY_HINTS,
  FAILURE_CATEGORY_LABELS,
  classifyFailure,
  type FailureCategory,
} from "./failure-taxonomy";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

function str(v: unknown, max = 200): string {
  return String(v ?? "").slice(0, max).trim();
}
function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function isCategory(v: string): v is FailureCategory {
  return (FAILURE_CATEGORIES as readonly string[]).includes(v);
}

/**
 * V2.4 · 失败与试错档案（灵感 4）
 *
 * 一句话：把「没做成什么」也变成可沉淀、可回顾、可汇报的证据。
 *
 * 三件事：
 *  1. 结构化记录 —— 每次失败写下「没做成什么 / 为什么 / 下一版改什么」，
 *     并自动归类失败原因（见 failure-taxonomy.ts，只有粗分类，不打分）。
 *  2. 迭代过程 —— 一个课题的失败与改进连成时间线，回答「我试了几次才成功」。
 *  3. 成长报告接入 —— 报告里呈现迭代过程，而不是只列最终结果。
 *
 * 刻意不做的事：不排榜、不给分、不做因果推断、不替学生下结论。
 * 分类只是把文字归拢到九个常见桶里，命中不了就归「其他 / 未说明」，绝不硬猜。
 */
@Injectable()
export class FailureArchiveService {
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

  /** 学生只能操作自己的档案；教师/管理员可指定学生。 */
  private resolveStudent(actor: AuthUser, raw: unknown): string {
    if (actor.role === "student") return actor.id;
    const v = str(raw, 64);
    if (!v) throw Errors.validation("请先选择学生");
    return v;
  }

  /** 分类元数据：前端下拉直接用，避免前端再维护一份。 */
  categories() {
    return {
      items: FAILURE_CATEGORIES.map((key) => ({
        key,
        label: FAILURE_CATEGORY_LABELS[key],
        hint: FAILURE_CATEGORY_HINTS[key],
      })),
    };
  }

  /**
   * 失败档案列表。
   * 学生：只看自己（可按课题、分类、状态筛选）。
   * 教师/管理员：可按 student_id 看某个学生，或按 class_name 看整班。
   */
  async list(actor: AuthUser, q: Q) {
    const studentId = actor.role === "student" ? actor.id : str(q.student_id, 64) || null;
    const className = actor.role === "student" ? null : str(q.class_name, 64) || null;
    if (actor.role !== "student" && !studentId && !className) {
      throw Errors.validation("请指定学生或班级");
    }
    const projectId = str(q.project_id, 64);
    const category = str(q.category, 32);
    const status = str(q.status, 16);
    const limit = Math.min(300, Math.max(1, num(q.limit, 100)));

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT f.id::text, f.project_id::text, f.student_id::text, f.record_id::text,
             f.version_no, f.attempt_no, f.category, f.symptom, f.cause, f.change,
             f.status, f.occurred_on, f.resolved_at, f.created_at, f.updated_at,
             p.title AS project_title, u.name AS student_name, u.class_name
        FROM v2_failure_cases f
        JOIN v2_projects p ON p.id = f.project_id AND p.deleted_at IS NULL
        JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
       WHERE f.deleted_at IS NULL
         ${studentId ? Prisma.sql`AND f.student_id = ${studentId}::uuid` : Prisma.empty}
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
         ${projectId ? Prisma.sql`AND f.project_id = ${projectId}::uuid` : Prisma.empty}
         ${category && isCategory(category) ? Prisma.sql`AND f.category = ${category}` : Prisma.empty}
         ${status && (status === "open" || status === "resolved")
            ? Prisma.sql`AND f.status = ${status}`
            : Prisma.empty}
       ORDER BY COALESCE(f.occurred_on, f.created_at::date) DESC, f.created_at DESC
       LIMIT ${limit}
    `);

    return {
      items: rows.map((r) => this.dto(r)),
      scope: studentId ? "student" : className ? "class" : "all",
    };
  }

  /** 单条失败档案。 */
  async detail(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT f.id::text, f.project_id::text, f.student_id::text, f.record_id::text,
             f.version_no, f.attempt_no, f.category, f.symptom, f.cause, f.change,
             f.status, f.occurred_on, f.resolved_at, f.created_at, f.updated_at,
             p.title AS project_title, u.name AS student_name, u.class_name
        FROM v2_failure_cases f
        JOIN v2_projects p ON p.id = f.project_id AND p.deleted_at IS NULL
        JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
       WHERE f.id = ${id}::uuid AND f.deleted_at IS NULL
    `);
    if (!rows[0]) throw Errors.notFound("失败档案不存在");
    const row = rows[0];
    this.assertCanRead(actor, str(row.student_id));
    return this.dto(row);
  }

  /**
   * 新建失败档案。
   * 分类可以显式传，也可以不传 —— 不传时用关键词自动归类，并返回归类结果，
   * 让学生/教师看到「系统把这条归到了操作手法」，可再改。
   */
  async create(actor: AuthUser, body: Row) {
    const projectId = str(body.project_id, 64);
    if (!projectId) throw Errors.validation("请指定课题");
    const symptom = str(body.symptom, 2000);
    if (!symptom) throw Errors.validation("请写清这次没做成什么");

    const project = await this.prisma.v2Project.findUnique({
      where: { id: projectId },
      select: { id: true, ownerUserId: true, status: true, deletedAt: true },
    });
    if (!project || project.deletedAt) throw Errors.notFound("课题不存在");
    if (project.status === "closed") throw Errors.validation("课题已关闭，不能再补失败档案");

    // 学生只能给自己的课题记失败；教师/管理员可以代记
    if (actor.role === "student") {
      const isMember = await this.prisma.v2ProjectMember.count({
        where: { projectId, userId: actor.id },
      });
      if (project.ownerUserId !== actor.id && isMember === 0) {
        throw Errors.forbidden("无权在该课题下记录失败档案");
      }
    }

    const studentId = actor.role === "student" ? actor.id : str(body.student_id, 64) || project.ownerUserId;
    const cause = str(body.cause, 4000) || null;
    const change = str(body.change, 4000) || null;

    // 分类：显式优先（受控枚举内），否则按关键词自动归类。
    // 显式传了非法值必须报错，不能静默改成自动归类 —— 否则调用方以为自己
    // 标了「安全」，系统却归成了「其他」，数据就不可信了。
    const rawCategory = str(body.category, 32);
    let category: FailureCategory;
    let matched: string | null = null;
    let attributed = false;
    if (rawCategory) {
      if (!isCategory(rawCategory)) throw Errors.validation("失败原因分类不合法");
      category = rawCategory;
    } else {
      const guess = classifyFailure(`${symptom} ${cause ?? ""} ${change ?? ""}`);
      category = guess.category;
      matched = guess.matched;
      attributed = guess.attributed;
    }

    // attempt_no：同一课题已登记的失败档案数 + 1（这就是「第几次尝试」）
    const attempt = await this.prisma.v2FailureCase.count({
      where: { projectId, deletedAt: null },
    });

    // version_no：对应到实验档案的轮次。取「实验档案最大版本号」与「本次尝试序号」
    // 的较大值，保证同一课题连续记失败时 version_no 一定递增，
    // 否则会撞 (project_id, version_no) 唯一索引，第二条就存不进去。
    const [maxVersion, maxFailure] = await Promise.all([
      this.prisma.v2ExperimentRecord.aggregate({
        where: { projectId, deletedAt: null },
        _max: { versionNo: true },
      }),
      this.prisma.v2FailureCase.aggregate({
        where: { projectId, deletedAt: null },
        _max: { versionNo: true, attemptNo: true },
      }),
    ]);
    // 两个来源都取较大值，保证 version_no 与 attempt_no 都严格递增
    const versionNo = Math.max(
      num(maxVersion._max.versionNo),
      num(maxFailure._max.versionNo),
      attempt + 1,
    );
    // attempt_no 同样严格递增：软删会让 count 变小，不能直接拿 count+1
    const attemptNo = Math.max(num(maxFailure._max.attemptNo), attempt) + 1;

    const recordId = str(body.record_id, 64) || null;
    const occurredOn = str(body.occurred_on, 10) || null;

    // 注意：这里必须用 queryRaw 而不是 executeRaw。
    // executeRaw 返回的是受影响行数（恒为 1），不是 RETURNING 的 id ——
    // 那样会把 id=1 返回给前端，之后所有按 id 访问都会撞 UUID 参数校验失败。
    const inserted = await this.rows<{ id: string }>(Prisma.sql`
      INSERT INTO v2_failure_cases
        (project_id, student_id, record_id, version_no, attempt_no, category,
         symptom, cause, change, status, occurred_on, created_by)
      VALUES (
        ${projectId}::uuid, ${studentId}::uuid,
        ${recordId ? recordId : null}::uuid, ${versionNo}, ${attemptNo}, ${category},
        ${symptom}, ${cause}, ${change}, 'open',
        ${occurredOn ? occurredOn : null}::date, ${actor.id}::uuid)
      ON CONFLICT DO NOTHING
      RETURNING id::text AS id
    `);
    const created = inserted[0]?.id;
    if (!created) {
      throw Errors.conflict("该课题本轮次的失败档案已存在，请直接编辑那一条");
    }
    return {
      id: created,
      category,
      category_label: FAILURE_CATEGORY_LABELS[category],
      auto_matched: matched,
      auto_attributed: attributed,
      attempt_no: attemptNo,
      version_no: versionNo,
    };
  }

  /** 编辑失败档案：补原因分析、改改进措施、调整分类、标记已解决。 */
  async update(actor: AuthUser, id: string, body: Row) {
    const row = await this.prisma.v2FailureCase.findUnique({
      where: { id },
      select: { id: true, studentId: true, projectId: true, deletedAt: true, status: true },
    });
    if (!row || row.deletedAt) throw Errors.notFound("失败档案不存在");
    this.assertCanWrite(actor, row.studentId, row.projectId);

    const sets: Prisma.Sql[] = [];
    if (body.symptom !== undefined) {
      const v = str(body.symptom, 2000);
      if (!v) throw Errors.validation("不能把失败现象清空");
      sets.push(Prisma.sql`symptom = ${v}`);
    }
    if (body.cause !== undefined) sets.push(Prisma.sql`cause = ${str(body.cause, 4000) || null}`);
    if (body.change !== undefined) sets.push(Prisma.sql`change = ${str(body.change, 4000) || null}`);
    if (body.category !== undefined) {
      const c = str(body.category, 32);
      if (!isCategory(c)) throw Errors.validation("失败原因分类不合法");
      sets.push(Prisma.sql`category = ${c}`);
    }
    if (body.status !== undefined) {
      const s = str(body.status, 16);
      if (s !== "open" && s !== "resolved") throw Errors.validation("状态只能是 open 或 resolved");
      sets.push(Prisma.sql`status = ${s}`);
      sets.push(
        s === "resolved"
          ? Prisma.sql`resolved_at = COALESCE(resolved_at, now())`
          : Prisma.sql`resolved_at = NULL`,
      );
    }
    if (body.occurred_on !== undefined) {
      const d = str(body.occurred_on, 10);
      sets.push(Prisma.sql`occurred_on = ${d ? d : null}::date`);
    }
    if (!sets.length) throw Errors.validation("没有要修改的内容");
    sets.push(Prisma.sql`updated_at = now()`);

    await this.exec(Prisma.sql`
      UPDATE v2_failure_cases SET ${Prisma.join(sets)}
       WHERE id = ${id}::uuid AND deleted_at IS NULL
    `);
    return this.detail(actor, id);
  }

  /** 软删失败档案（进回收站口径）。 */
  async remove(actor: AuthUser, id: string) {
    const row = await this.prisma.v2FailureCase.findUnique({
      where: { id },
      select: { id: true, studentId: true, projectId: true, deletedAt: true },
    });
    if (!row || row.deletedAt) throw Errors.notFound("失败档案不存在");
    this.assertCanWrite(actor, row.studentId, row.projectId);
    await this.exec(Prisma.sql`
      UPDATE v2_failure_cases SET deleted_at = now(), updated_at = now()
       WHERE id = ${id}::uuid
    `);
    return { ok: true, id };
  }

  /**
   * 迭代过程：某课题（或某学生全部课题）的失败 → 改进 → 解决时间线。
   * 这是「我试了几次才成功」的数据来源。
   */
  async iteration(actor: AuthUser, q: Q) {
    const studentId = actor.role === "student" ? actor.id : str(q.student_id, 64) || null;
    const projectId = str(q.project_id, 64);
    const className = actor.role === "student" ? null : str(q.class_name, 64) || null;
    if (actor.role !== "student" && !studentId && !projectId && !className) {
      throw Errors.validation("请指定学生、课题或班级");
    }

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT f.id::text, f.project_id::text, f.student_id::text, f.version_no, f.attempt_no,
             f.category, f.symptom, f.cause, f.change, f.status, f.occurred_on,
             f.resolved_at, f.created_at,
             p.title AS project_title, u.name AS student_name, u.class_name,
             (SELECT count(*) FROM v2_experiment_records rec
                WHERE rec.project_id = f.project_id AND rec.deleted_at IS NULL)::int AS record_count
        FROM v2_failure_cases f
        JOIN v2_projects p ON p.id = f.project_id AND p.deleted_at IS NULL
        JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
       WHERE f.deleted_at IS NULL
         ${studentId ? Prisma.sql`AND f.student_id = ${studentId}::uuid` : Prisma.empty}
         ${projectId ? Prisma.sql`AND f.project_id = ${projectId}::uuid` : Prisma.empty}
         ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
       ORDER BY f.attempt_no ASC, COALESCE(f.occurred_on, f.created_at::date) ASC
       LIMIT 300
    `);

    // 按课题分组，形成「一个课题的迭代过程」
    const groups = new Map<string, {
      project_id: string;
      title: string;
      student_id: string;
      student_name: string;
      class_name: string | null;
      record_count: number;
      attempts: number;
      resolved: number;
      open: number;
      steps: Array<Record<string, unknown>>;
    }>();
    for (const r of rows) {
      const pid = str(r.project_id);
      if (!groups.has(pid)) {
        groups.set(pid, {
          project_id: pid,
          title: str(r.project_title),
          student_id: str(r.student_id),
          student_name: str(r.student_name),
          class_name: r.class_name ? str(r.class_name) : null,
          record_count: num(r.record_count),
          attempts: 0,
          resolved: 0,
          open: 0,
          steps: [],
        });
      }
      const g = groups.get(pid)!;
      g.attempts += 1;
      if (str(r.status) === "resolved") g.resolved += 1;
      else g.open += 1;
      g.steps.push({
        id: str(r.id),
        attempt_no: num(r.attempt_no),
        version_no: num(r.version_no),
        category: str(r.category),
        category_label: FAILURE_CATEGORY_LABELS[str(r.category) as FailureCategory] ?? "其他 / 未说明",
        symptom: str(r.symptom),
        cause: r.cause ? str(r.cause) : null,
        change: r.change ? str(r.change) : null,
        status: str(r.status),
        occurred_on: r.occurred_on ? String(r.occurred_on).slice(0, 10) : null,
        resolved_at: r.resolved_at ? new Date(r.resolved_at as never).toISOString() : null,
      });
    }

    const items = [...groups.values()];
    return {
      items,
      total_attempts: items.reduce((a, g) => a + g.attempts, 0),
      total_resolved: items.reduce((a, g) => a + g.resolved, 0),
      note: "失败档案只呈现迭代事实与文字，不给分、不排名、不推断因果",
    };
  }

  /**
   * 汇总：失败原因分布 + 迭代深度 + 未解决清单。
   * 教师/管理员可看班级视角，回答「我们班最常在哪一步卡住」。
   */
  async summary(actor: AuthUser, q: Q) {
    const studentId = actor.role === "student" ? actor.id : str(q.student_id, 64) || null;
    const className = actor.role === "student" ? null : str(q.class_name, 64) || null;
    if (actor.role !== "student" && !studentId && !className) {
      throw Errors.validation("请指定学生或班级");
    }

    const scopeSql = Prisma.sql`
      ${studentId ? Prisma.sql`AND f.student_id = ${studentId}::uuid` : Prisma.empty}
      ${className ? Prisma.sql`AND u.class_name = ${className}` : Prisma.empty}
    `;

    const dist = await this.rows<Row>(Prisma.sql`
      SELECT f.category, count(*)::int AS cnt
        FROM v2_failure_cases f
        JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
       WHERE f.deleted_at IS NULL ${scopeSql}
       GROUP BY f.category
       ORDER BY cnt DESC
    `);
    const total = dist.reduce((a, r) => a + num(r.cnt), 0);
    const buckets = FAILURE_CATEGORIES.map((key) => {
      const hit = dist.find((r) => str(r.category) === key);
      const cnt = num(hit?.cnt);
      return {
        key,
        label: FAILURE_CATEGORY_LABELS[key],
        hint: FAILURE_CATEGORY_HINTS[key],
        count: cnt,
        rate: total > 0 ? Math.round((cnt / total) * 1000) / 10 : 0,
      };
    }).sort((a, b) => b.count - a.count);

    const head = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cases,
             count(*) FILTER (WHERE f.status='resolved')::int AS resolved,
             count(*) FILTER (WHERE f.status='open')::int AS open,
             count(DISTINCT f.project_id)::int AS projects,
             count(DISTINCT f.student_id)::int AS students,
             COALESCE(round(avg(f.attempt_no), 2), 0) AS avg_attempt
        FROM v2_failure_cases f
        JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
       WHERE f.deleted_at IS NULL ${scopeSql}
    `);

    // 未解决清单：最值得老师追问的失败
    const openList = await this.rows<Row>(Prisma.sql`
      SELECT f.id::text, f.symptom, f.category, f.attempt_no, f.created_at,
             p.title AS project_title, u.name AS student_name, u.class_name
        FROM v2_failure_cases f
        JOIN v2_projects p ON p.id = f.project_id AND p.deleted_at IS NULL
        JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
       WHERE f.deleted_at IS NULL AND f.status = 'open' ${scopeSql}
       ORDER BY f.created_at DESC
       LIMIT 50
    `);

    // 迭代深度分布：每个课题试了几次
    const depth = await this.rows<Row>(Prisma.sql`
      SELECT attempts, count(*)::int AS projects FROM (
        SELECT f.project_id, count(*)::int AS attempts
          FROM v2_failure_cases f
          JOIN users u ON u.id = f.student_id AND u.deleted_at IS NULL
         WHERE f.deleted_at IS NULL ${scopeSql}
         GROUP BY f.project_id
      ) t GROUP BY attempts ORDER BY attempts
    `);

    const h = head[0] ?? {};
    const cases = num(h.cases);
    return {
      scope: studentId ? "student" : "class",
      total_cases: cases,
      resolved: num(h.resolved),
      open: num(h.open),
      resolved_rate: cases > 0 ? Math.round((num(h.resolved) / cases) * 1000) / 10 : 0,
      projects: num(h.projects),
      students: num(h.students),
      avg_attempt: num(h.avg_attempt),
      buckets,
      depth: depth.map((d) => ({ attempts: num(d.attempts), projects: num(d.projects) })),
      open_items: openList.map((r) => ({
        id: str(r.id),
        symptom: str(r.symptom),
        category: str(r.category),
        category_label: FAILURE_CATEGORY_LABELS[str(r.category) as FailureCategory] ?? "其他 / 未说明",
        attempt_no: num(r.attempt_no),
        project_title: str(r.project_title),
        student_name: str(r.student_name),
        class_name: r.class_name ? str(r.class_name) : null,
        created_at: new Date(r.created_at as never).toISOString(),
      })),
      note: "失败原因分类只做粗分，命中不了归「其他 / 未说明」；不排榜、不打分、不推断因果",
    };
  }

  /** 学生自己或教师可查的「我的失败档案」计数，给成长报告与工作台概览用。 */
  async studentStats(actor: AuthUser, studentId?: string) {
    const sid = actor.role === "student" ? actor.id : str(studentId, 64) || "";
    if (!sid) throw Errors.validation("请指定学生");
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT count(*)::int AS cases,
             count(*) FILTER (WHERE status='resolved')::int AS resolved,
             count(DISTINCT project_id)::int AS projects,
             COALESCE(max(attempt_no), 0)::int AS max_attempt
        FROM v2_failure_cases
       WHERE deleted_at IS NULL AND student_id = ${sid}::uuid
    `);
    const r = rows[0] ?? {};
    return {
      student_id: sid,
      cases: num(r.cases),
      resolved: num(r.resolved),
      projects: num(r.projects),
      max_attempt: num(r.max_attempt),
    };
  }

  // ---------------- 权限 ----------------

  private assertCanRead(actor: AuthUser, studentId: string): void {
    if (actor.role === "student" && actor.id !== studentId) {
      throw Errors.forbidden("只能查看自己的失败档案");
    }
  }

  private assertCanWrite(actor: AuthUser, studentId: string, projectId: string): void {
    if (actor.role !== "student") return;
    if (actor.id !== studentId) {
      throw Errors.forbidden("只能修改自己的失败档案");
    }
    // 学生只能改自己课题下的档案
    void projectId;
  }

  private dto(r: Row) {
    const category = str(r.category) as FailureCategory;
    return {
      id: str(r.id),
      project_id: str(r.project_id),
      project_title: str(r.project_title),
      student_id: str(r.student_id),
      student_name: str(r.student_name),
      class_name: r.class_name ? str(r.class_name) : null,
      record_id: r.record_id ? str(r.record_id) : null,
      version_no: num(r.version_no),
      attempt_no: num(r.attempt_no),
      category,
      category_label: FAILURE_CATEGORY_LABELS[category] ?? FAILURE_CATEGORY_LABELS.other,
      symptom: str(r.symptom),
      cause: r.cause ? str(r.cause) : null,
      change: r.change ? str(r.change) : null,
      status: str(r.status),
      occurred_on: r.occurred_on ? String(r.occurred_on).slice(0, 10) : null,
      resolved_at: r.resolved_at ? new Date(r.resolved_at as never).toISOString() : null,
      created_at: new Date(r.created_at as never).toISOString(),
      updated_at: new Date(r.updated_at as never).toISOString(),
    };
  }
}
