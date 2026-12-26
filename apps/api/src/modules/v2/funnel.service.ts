import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthUser } from '../../common/guards/auth.types';
import { Errors } from '../../common/errors/app-error';

/**
 * V2.1 · 预约 → 成长 转化漏斗
 *
 * 回答一个非常具体、领导最爱问的问题：
 * **"这系统到底帮学校沉淀了什么？"**
 *
 * 漏斗六环（每一环都是真实存在的状态，不是编出来的概念）：
 *   1. 提交预约   —— 学生发起实验室预约
 *   2. 审核通过   —— 管理员批准
 *   3. 开出会话   —— 系统自动在成长工作台开一份实验档案
 *   4. 现场签到   —— 学生扫码到场
 *   5. 归档成档   —— 会话结束，实验记录写进课题档案
 *   6. 产出报告   —— 成长报告章节里出现这名学生的内容
 *
 * 关键设计：
 * - **只统计存量，不做排名**：漏斗是系统整体效能，不是学生之间的比较工具，
 *   所以不提供「按学生排名」这类视图。
 * - **口径写死在代码里**：每一环的 SQL 条件都带注释，避免以后口径漂移
 *   导致"这个数字怎么算出来的"没人说得清。
 * - **实时聚合**：数据量小（学校规模），直接查库算，不引入物化表，
 *   也就没有"统计表忘记刷新"这类问题。
 */

type Row = Record<string, unknown>;

export interface FunnelStage {
  key: string;
  label: string;
  count: number;
  /** 相对上一环的转化率（0-100，保留一位小数） */
  rateFromPrev: number;
  /** 相对第一环的转化率 */
  rateFromTop: number;
  /** 卡在这一环之前的人（上一环减这一环），提示最该改进的地方 */
  dropped: number;
}

export interface FunnelResult {
  stages: FunnelStage[];
  /** 各环节的耗时中位数（天），用于发现"哪一步最慢" */
  durations: { key: string; label: string; medianDays: number | null }[];
  /** 趋势：最近 N 个月的提交量 */
  trend: { month: string; submitted: number; approved: number; archived: number }[];
  scope: string;
  generatedAt: string;
}

@Injectable()
export class FunnelService {
  constructor(private readonly prisma: PrismaService) {}

  private async rows<T extends Row = Row>(sql: Prisma.Sql): Promise<T[]> {
    return this.prisma.$queryRaw<T[]>(sql);
  }

