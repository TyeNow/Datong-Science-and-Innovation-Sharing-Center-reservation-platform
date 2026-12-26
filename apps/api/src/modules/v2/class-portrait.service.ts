import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { ClassRegistryService } from "../classes/classes.service";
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
/** 等级 L1..L4 → 1..4；无法解析时按 L1 处理。 */
function levelNum(v: unknown): number {
  const m = /^L([1-4])$/i.exec(String(v ?? "").trim());
  return m ? Number(m[1]) : 1;
}
/** 归一到 0-100 的雷达分。 */
function pct(v: number, max: number): number {
  if (max <= 0) return 0;
  return Math.round(Math.min(1, Math.max(0, v / max)) * 100);
}

/**
 * V2.4 · 班级维度成长画像（灵感 3）
 *
 * 班主任 / 年级组长视角：现在成长报告只服务单个学生，
 * 管理者拿不到「这个班整体长成什么样」的答案。
 *
 * 三块内容：
 *  1. 同班成长曲线对比 —— 每个学生按月的实验记录累计曲线；
 *  2. 课题内小组进度雷达 —— 每个课题的成员 / 阶段 / 迭代 / 器材多维进度；
 *  3. 班级「实验素养画像」—— 实验次数、器材多样性、迭代轮次、复盘率、成果产出。
 *
 * 刻意不做的事：不排榜、不给名次、不给总分。
 * 同班之间只呈现各自的曲线形状与班级分位，管理者看到的是分布而不是排名。
 * 学生角色只能看到自己那一行与自己所在班级的聚合值，看不到同班同学的明细。
 */
@Injectable()
export class ClassPortraitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: ClassRegistryService,
  ) {}

  private async rows<T extends Row = Row>(sql: Prisma.Sql): Promise<T[]> {
    return this.prisma.$queryRaw<T[]>(sql);
  }

  /** 教师 / 管理员才能看班级画像。 */
  private assertStaff(actor: AuthUser): void {
    if (actor.role === "student") {
      throw Errors.forbidden("班级成长画像仅对教师与管理员开放");
    }
  }

  private scopeYear(q: Q): string {
    return str(q.school_year, 16) || currentSchoolYear();
  }

  /** 学生自己所在班的班级名（没分班返回空串）。 */
  private async ownClassName(studentId: string): Promise<string> {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT class_name FROM users WHERE id = ${studentId}::uuid AND role='student'
    `);
    return str(rows[0]?.class_name);
  }

  /**
   * 班级列表：每个班的人数、课题数、实验记录数、器材种类数。
   *
   * 管理员看全部；教师只看到自己带的班。
   *
   * 这里以前是直接 GROUP BY u.class_name 返回全校所有班，
   * 等于任何教师都能拿到全校班级清单 —— 现在把可访问班级收敛成白名单再进 SQL，
   * 让过滤发生在数据出口而不是前端。
   *
   * 白名单口径来自 teacher_classes（老师带的班），不来自 users.class_name ——
   * 老师那格放的是教研组，用它过滤会把教研组当成班级。
   */
  async listClasses(actor: AuthUser, q: Q) {
    const year = this.scopeYear(q);
    // 学生只看自己班：不是「不给看」，而是只给这一班。
    // 班级成长画像本就是「我们班长成什么样」的问题，
    // 学生看不到自己班的话，这个功能对他们等于不存在。
    const ownClass =
      actor.role === "student" ? await this.ownClassName(actor.id) : null;
    const allowed =
      actor.role === "admin"
        ? null
        : actor.role === "student"
          ? ownClass
            ? [ownClass]
            : []
          : await this.classes.teacherClassNames(actor.id);
    // 一个班都不带 → 直接返回空，别把「无限制」的条件漏进 SQL。
    if (allowed && allowed.length === 0) return { school_year: year, items: [] };
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT u.class_name,
             count(*)::int AS students,
             (SELECT count(*) FROM v2_projects p
                WHERE p.class_name = u.class_name AND p.deleted_at IS NULL)::int AS projects,
             (SELECT count(*) FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
                WHERE p.class_name = u.class_name AND p.deleted_at IS NULL AND r.deleted_at IS NULL)::int AS records,
             (SELECT count(DISTINCT re.equipment_id) FROM v2_request_equipment re
                JOIN users u2 ON u2.id = re.student_id
               WHERE u2.class_name = u.class_name)::int AS equipment_kinds
        FROM users u
       WHERE u.role = 'student' AND u.deleted_at IS NULL
         AND u.class_name IS NOT NULL AND btrim(u.class_name) <> ''
         ${allowed ? Prisma.sql`AND u.class_name IN (${Prisma.join(allowed.map((n) => Prisma.sql`${n}`), ", ")})` : Prisma.empty}
       GROUP BY u.class_name
       ORDER BY u.class_name
    `);
    return {
      school_year: year,
      items: rows.map((r) => ({
        class_name: str(r.class_name),
        students: num(r.students),
        projects: num(r.projects),
        records: num(r.records),
        equipment_kinds: num(r.equipment_kinds),
      })),
    };
  }

  /**
   * 班级画像详情。
   * 学生角色：只返回自己那一行 + 班级聚合（不含同班同学明细）。
   * 教师角色：只能看自己带的班。
   */
  async classPortrait(actor: AuthUser, q: Q) {
    const year = this.scopeYear(q);
    const className = str(q.class_name, 64);
    if (!className) throw Errors.validation("请指定班级");

    const isStudent = actor.role === "student";
    if (!isStudent) this.assertStaff(actor);

    // 学生只能看自己所在班
    if (isStudent) {
      const own = await this.rows<Row>(Prisma.sql`
        SELECT class_name FROM users WHERE id = ${actor.id}::uuid AND role='student'
      `);
      if (str(own[0]?.class_name) !== className) {
        throw Errors.forbidden("只能查看自己所在班级的成长画像");
      }
    }

    // 教师只能看自己带的班。
    // 以前这里不校验归属，class_name 是自由传参 —— 任何教师改一下参数
    // 就能把别班学生的实验记录、失败复盘、课题进度翻个底朝天。
    if (actor.role === "teacher") {
      await this.classes.assertClassAccess(
        actor,
        className,
        "只能查看自己所带班级的成长画像",
      );
    }

    // ---- 1. 学生逐人指标 ----
    const studentRows = await this.rows<Row>(Prisma.sql`
      SELECT u.id::text AS student_id,
             u.name,
             (SELECT count(*) FROM v2_sessions s JOIN reservations r ON r.id = s.reservation_id
               WHERE s.student_id = u.id AND s.status IN ('completed','archived') AND r.deleted_at IS NULL)::int AS sessions,
             (SELECT count(*) FROM v2_experiment_records rec
                JOIN v2_projects p ON p.id = rec.project_id
               WHERE rec.deleted_at IS NULL AND p.deleted_at IS NULL
                 AND (p.owner_user_id = u.id
                      OR EXISTS (SELECT 1 FROM v2_project_members m
                                  WHERE m.project_id = p.id AND m.user_id = u.id)))::int AS records,
             (SELECT COALESCE(max(rec.version_no), 0) FROM v2_experiment_records rec
                JOIN v2_projects p ON p.id = rec.project_id
               WHERE rec.deleted_at IS NULL AND p.deleted_at IS NULL
                 AND (p.owner_user_id = u.id
                      OR EXISTS (SELECT 1 FROM v2_project_members m
                                  WHERE m.project_id = p.id AND m.user_id = u.id)))::int AS max_iteration,
             (SELECT count(*) FROM v2_experiment_records rec
                JOIN v2_projects p ON p.id = rec.project_id
               WHERE rec.deleted_at IS NULL AND p.deleted_at IS NULL
                 AND rec.failure_note IS NOT NULL AND btrim(rec.failure_note) <> ''
                 AND (p.owner_user_id = u.id
                      OR EXISTS (SELECT 1 FROM v2_project_members m
                                  WHERE m.project_id = p.id AND m.user_id = u.id)))::int AS failures,
             (SELECT count(*) FROM v2_projects p
               WHERE p.deleted_at IS NULL AND (p.owner_user_id = u.id
                 OR EXISTS (SELECT 1 FROM v2_project_members m
                             WHERE m.project_id = p.id AND m.user_id = u.id)))::int AS projects,
             (SELECT count(DISTINCT re.equipment_id) FROM v2_request_equipment re
               WHERE re.student_id = u.id)::int AS equipment_kinds,
             (SELECT count(*) FROM v2_report_sections rs
               WHERE rs.student_id = u.id AND rs.school_year = ${year})::int AS reports
        FROM users u
       WHERE u.role = 'student' AND u.class_name = ${className} AND u.deleted_at IS NULL
       ORDER BY u.name
    `);

    const students = studentRows.map((r) => ({
      student_id: str(r.student_id),
      name: str(r.name),
      sessions: num(r.sessions),
      records: num(r.records),
      max_iteration: num(r.max_iteration),
      failures: num(r.failures),
      projects: num(r.projects),
      equipment_kinds: num(r.equipment_kinds),
      reports: num(r.reports),
    }));

    // ---- 2. 班级聚合 ----
    const n = students.length || 1;
    const totalRecords = students.reduce((a, s) => a + s.records, 0);
    const totalFailures = students.reduce((a, s) => a + s.failures, 0);
    const aggregate = {
      students: students.length,
      sessions: students.reduce((a, s) => a + s.sessions, 0),
      records: totalRecords,
      avg_records: Math.round((totalRecords / n) * 10) / 10,
      avg_iteration:
        Math.round((students.reduce((a, s) => a + s.max_iteration, 0) / n) * 10) / 10,
      equipment_kinds: students.reduce((a, s) => Math.max(a, s.equipment_kinds), 0),
      failure_reflect_rate:
        totalRecords > 0 ? Math.round((totalFailures / totalRecords) * 1000) / 10 : 0,
      projects: students.reduce((a, s) => a + s.projects, 0),
      reports: students.reduce((a, s) => a + s.reports, 0),
      active_students: students.filter((s) => s.records > 0 || s.sessions > 0).length,
    };

    // 分布分档（不是排名）：实验次数分桶
    const buckets = [
      { label: "0 次", min: 0, max: 0 },
      { label: "1-2 次", min: 1, max: 2 },
      { label: "3-5 次", min: 3, max: 5 },
      { label: "6 次以上", min: 6, max: 999 },
    ].map((b) => ({
      label: b.label,
      count: students.filter((s) => s.records >= b.min && s.records <= b.max).length,
    }));

    // ---- 3. 同班成长曲线（按月累计实验记录） ----
    const curveRows = await this.rows<Row>(Prisma.sql`
      SELECT u.id::text AS student_id,
             to_char(date_trunc('month', rec.created_at), 'YYYY-MM') AS month,
             count(*)::int AS cnt
        FROM users u
        JOIN v2_projects p ON p.owner_user_id = u.id AND p.deleted_at IS NULL
        JOIN v2_experiment_records rec ON rec.project_id = p.id AND rec.deleted_at IS NULL
       WHERE u.role = 'student' AND u.class_name = ${className} AND u.deleted_at IS NULL
       GROUP BY u.id, date_trunc('month', rec.created_at)
       ORDER BY month
    `);
    const months = Array.from(new Set(curveRows.map((r) => str(r.month)))).sort();
    const curve = students.map((s) => {
      let acc = 0;
      const byMonth = new Map<string, number>();
      curveRows
        .filter((r) => str(r.student_id) === s.student_id)
        .forEach((r) => byMonth.set(str(r.month), num(r.cnt)));
      const points = months.map((m) => {
        acc += byMonth.get(m) ?? 0;
        return { month: m, total: acc, month_count: byMonth.get(m) ?? 0 };
      });
      return { student_id: s.student_id, name: s.name, points };
    });
    const classCurve = months.map((m) => ({
      month: m,
      total: curve.reduce((a, c) => a + (c.points.find((p) => p.month === m)?.total ?? 0), 0),
    }));

    // ---- 4. 课题内小组进度雷达 ----
    const projectRows = await this.rows<Row>(Prisma.sql`
      SELECT p.id::text AS project_id,
             p.title,
             p.status,
             (SELECT count(*) FROM v2_project_members m WHERE m.project_id = p.id)::int AS members,
             (SELECT count(*) FROM v2_project_stages st WHERE st.project_id = p.id)::int AS stages,
             (SELECT count(*) FROM v2_project_stages st
                WHERE st.project_id = p.id AND st.status = 'passed')::int AS stages_done,
             (SELECT count(*) FROM v2_experiment_records rec
                WHERE rec.project_id = p.id AND rec.deleted_at IS NULL)::int AS records,
             (SELECT COALESCE(max(rec.version_no), 0) FROM v2_experiment_records rec
                WHERE rec.project_id = p.id AND rec.deleted_at IS NULL)::int AS max_iteration,
             (SELECT count(DISTINCT re.equipment_id) FROM v2_request_equipment re
                WHERE re.student_id IS NOT NULL AND re.student_id IN (
                  SELECT m.user_id FROM v2_project_members m WHERE m.project_id = p.id
                  UNION SELECT p.owner_user_id
                ))::int AS equipment_kinds
        FROM v2_projects p
       WHERE p.class_name = ${className} AND p.deleted_at IS NULL
       ORDER BY p.created_at DESC
    `);
    const groups = projectRows.map((r) => {
      const stages = num(r.stages);
      const stagesDone = num(r.stages_done);
      return {
        project_id: str(r.project_id),
        title: str(r.title),
        status: str(r.status),
        members: num(r.members),
        stages,
        stages_done: stagesDone,
        records: num(r.records),
        max_iteration: num(r.max_iteration),
        equipment_kinds: num(r.equipment_kinds),
        radar: {
          members: pct(num(r.members), 8),
          stage_progress: pct(stagesDone, stages || 1),
          records: pct(num(r.records), 12),
          iteration: pct(num(r.max_iteration), 6),
          equipment: pct(num(r.equipment_kinds), 8),
        },
      };
    });

    // ---- 5. 班级六维素养雷达（来自教师评价的等级均值） ----
    const dimRows = await this.rows<Row>(Prisma.sql`
      SELECT a.dimension_scores
        FROM v2_assessments a
        JOIN v2_experiment_records rec ON rec.id = a.record_id AND rec.deleted_at IS NULL
        JOIN v2_projects p ON p.id = rec.project_id AND p.deleted_at IS NULL
        JOIN users u ON u.id = p.owner_user_id
       WHERE u.role = 'student' AND u.class_name = ${className} AND u.deleted_at IS NULL
         AND a.school_year = ${year}
       LIMIT 500
    `);
    const dimSum: Record<string, number> = {};
    const dimCnt: Record<string, number> = {};
    for (const r of dimRows) {
      const scores = (r.dimension_scores ?? {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(scores)) {
        dimSum[k] = (dimSum[k] ?? 0) + levelNum(v);
        dimCnt[k] = (dimCnt[k] ?? 0) + 1;
      }
    }
    const dimensions = ["D1", "D2", "D3", "D4", "D5", "D6"].map((key) => {
      const c = dimCnt[key] ?? 0;
      const avg = c > 0 ? dimSum[key] / c : 0;
      return { key, avg_level: Math.round(avg * 100) / 100, samples: c, score: pct(avg, 4) };
    });

    // 学生视角：抹掉同班同学明细
    const visibleStudents = isStudent
      ? students.filter((s) => s.student_id === actor.id)
      : students;
    const visibleCurve = isStudent
      ? curve.filter((c) => c.student_id === actor.id)
      : curve;

    return {
      school_year: year,
      class_name: className,
      scope: isStudent ? "self" : "class",
      aggregate,
      buckets,
      dimensions,
      class_curve: classCurve,
      students: visibleStudents,
      curve: visibleCurve,
      groups,
    };
  }

  /**
   * 单个学生的班级内分位（不给名次，只给「我大概在班里的哪一段」）。
   */
  async studentPosition(actor: AuthUser, q: Q) {
    const year = this.scopeYear(q);
    const studentId = str(q.student_id, 64) || actor.id;
    if (actor.role === "student" && studentId !== actor.id) {
      throw Errors.forbidden("只能查看自己的班级位置");
    }
    if (actor.role !== "student") this.assertStaff(actor);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT u.class_name
        FROM users u WHERE u.id = ${studentId}::uuid AND u.role='student'
    `);
    const className = str(rows[0]?.class_name);
    if (!className) throw Errors.notFound("该学生没有班级信息");
    // 教师只能查自己带的班里的学生 —— 越权查法在这里先挡住，
    // 提示也要说清楚是「位置」而不是「画像」。
    if (actor.role === "teacher") {
      await this.classes.assertClassAccess(
        actor,
        className,
        "只能查看自己所带班级学生的位置",
      );
    }
    const portrait = await this.classPortrait(actor, {
      class_name: className,
      school_year: year,
    });
    const list = portrait.students as Array<Record<string, number | string>>;
    const target = list.find((s) => s.student_id === studentId);
    if (!target) throw Errors.notFound("该学生不在此班级");
    const values = list.map((s) => Number(s.records)).sort((a, b) => a - b);
    const mine = Number(target.records);
    const lower = values.filter((v) => v < mine).length;
    return {
      school_year: year,
      class_name: className,
      student_id: studentId,
      records: mine,
      percentile:
        values.length > 0 ? Math.round((lower / values.length) * 1000) / 10 : 0,
      note: "只显示在本班内的相对位置，不给名次、不公布分数",
    };
  }
}