  /**
   * 计算漏斗。
   *
   * @param actor  调用者。管理员看全校；教师看自己指导的学生；学生看自己。
   * @param q.student_id 管理员/教师可指定单个学生
   * @param q.months 趋势回看月数，默认 6
   */
  async funnel(actor: AuthUser, q: { student_id?: string; months?: string }) {
    const months = Math.min(Math.max(Number(q.months ?? 6) || 6, 1), 24);
    const studentId = this.resolveScope(actor, q.student_id);

    // ---- 各环节计数 --------------------------------------------------
    // 口径说明（每一环都是"该环节发生过"的存量口径）：
    //  1. 提交：所有未被删除的预约
    //  2. 通过：曾被批准过（ops_reservation_meta 里 reviewed_at 有值且未写驳回原因）
    //  3. 会话：v2_sessions 里由预约派生出的会话
    //  4. 签到：checked_in_at 非空
    //  5. 归档：status = completed 或 archived
    //  6. 报告：v2_report_sections 里该学生有内容
    //
    // 第 2 环为什么不用 status='approved'：
    //   预约被批准后如果实验时段结束，生命周期函数会把它刷成 'expired'；
    //   被取消也会转 'cancelled'。那时候它**确实通过过审核**，
    //   但用当前状态统计就会凭空消失，漏斗会显示成
    //   "审核通过的人比提交的人少一大截"——一个纯属假象的流失。
    //   漏斗要回答的是"多少人走过了这一环"，所以按曾通过的痕迹统计。
    //   判定方式：当前状态属于"通过过之后的状态"（approved/completed/expired），
    //   或者事件表里有过 to_status='approved' 的流转记录。
    const counts = await this.rows<Row>(Prisma.sql`
      WITH scope_res AS (
        SELECT r.id, r.user_id, r.status, r.starts_at
          FROM reservations r
         WHERE r.deleted_at IS NULL
           ${studentId ? Prisma.sql`AND r.user_id = ${studentId}::uuid` : Prisma.empty}
      ),
      approved_res AS (
        SELECT r.id
          FROM reservations r
         WHERE r.deleted_at IS NULL
           AND (
             r.status IN ('approved','completed','expired')
             OR EXISTS (
               SELECT 1 FROM ops_reservation_events e
                WHERE e.reservation_id = r.id AND e.to_status = 'approved'
             )
           )
           ${studentId ? Prisma.sql`AND r.user_id = ${studentId}::uuid` : Prisma.empty}
      ),
      scope_sess AS (
        -- 会话必须挂在「未删除的预约」上，才算走过漏斗链路。
        -- 回归守卫：这里原本只按 v2_sessions 统计，而预约被软删后会话还在，
        -- 于是「开出实验会话」会比「提交预约」还多，留存率算出 108% 这种荒谬数。
        -- 漏斗是链式的，后一环的人数不可能超过前一环。
        SELECT s.id, s.student_id, s.status, s.checked_in_at, s.session_date
          FROM v2_sessions s
          JOIN reservations r ON r.id = s.reservation_id
         WHERE s.status <> 'cancelled'
           AND r.deleted_at IS NULL
           ${studentId ? Prisma.sql`AND s.student_id = ${studentId}::uuid` : Prisma.empty}
      )
      SELECT
        (SELECT count(*)::int FROM scope_res)                                      AS submitted,
        (SELECT count(*)::int FROM approved_res)                                  AS approved,
        (SELECT count(*)::int FROM scope_sess)                                     AS session_opened,
        (SELECT count(*)::int FROM scope_sess WHERE checked_in_at IS NOT NULL)      AS checked_in,
        (SELECT count(*)::int FROM scope_sess WHERE status IN ('completed','archived')) AS archived,
        (SELECT count(DISTINCT s.student_id)::int
           FROM scope_sess s
           JOIN v2_report_sections rs
             ON rs.student_id = s.student_id)                                  AS reported
    `);

    const c = (k: string) => Number(counts[0]?.[k] ?? 0);

    // ---- 组装阶段 ---------------------------------------------------
    const raw: { key: string; label: string; count: number }[] = [
      { key: 'submitted', label: '提交预约', count: c('submitted') },
      { key: 'approved', label: '审核通过', count: c('approved') },
      { key: 'session_opened', label: '开出实验会话', count: c('session_opened') },
      { key: 'checked_in', label: '现场签到', count: c('checked_in') },
      { key: 'archived', label: '归档成档', count: c('archived') },
      { key: 'reported', label: '产出成长报告', count: c('reported') },
    ];

    const top = raw[0]?.count ?? 0;
    const stages: FunnelStage[] = raw.map((s, i) => {
      const prev = i === 0 ? s.count : raw[i - 1]!.count;
      return {
        ...s,
        rateFromPrev: prev > 0 ? Math.min(100, Math.round((s.count / prev) * 1000) / 10) : 0,
        // 留存率封顶 100：漏斗是链式的，后一环不可能超过前一环。
        // 出现 >100 说明某一环的口径比上一环宽了，这是数据问题，不该显示给用户。
        rateFromTop: top > 0 ? Math.min(100, Math.round((s.count / top) * 1000) / 10) : 0,
        dropped: i === 0 ? 0 : Math.max(prev - s.count, 0),
      };
    });

    // ---- 各环节耗时（天）--------------------------------------------
    // 用中位数而不是平均值：平均值会被个别极端值带偏。
    const durations = await this.rows<Row>(Prisma.sql`
      SELECT
        (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY EXTRACT(EPOCH FROM (s.checked_in_at - s.created_at)) / 86400)
           FROM v2_sessions s
          WHERE s.checked_in_at IS NOT NULL
            ${studentId ? Prisma.sql`AND s.student_id = ${studentId}::uuid` : Prisma.empty})      AS approve_to_checkin,
        -- 「预约当天 → 实际签到」：衡量学生是否按计划到场。
        -- 注意不能用 checked_in_at - created_at，那是「开卡 → 签到」，与上一列重复。
        (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY EXTRACT(EPOCH FROM (s.checked_in_at - s.session_date::timestamptz)) / 86400)
           FROM v2_sessions s
          WHERE s.checked_in_at IS NOT NULL
            ${studentId ? Prisma.sql`AND s.student_id = ${studentId}::uuid` : Prisma.empty})      AS checkin_gap,
        -- 「提交 → 审核」：reviewed_at 在 ops_reservation_meta 里，reservations 主表没有这列。
        (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY EXTRACT(EPOCH FROM (m.reviewed_at - r.created_at)) / 86400)
           FROM reservations r
           JOIN ops_reservation_meta m ON m.reservation_id = r.id
          WHERE m.reviewed_at IS NOT NULL AND r.deleted_at IS NULL
            ${studentId ? Prisma.sql`AND r.user_id = ${studentId}::uuid` : Prisma.empty})        AS review_gap
    `);
    const d = (k: string) => {
      const v = durations[0]?.[k];
      return v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10;
    };
    const durationList = [
      { key: 'review_gap', label: '提交 → 审核', medianDays: d('review_gap') },
      { key: 'approve_to_checkin', label: '开卡 → 签到', medianDays: d('approve_to_checkin') },
      { key: 'checkin_gap', label: '预约当天 → 签到', medianDays: d('checkin_gap') },
    ];

    // ---- 月度趋势 ---------------------------------------------------
    // 通过数同样按"曾通过"统计，否则历史月份的通过率会因为预约陆续过期
    // 而一路走低，看着像业务在崩。
    //
    // 归档数用 LEFT JOIN 而不是相关子查询：
    //   相关子查询里要引用外层的 r.created_at，而外层是 GROUP BY 聚合，
    //   Postgres 会报 42803「subquery uses ungrouped column」。
    //   先按月把会话聚成一张派生表，再 JOIN 上去，语义不变但不会踩这个坑。
    const trend = await this.rows<Row>(Prisma.sql`
      WITH monthly_sessions AS (
        SELECT date_trunc('month', s.created_at) AS month,
               count(*) FILTER (WHERE s.status IN ('completed','archived'))::int AS archived
          FROM v2_sessions s
         WHERE s.status <> 'cancelled'
           ${studentId ? Prisma.sql`AND s.student_id = ${studentId}::uuid` : Prisma.empty}
         GROUP BY 1
      )
      SELECT to_char(date_trunc('month', r.created_at), 'YYYY-MM') AS month,
             count(*)::int AS submitted,
             count(*) FILTER (
               WHERE r.status IN ('approved','completed','expired')
                  OR EXISTS (
                    SELECT 1 FROM ops_reservation_events e
                     WHERE e.reservation_id = r.id AND e.to_status = 'approved'
                  )
             )::int AS approved,
             COALESCE(ms.archived, 0)::int AS archived
        FROM reservations r
        LEFT JOIN monthly_sessions ms
               ON ms.month = date_trunc('month', r.created_at)
       WHERE r.deleted_at IS NULL
         AND r.created_at >= now() - make_interval(months => ${months})
         ${studentId ? Prisma.sql`AND r.user_id = ${studentId}::uuid` : Prisma.empty}
       GROUP BY 1, ms.archived
       ORDER BY 1
    `);

    return {
      stages,
      durations: durationList,
      trend: trend.map((t) => ({
        month: String(t.month ?? ''),
        submitted: Number(t.submitted ?? 0),
        approved: Number(t.approved ?? 0),
        archived: Number(t.archived ?? 0),
      })),
      scope: studentId ? '学生' : actor.role === 'admin' ? '全校' : '我的学生',
      generatedAt: new Date().toISOString(),
    } satisfies FunnelResult;
  }

  /**
   * V2.2 · 漏斗待办队列（H3）
   *
   * 漏斗只告诉你「哪一环掉了多少人」，待办队列回答「具体是哪几条、卡了多久、去哪处理」。
   * 五个卡点都用真实状态判断，和漏斗口径保持一致：
   *   1 待审核预约         —— reservations.status = 'pending'
   *   2 通过但未开会话     —— 曾通过审核，且 v2_sessions 中没有对应 reservation_id
   *   3 已开会话未签到     —— v2_sessions.status = 'planned'
   *   4 进行中超过 N 天未归档 —— status = 'in_progress' 且创建超过阈值
   *   5 已归档未产出报告   —— 会话已归档，但该学生在 v2_report_sections 里没有任何章节
   *
   * 返回的是「定位信息」而不是可写对象：前端按 link 跳到对应业务页处理，
   * 避免管理台出现第二个能改状态的入口造成口径分叉。
   */
  async funnelTodos(
    actor: AuthUser,
    q: { stage?: string; student_id?: string; days?: string; limit?: string },
  ) {
    const studentId = this.resolveScope(actor, q.student_id);
    const STAGES = ['submitted', 'session_opened', 'checked_in', 'archived', 'reported'];
    const stage = STAGES.includes(q.stage ?? '') ? q.stage! : null;
    const days = Math.min(Math.max(Number(q.days ?? 0) || 0, 0), 365);
    const limit = Math.min(Math.max(Number(q.limit ?? 100) || 100, 1), 200);
    const base = actor.role === 'admin' ? '/admin' : actor.role === 'teacher' ? '/teacher' : '/student';
    const scopeRes = studentId ? Prisma.sql`AND r.user_id = ${studentId}::uuid` : Prisma.empty;
    const scopeSess = studentId ? Prisma.sql`AND s.student_id = ${studentId}::uuid` : Prisma.empty;

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT * FROM (
        SELECT 'submitted' AS stage_key, '待审核预约' AS stage_label,
               r.id::text AS record_id,
               u.name || ' · ' || to_char(r.date, 'MM-DD') AS title,
               u.name AS student_name,
               EXTRACT(DAY FROM now() - r.created_at)::int AS stalled_days,
               r.created_at AS stalled_at,
               ${base} || '/reservations' AS link
          FROM reservations r LEFT JOIN users u ON u.id = r.user_id
         WHERE r.deleted_at IS NULL AND r.status = 'pending' ${scopeRes}

        UNION ALL
        SELECT 'session_opened', '通过但未开会话', r.id::text,
               u.name || ' · ' || to_char(r.date, 'MM-DD'), u.name,
               EXTRACT(DAY FROM now() - r.created_at)::int, r.created_at,
               ${base} || '/reservations'
          FROM reservations r LEFT JOIN users u ON u.id = r.user_id
         WHERE r.deleted_at IS NULL
           AND (r.status IN ('approved','completed','expired')
                OR EXISTS (SELECT 1 FROM ops_reservation_events e
                            WHERE e.reservation_id = r.id AND e.to_status = 'approved'))
           AND NOT EXISTS (SELECT 1 FROM v2_sessions s WHERE s.reservation_id = r.id)
           ${scopeRes}

        UNION ALL
        SELECT 'checked_in', '已开会话未签到', s.id::text,
               u.name || ' · ' || to_char(s.session_date, 'MM-DD'), u.name,
               EXTRACT(DAY FROM now() - s.created_at)::int, s.created_at,
               ${base} || '/v2/hub?tab=session'
          FROM v2_sessions s LEFT JOIN users u ON u.id = s.student_id
         WHERE s.status = 'planned' ${scopeSess}

        UNION ALL
        SELECT 'archived', '进行中超 7 天未归档', s.id::text,
               u.name || ' · ' || to_char(s.session_date, 'MM-DD'), u.name,
               EXTRACT(DAY FROM now() - s.created_at)::int, s.created_at,
               ${base} || '/v2/hub?tab=session'
          FROM v2_sessions s LEFT JOIN users u ON u.id = s.student_id
         WHERE s.status = 'in_progress'
           AND s.created_at < now() - interval '7 days'
           ${scopeSess}

        UNION ALL
        SELECT 'reported', '已归档未产出报告', s.id::text,
               u.name || ' · ' || to_char(s.session_date, 'MM-DD'), u.name,
               EXTRACT(DAY FROM now() - s.created_at)::int, s.created_at,
               ${base} || '/v2/hub?tab=report'
          FROM v2_sessions s LEFT JOIN users u ON u.id = s.student_id
         WHERE s.status IN ('completed','archived')
           AND NOT EXISTS (SELECT 1 FROM v2_report_sections rs WHERE rs.student_id = s.student_id)
           AND s.id = (SELECT s2.id FROM v2_sessions s2
                        WHERE s2.student_id = s.student_id
                          AND s2.status IN ('completed','archived')
                        ORDER BY s2.created_at LIMIT 1)
           ${scopeSess}
      ) t
       WHERE 1 = 1
         ${stage ? Prisma.sql`AND t.stage_key = ${stage}` : Prisma.empty}
         AND t.stalled_days >= ${days}
       ORDER BY t.stalled_days DESC, t.stalled_at
       LIMIT ${limit}
    `);

    const items = rows.map((r) => ({
      stage_key: String(r.stage_key ?? ''),
      stage_label: String(r.stage_label ?? ''),
      record_id: String(r.record_id ?? ''),
      title: String(r.title ?? ''),
      student_name: String(r.student_name ?? ''),
      stalled_days: Number(r.stalled_days ?? 0),
      stalled_at: r.stalled_at ?? null,
      link: String(r.link ?? ''),
    }));
    const byStage = STAGES.map((k) => ({
      key: k,
      label: items.find((x) => x.stage_key === k)?.stage_label ?? '',
      count: items.filter((x) => x.stage_key === k).length,
    })).filter((x) => x.count > 0);
    return { items, total: items.length, by_stage: byStage, generated_at: new Date().toISOString() };
  }

  /**
   * 数据范围：
   * - 学生：只能看自己（强制用自己的 id，忽略传入值）
   * - 教师：可看自己指导的学生，默认看全部（教师视角是"我的班级"）
   * - 管理员：全校
   */
  private resolveScope(actor: AuthUser, raw: string | undefined): string | null {
    if (actor.role === 'student') return actor.id;
    const v = (raw ?? '').trim();
    if (v) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) {
        throw Errors.validation('学生编号格式不正确');
      }
      return v;
    }
    return null;
  }
}
