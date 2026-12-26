import { Injectable, Optional } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { Prisma } from '../../generated/prisma';
import { Errors } from '../../common/errors/app-error';
import { mapPgError } from '../../common/errors/pg-error';
import { AuthUser } from '../../common/guards/auth.types';
import { PrismaService } from '../../common/prisma/prisma.service';
import { currentSchoolYear } from './v2-rubric-presets';
import { GrowthPipelineService } from './growth-pipeline.service';
import { UploadsService } from '../uploads/uploads.service';
import { SafetyCheckService } from './safety-check.service';
import { YearArchiveGuard, assertYearWritable, assertEntityYearWritable } from './year-archive.guard';
import { rankSlotScores } from './slot-recommend';

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

const SESSION_STATUS = ['planned', 'in_progress', 'completed', 'archived', 'cancelled'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 现场照片：单次签到最多 10 张，key 必须是上传接口返回的 UUID。 */
const MAX_CHECKIN_IMAGES = 10;

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function clamp(v: unknown, min: number, max: number, fallback: number): number {
  return Math.min(max, Math.max(min, num(v, fallback)));
}
function str(v: unknown, max = 500): string {
  return String(v ?? '').slice(0, max).trim();
}

/**
 * V2.0 正式版 · 成长套件后端（灵感 1–7）
 *
 * 一句话：把「事务线」和「成长线」真正接上，并补齐管理者、教师、家长三个视角。
 *
 * 覆盖：
 *   1 一单到底   —— 实验会话（签到 → 证据 → 归档）
 *   2 成长时间线 —— 按学期聚合的成长时间线 + 学期快照（只跟自己比）
 *   3 数字孪生   —— 今日看板 / 使用率热力 / 设备台账 / 危化品领用
 *   4 课题流程化 —— 选题→开题→中期→结题 状态机 + 共建一键立项
 *   5 轻教研     —— 量规库 / 评语库 / AI 描述性评语
 *   6 家校展示   —— 学期简报订阅 / 成果证据链 / 实验室二维码
 *   7 数据治理   —— 审计时间线 / 学年归档 / 一键导出成长档案
 *
 * 权限口径（全文件统一）：
 *   - 学生：只能读写自己的数据；
 *   - 教师：管理自己带的班（本期按全校读写，班级维度过滤放在查询参数）；
 *   - 管理员：全校 + 学年归档 + 导出。
 */
@Injectable()
export class GrowthSuiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: GrowthPipelineService,
    private readonly uploads: UploadsService,
    private readonly safety: SafetyCheckService,
    @Optional() private readonly yearGuard?: YearArchiveGuard,
  ) {}

  /**
   * 裸 SQL 执行入口。
   *
   * 这里必须做 PG 错误映射：整套成长套件都是 $queryRaw / $executeRaw，
   * 不经过 Prisma 的模型层，唯一约束、外键、CHECK 违例会直接冒成 500。
   * V2.1 实测就踩到了：重复创建同名同版本的自建量规，
   * 唯一索引 v2_custom_rubrics_version_uq 触发 23505，用户看到的是
   * 「服务器内部错误」，而实际只需要一句「同名同版本的量规已存在」。
   */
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

  /** 学生只能操作自己的数据；教师/管理员可指定任意学生。 */
  private resolveStudent(actor: AuthUser, raw: unknown): string {
    if (actor.role === 'student') return actor.id;
    const v = str(raw, 64);
    if (!v) throw Errors.validation('请先选择学生');
    return v;
  }

  /**
   * 平台共享资源的写权限闸：只有教师与管理员能改。
   *
   * 这类资源（评语库 / 自建量规 / 实验室设备台账）是面向全校沉淀的公共内容，
   * 不是某个学生自己的数据。学生的权限口径是「只能读写自己的数据」，
   * 所以这些表对学生一律只读。
   *
   * 之前这些方法一个角色判断都没有，学生拿个 id 就能删掉教师沉淀的内容，
   * 甚至带 id 改写别人的记录——写操作直接落到库里，没有任何拦截。
   */
  private assertStaff(actor: AuthUser, message: string): void {
    if (actor.role === 'student') throw Errors.forbidden(message);
  }

  // ==========================================================
  // 灵感 1 · 一单到底：实验会话
  // ==========================================================

  /** 会话列表：学生看自己的，教师/管理员看全校或按学生过滤。 */
  async listSessions(actor: AuthUser, q: Q) {
    const studentId = actor.role === 'student' ? actor.id : str(q.student_id, 64) || null;
    const status = str(q.status, 16);
    const from = str(q.from, 10);
    const to = str(q.to, 10);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.reservation_id::text, s.project_id::text, s.student_id::text,
             s.lab_id::text, s.session_date, s.status, s.checkin_token, s.checked_in_at,
             s.completed_at, s.conclusion, s.note, s.created_at,
             s.checkin_note, s.checkin_images, s.offline_merged,
             u.name AS student_name, u.class_name, l.name AS lab_name,
             (SELECT count(*) FROM v2_session_evidence e WHERE e.session_id = s.id)::int AS evidence_count
        FROM v2_sessions s
        LEFT JOIN users u ON u.id = s.student_id
        LEFT JOIN labs  l ON l.id = s.lab_id
       WHERE s.status <> 'cancelled'
         ${studentId ? Prisma.sql`AND s.student_id = ${studentId}::uuid` : Prisma.empty}
         ${status && status !== 'all' && SESSION_STATUS.includes(status) ? Prisma.sql`AND s.status = ${status}` : Prisma.empty}
         ${from ? Prisma.sql`AND s.session_date >= ${from}::date` : Prisma.empty}
         ${to ? Prisma.sql`AND s.session_date <= ${to}::date` : Prisma.empty}
       ORDER BY s.session_date DESC, s.created_at DESC
       LIMIT 300
    `);
    return { items: rows };
  }

  /** 会话详情：含证据链。 */
  async sessionDetail(actor: AuthUser, id: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.reservation_id::text, s.project_id::text, s.student_id::text,
             s.lab_id::text, s.session_date, s.status, s.checkin_token, s.checked_in_at,
             s.completed_at, s.conclusion, s.note, s.created_at,
             s.checkin_note, s.checkin_images, s.offline_merged,
             u.name AS student_name, u.class_name, l.name AS lab_name
        FROM v2_sessions s
        LEFT JOIN users u ON u.id = s.student_id
        LEFT JOIN labs  l ON l.id = s.lab_id
       WHERE s.id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && str(row.student_id) !== actor.id) {
      throw Errors.forbidden('只能查看自己的实验会话');
    }
    const evidence = await this.rows<Row>(Prisma.sql`
      SELECT e.id::text, e.evidence_type, e.ref_id::text, e.title, e.note, e.created_at,
             u.name AS created_by_name
        FROM v2_session_evidence e
        LEFT JOIN users u ON u.id = e.created_by
       WHERE e.session_id = ${id}::uuid
       ORDER BY e.created_at
    `);
    return { session: row, evidence };
  }

  /**
   * V2.2 · 现场证据（H2）：把签到请求里的文字备注、现场照片 key、弱网补传标记
   * 整理成可安全入库的值。
   *
   * 图片 key 只允许 UUID，且必须在 media_objects 里确实是图片；学生只能引用自己
   * 上传的照片。非法 key 直接丢掉而不是报错——现场不能因为一张坏图签不了到。
   */
  private async checkinPayload(actor: AuthUser, body: Row): Promise<{
    note: string | null;
    images: string[];
    offlineMerged: boolean;
  }> {
    const note = str(body.checkin_note, 2000) || null;
    const raw = Array.isArray(body.checkin_images) ? body.checkin_images : [];
    const keys = [...new Set(raw.map((x) => String(x ?? '').trim()).filter((x) => UUID_RE.test(x)))]
      .slice(0, MAX_CHECKIN_IMAGES);
    let images: string[] = [];
    if (keys.length) {
      const found = await this.prisma.mediaObject.findMany({
        where: { storageKey: { in: keys } },
        select: { storageKey: true, detectedType: true, ownerId: true },
      });
      const valid = new Set(
        found
          .filter((m) => m.detectedType.startsWith('image/') && (actor.role !== 'student' || m.ownerId === actor.id))
          .map((m) => m.storageKey),
      );
      images = keys.filter((k) => valid.has(k));
    }
    return { note, images, offlineMerged: body.offline_merged === true };
  }

  private checkinSet(p: { note: string | null; images: string[]; offlineMerged: boolean }): Prisma.Sql {
    const imagesSql = p.images.length
      ? Prisma.sql`ARRAY[${Prisma.join(p.images)}]::TEXT[]`
      : Prisma.sql`'{}'::TEXT[]`;
    return Prisma.sql`checkin_note = ${p.note}, checkin_images = ${imagesSql}, offline_merged = ${p.offlineMerged}`;
  }

  /** 签到：学生扫现场二维码（带 checkin_token）确认到场，可同时带文字备注与现场照片。 */
  async checkin(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'session', id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.student_id::text, s.status, s.checkin_token, s.session_date
        FROM v2_sessions s WHERE s.id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && str(row.student_id) !== actor.id) {
      throw Errors.forbidden('只能为自己的会话签到');
    }
    if (str(row.status) !== 'planned') throw Errors.conflict('该会话已签到或已结束');
    // 校验现场码，防止只凭会话 id 就签到。
    const token = str(body.checkin_token, 64);
    if (!token || token !== str(row.checkin_token)) throw Errors.forbidden('签到码不正确');
    const payload = await this.checkinPayload(actor, body);
    const set = this.checkinSet(payload);
    await this.exec(Prisma.sql`
      UPDATE v2_sessions SET status='in_progress', checked_in_at=now(), ${set}, updated_at=now()
       WHERE id = ${id}::uuid AND status='planned'
    `);
    return {
      ok: true,
      status: 'in_progress',
      checkin_note: payload.note,
      checkin_images: payload.images,
      offline_merged: payload.offlineMerged,
    };
  }

  /** 教师扫码代签（现场核验用）：凭签到码找到会话并确认到场，同样支持备注与照片。 */
  async checkinByToken(actor: AuthUser, body: Row) {
    const token = str(body.checkin_token, 64);
    if (!token) throw Errors.validation('缺少签到码');
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.student_id::text, s.status, s.session_date,
             u.name AS student_name, l.name AS lab_name
        FROM v2_sessions s
        LEFT JOIN users u ON u.id = s.student_id
        LEFT JOIN labs  l ON l.id = s.lab_id
       WHERE s.checkin_token = ${token}
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('签到码无效');
    if (str(row.status) !== 'planned') throw Errors.conflict('该会话已签到或已结束');
    const payload = await this.checkinPayload(actor, body);
    const set = this.checkinSet(payload);
    await this.exec(Prisma.sql`
      UPDATE v2_sessions SET status='in_progress', checked_in_at=now(), ${set}, updated_at=now()
       WHERE id = ${str(row.id)}::uuid AND status='planned'
    `);
    return { ok: true, session: row, checkin_images: payload.images, offline_merged: payload.offlineMerged };
  }

  /** H2 · 上传现场照片，返回只在本接口可读的 key；签到时把 key 数组一起提交才算入档。 */
  async saveCheckinImage(actor: AuthUser, sessionId: string, file?: Express.Multer.File) {
    if (!file) throw Errors.validation('缺少文件');
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, student_id::text FROM v2_sessions WHERE id = ${sessionId}::uuid
    `);
    const s = rows[0];
    if (!s) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && str(s.student_id) !== actor.id) {
      throw Errors.forbidden('只能为自己的会话上传现场照片');
    }
    const saved = await this.uploads.save(actor, file);
    if (!String(saved.detected_type).startsWith('image/')) {
      throw Errors.validation('现场照片只支持图片格式');
    }
    return {
      key: saved.storage_key,
      url: `/api/v1/v2-ext/suite/checkin-images/${saved.storage_key}`,
      size_bytes: saved.size_bytes,
    };
  }

  /** H2 · 读取现场照片：比公开的 /uploads/:key 多一道登录与归属校验。 */
  async readCheckinImage(actor: AuthUser, key: string) {
    if (!UUID_RE.test(key)) throw Errors.notFound('文件不存在');
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.student_id::text
        FROM v2_sessions s
       WHERE ${key} = ANY(s.checkin_images)
    `);
    const visible = rows.some((r) => actor.role !== 'student' || str(r.student_id) === actor.id);
    if (!visible) {
      // 刚上传、还没跟着签到提交时，允许上传者本人预览。
      const mo = await this.prisma.mediaObject.findUnique({
        where: { storageKey: key },
        select: { ownerId: true },
      });
      if (!mo || mo.ownerId !== actor.id) throw Errors.notFound('文件不存在');
    }
    return this.uploads.read(key);
  }

  /** 结束会话并归档进课题档案：会话是终点，档案是归档。 */
  async completeSession(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'session', id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.student_id::text, s.project_id::text, s.status, s.session_date,
             s.reservation_id::text, u.name AS student_name
        FROM v2_sessions s LEFT JOIN users u ON u.id = s.student_id
       WHERE s.id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && str(row.student_id) !== actor.id) {
      throw Errors.forbidden('只能结束自己的会话');
    }
    if (!['planned', 'in_progress'].includes(str(row.status))) {
      throw Errors.conflict('该会话已结束');
    }
    // V2.4 安全检查阻断：阻断项没全部确认时不允许归档。
    // 这是整套安全检查存在的意义所在——不然它就只是一个可以跳过的表单。
    const pending = await this.safety.blockingPending(id);
    if (pending > 0) {
      throw Errors.conflict(
        `还有 ${pending} 项安全检查未确认，完成后才能归档`,
      );
    }
    const conclusion = str(body.conclusion, 2000);
    await this.exec(Prisma.sql`
      UPDATE v2_sessions
         SET status='archived', completed_at=now(), conclusion=${conclusion || null},
             closed_by=${actor.id}::uuid, updated_at=now()
       WHERE id = ${id}::uuid
    `);

    // 归档：把会话结论写成一条实验档案版本，让课题档案里能看到这次实验。
    const projectId = str(row.project_id);
    if (projectId) {
      const last = await this.rows<{ version_no: number }>(Prisma.sql`
        SELECT COALESCE(MAX(version_no), 0) AS version_no
          FROM v2_experiment_records WHERE project_id = ${projectId}::uuid
      `);
      const nextNo = num(last[0]?.version_no, 0) + 1;
      const rec = await this.rows<{ id: string }>(Prisma.sql`
        INSERT INTO v2_experiment_records
          (project_id, version_no, lab_id, reservation_id, question, plan, reflection,
           happened_at, created_by, created_at, updated_at)
        VALUES (${projectId}::uuid, ${nextNo},
                (SELECT lab_id FROM v2_sessions WHERE id = ${id}::uuid),
                ${str(row.reservation_id) || null}::uuid,
                ${'实验会话归档'},
                ${str(body.plan, 4000) || null},
                ${conclusion || null},
                (SELECT session_date FROM v2_sessions WHERE id = ${id}::uuid),
                ${actor.id}::uuid, now(), now())
        RETURNING id::text
      `);
      // 会话与档案互相引用，形成闭环证据。
      await this.exec(Prisma.sql`
        INSERT INTO v2_session_evidence (session_id, evidence_type, ref_id, title, note, created_by, created_at)
        VALUES (${id}::uuid, 'record', ${str(rec[0]?.id) || null}::uuid,
                '实验档案 v' || ${nextNo}::text, ${conclusion || null}, ${actor.id}::uuid, now())
        ON CONFLICT DO NOTHING
      `);
    }
    return { ok: true, status: 'archived' };
  }

  /** 挂证据到会话：随手记 / 实验档案 / 附件 / 教师批注。 */
  async attachEvidence(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'session', id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.student_id::text FROM v2_sessions s WHERE s.id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('会话不存在');
    if (actor.role === 'student' && str(row.student_id) !== actor.id) {
      throw Errors.forbidden('只能给自己的会话挂证据');
    }
    const type = str(body.evidence_type, 16) || 'note';
    if (!['record', 'quick', 'attachment', 'assessment', 'note'].includes(type)) {
      throw Errors.validation('证据类型不正确');
    }
    const title = str(body.title, 200);
    if (!title) throw Errors.validation('请填写证据标题');
    await this.exec(Prisma.sql`
      INSERT INTO v2_session_evidence (session_id, evidence_type, ref_id, title, note, created_by, created_at)
      VALUES (${id}::uuid, ${type}, ${str(body.ref_id, 64) || null}::uuid,
              ${title}, ${str(body.note, 2000) || null}, ${actor.id}::uuid, now())
    `);
    return { ok: true };
  }

  /** 为预约补开一个会话（自动流程失败时的人工兜底）。 */
  async ensureSessionByReservation(actor: AuthUser, reservationId: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text, r.user_id::text, r.lab_id::text, r.date, r.status,
             u.role, u.name AS student_name, l.name AS lab_name
        FROM reservations r JOIN users u ON u.id = r.user_id
        LEFT JOIN labs l ON l.id = r.lab_id
       WHERE r.id = ${reservationId}::uuid AND r.deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('预约不存在');
    if (str(row.role) !== 'student') throw Errors.validation('仅学生预约会自动生成实验会话');
    if (!['approved', 'completed'].includes(str(row.status))) {
      throw Errors.conflict('仅已通过的预约可生成实验会话');
    }
    // 复用统一流水线，保证幂等与课题复用逻辑只有一处。
    const out = await this.pipeline.ensureSessionForReservation({
      reservationId,
      studentId: str(row.user_id),
      labId: str(row.lab_id),
      date: new Date(str(row.date)),
      labName: str(row.lab_name) || null,
    });
    if (!out) throw Errors.internal('生成实验会话失败');
    const detail = await this.rows<Row>(Prisma.sql`
      SELECT id::text, checkin_token, status FROM v2_sessions WHERE id = ${out.sessionId}::uuid
    `);
    return {
      ok: true,
      id: out.sessionId,
      project_id: out.projectId,
      created: out.created,
      checkin_token: str(detail[0]?.checkin_token),
      status: str(detail[0]?.status),
    };
  }

  // ==========================================================
  // 灵感 2 · 成长时间线与学期快照
  // ==========================================================

  /**
   * 成长时间线：把散落在各表里的成长痕迹聚合成一条时间轴。
   * 只跟自己比：返回本人相关的证据，不做跨学生排名。
   */
  async timeline(actor: AuthUser, q: Q) {
    const studentId = this.resolveStudent(actor, q.student_id);
    const year = str(q.school_year, 16) || currentSchoolYear();
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT * FROM (
        SELECT r.happened_at::text AS happened_at, 'record' AS kind,
               COALESCE(NULLIF(r.question,''), NULLIF(r.plan,''), '实验档案') AS title,
               r.id::text AS ref_id, r.project_id::text AS project_id,
               p.title AS project_title,
               (CASE WHEN r.failure_note IS NOT NULL AND r.failure_note <> '' THEN 1 ELSE 0 END) AS has_failure
          FROM v2_experiment_records r
          JOIN v2_projects p ON p.id = r.project_id
         WHERE r.deleted_at IS NULL AND p.deleted_at IS NULL
           AND p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year}
        UNION ALL
        SELECT s.session_date::text, 'session', '实验会话 · ' || COALESCE(l.name,'实验室'), s.id::text,
               s.project_id::text, p.title,
               CASE WHEN s.conclusion IS NOT NULL AND s.conclusion <> '' THEN 1 ELSE 0 END
          FROM v2_sessions s
          LEFT JOIN labs l ON l.id = s.lab_id
          LEFT JOIN v2_projects p ON p.id = s.project_id
         WHERE s.student_id = ${studentId}::uuid AND s.status <> 'cancelled'
        UNION ALL
        SELECT sr.administered_at::text, 'scale',
               '量表 · ' || sr.instrument || '（' || (CASE WHEN sr.round='post' THEN '后测' ELSE '前测' END) || '）',
               sr.id::text, NULL, NULL, 0
          FROM v2_scale_results sr
         WHERE sr.student_id = ${studentId}::uuid AND sr.school_year = ${year}
        UNION ALL
        SELECT c.created_at::text, 'cobuild',
               '共建贡献 · ' || COALESCE(c.title, c.post_type), c.id::text, NULL, NULL, 0
          FROM v2_cobuild_posts c
         WHERE c.author_id = ${studentId}::uuid AND c.deleted_at IS NULL
        UNION ALL
        SELECT a.created_at::text, 'assessment', '教师评价 · ' || COALESCE(a.assessor_role,'教师'),
               a.id::text, a.project_id::text, p.title, 0
          FROM v2_assessments a
          LEFT JOIN v2_projects p ON p.id = a.project_id
         WHERE a.assessor_id = ${studentId}::uuid AND a.school_year = ${year}
      ) t
      WHERE t.happened_at IS NOT NULL
      ORDER BY t.happened_at DESC
      LIMIT 400
    `);
    const snapshots = await this.rows<Row>(Prisma.sql`
      SELECT id::text, school_year, term, dimensions, projects, records, scales,
             contributions, reflections, snapshot_at
        FROM v2_snapshots WHERE student_id = ${studentId}::uuid
       ORDER BY school_year DESC, term DESC LIMIT 8
    `);
    return { student_id: studentId, school_year: year, items: rows, snapshots };
  }

  /** 生成学期快照：只统计自己的成长量，不给总分不排名。 */
  async createSnapshot(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const year = str(body.school_year, 16) || currentSchoolYear();
    await assertYearWritable(this.yearGuard, year);
    const term = str(body.term, 8) || '上';
    const counts = await this.rows<Row>(Prisma.sql`
      SELECT
        (SELECT count(*) FROM v2_projects p
          WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND p.deleted_at IS NULL)::int AS projects,
        (SELECT count(*) FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
          WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year}
            AND r.deleted_at IS NULL)::int AS records,
        (SELECT count(*) FROM v2_scale_results s
          WHERE s.student_id = ${studentId}::uuid AND s.school_year = ${year})::int AS scales,
        (SELECT count(*) FROM v2_cobuild_posts c
          WHERE c.author_id = ${studentId}::uuid AND c.deleted_at IS NULL)::int AS contributions,
        (SELECT count(*) FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
          WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year}
            AND r.deleted_at IS NULL AND r.failure_note IS NOT NULL AND r.failure_note <> '')::int AS reflections
    `);
    const c = counts[0] ?? {};
    const dims = await this.rows<Row>(Prisma.sql`
      SELECT a.dimension_scores, a.round, a.created_at
        FROM v2_assessments a
       WHERE a.assessor_id = ${studentId}::uuid AND a.school_year = ${year}
       ORDER BY a.created_at DESC LIMIT 20
    `);
    // 只取等级序列（不给总分），与报告页六维雷达口径一致。
    const levels = dims.map((d) => ({
      round: str(d.round),
      scores: d.dimension_scores,
      at: d.created_at,
    }));
    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_snapshots
        (student_id, school_year, term, dimensions, projects, records, scales, contributions, reflections, snapshot_at)
      VALUES (${studentId}::uuid, ${year}, ${term}, ${JSON.stringify(levels)}::jsonb,
              ${num(c.projects)}, ${num(c.records)}, ${num(c.scales)}, ${num(c.contributions)}, ${num(c.reflections)}, now())
      ON CONFLICT (student_id, school_year, term)
      DO UPDATE SET dimensions = EXCLUDED.dimensions, projects = EXCLUDED.projects,
                    records = EXCLUDED.records, scales = EXCLUDED.scales,
                    contributions = EXCLUDED.contributions, reflections = EXCLUDED.reflections,
                    snapshot_at = now()
      RETURNING id::text
    `);
    return { ok: true, id: str(out[0]?.id) };
  }

  // ==========================================================
  // 灵感 3 · 实验室数字孪生
  // ==========================================================

  /** 今日看板：哪间在用、谁在用、今天还有多少预约。 */
  async labBoard(actor: AuthUser, q: Q) {
    const day = str(q.date, 10) || new Date().toISOString().slice(0, 10);
    const labs = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text, l.name, l.room_code, l.campus, l.building, l.open_status,
             (SELECT count(*) FROM reservations r
               WHERE r.lab_id = l.id AND r.deleted_at IS NULL AND r.date = ${day}::date
                 AND r.status IN ('pending','approved','completed'))::int AS today_total,
             (SELECT count(*) FROM reservations r
               WHERE r.lab_id = l.id AND r.deleted_at IS NULL AND r.date = ${day}::date
                 AND r.status = 'approved')::int AS today_approved,
             (SELECT u.name FROM reservations r JOIN users u ON u.id = r.user_id
               WHERE r.lab_id = l.id AND r.deleted_at IS NULL AND r.date = ${day}::date
                 AND r.status = 'approved' ORDER BY r.starts_at LIMIT 1) AS current_user,
             (SELECT count(*) FROM v2_lab_equipment e
               WHERE e.lab_id = l.id AND e.status <> 'retired')::int AS equipment_count
        FROM labs l
       WHERE l.deleted_at IS NULL
       ORDER BY l.room_code
    `);
    const upcoming = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text, r.date, r.starts_at, r.ends_at, r.status,
             u.name AS user_name, u.class_name, l.name AS lab_name, l.room_code
        FROM reservations r
        JOIN users u ON u.id = r.user_id
        JOIN labs  l ON l.id = r.lab_id
       WHERE r.deleted_at IS NULL AND r.date = ${day}::date AND r.status IN ('pending','approved')
       ORDER BY r.starts_at
       LIMIT 100
    `);
    // 异常占用：已批准但开始时间早于现在 2 小时且未完成
    const anomalies = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text, r.date, r.starts_at, r.status, u.name AS user_name, l.name AS lab_name
        FROM reservations r
        JOIN users u ON u.id = r.user_id
        JOIN labs  l ON l.id = r.lab_id
       WHERE r.deleted_at IS NULL AND r.status = 'approved'
         AND r.date <= ${day}::date
         AND (r.starts_at + interval '2 hours') < now()
         AND NOT EXISTS (SELECT 1 FROM ops_reservation_meta m
                          WHERE m.reservation_id = r.id AND m.completed_at IS NOT NULL)
       ORDER BY r.starts_at LIMIT 50
    `);
    return { date: day, labs, upcoming, anomalies };
  }

  /** 使用率热力图：近 N 天 × 每间实验室的预约占用密度。 */
  async labHeatmap(actor: AuthUser, q: Q) {
    const days = clamp(q.days, 7, 90, 30);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text, l.name, l.room_code,
             COALESCE(x.cnt, 0)::int AS bookings,
             COALESCE(x.slots, 0)::int AS slot_hours
        FROM labs l
        LEFT JOIN (
          SELECT lab_id, count(*) AS cnt, COALESCE(SUM(EXTRACT(EPOCH FROM (ends_at - starts_at))/3600)::int, 0) AS slots
            FROM reservations
           WHERE deleted_at IS NULL AND status IN ('approved','completed')
             AND date >= (CURRENT_DATE - ${days}::int)
           GROUP BY lab_id
        ) x ON x.lab_id = l.id
       WHERE l.deleted_at IS NULL
       ORDER BY bookings DESC
    `);
    const daily = await this.rows<Row>(Prisma.sql`
      SELECT date::text, count(*)::int AS bookings
        FROM reservations
       WHERE deleted_at IS NULL AND status IN ('approved','completed')
         AND date >= (CURRENT_DATE - ${days}::int)
       GROUP BY date ORDER BY date
    `);
    return { days, labs: rows, daily };
  }

  /**
   * 智能时段推荐（V2.9.5）：按该实验室近 N 天各节次的历史预约次数打分，
   * 把需求引导到冷门时段。只读派生，不改预约数据，与签到无关。
   * period_ids 是 UUID[]，用 unnest 展开后按节次聚合。
   */
  async recommendSlots(actor: AuthUser, q: Q) {
    const labId = str(q.lab_id, 64);
    if (!labId) throw Errors.validation('请选择实验室');
    const days = clamp(q.days, 7, 90, 30);
    // V2.9.7：以「全部启用节次」为基准 LEFT JOIN 历史预约次数。
    // 旧实现只统计出现在预约里的节次，冷启动（无任何历史预约）时返回空数组，
    // 前端拿不到任何标记 —— 这正是用户「看不到推荐时间」的根因。
    // 现在每个节次至少有 bookings=0 的基线，rankSlotScores 会把最空闲的节次标为推荐。
    const stats = await this.rows<Row>(Prisma.sql`
      SELECT p.id::text AS period_id,
             COUNT(r.id)::int AS bookings,
             p.sort_no
        FROM periods p
        LEFT JOIN (
          SELECT unnest(r.period_ids) AS pid, r.id
            FROM reservations r
           WHERE r.deleted_at IS NULL AND r.status IN ('approved','completed')
             AND r.lab_id = ${labId}::uuid
             AND r.date >= (CURRENT_DATE - ${days}::int)
        ) r ON r.pid = p.id
       WHERE p.deleted_at IS NULL
       GROUP BY p.id, p.sort_no
       ORDER BY p.sort_no ASC
    `);
    const ranked = rankSlotScores(
      stats.map((s) => ({
        period_id: String(s.period_id),
        bookings: Number(s.bookings) || 0,
        sort_no: Number(s.sort_no) || 0,
      })),
    );
    return { lab_id: labId, days, slots: ranked };
  }

  /** 设备台账 */
  async listEquipment(actor: AuthUser, q: Q) {
    const labId = str(q.lab_id, 64);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT e.id::text, e.lab_id::text, e.name, e.model, e.quantity, e.category,
             e.hazard_level, e.status, e.note, e.created_at, l.name AS lab_name
        FROM v2_lab_equipment e JOIN labs l ON l.id = e.lab_id
       ${labId ? Prisma.sql`WHERE e.lab_id = ${labId}::uuid` : Prisma.empty}
       ORDER BY l.room_code, e.name
       LIMIT 300
    `);
    return { items: rows };
  }

  async saveEquipment(actor: AuthUser, body: Row) {
    // 实验室设备台账是**全校共享**的资源（实验室看板），学生无权增删改。
    // 之前学生能建设备、能带 id 改别人的设备。
    this.assertStaff(actor, '实验室设备台账仅对教师与管理员开放');
    const labId = str(body.lab_id, 64);
    if (!labId) throw Errors.validation('请选择实验室');
    const name = str(body.name, 120);
    if (!name) throw Errors.validation('请填写设备名称');
    const id = str(body.id, 64);
    if (id) {
      await this.exec(Prisma.sql`
        UPDATE v2_lab_equipment SET name=${name}, model=${str(body.model, 80) || null},
               quantity=${clamp(body.quantity, 0, 9999, 1)},
               category=${str(body.category, 32) || 'general'},
               hazard_level=${str(body.hazard_level, 16) || 'none'},
               status=${str(body.status, 16) || 'available'},
               note=${str(body.note, 1000) || null}, updated_at=now()
         WHERE id = ${id}::uuid
      `);
      return { ok: true, id };
    }
    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_lab_equipment (lab_id, name, model, quantity, category, hazard_level, status, note, created_at, updated_at)
      VALUES (${labId}::uuid, ${name}, ${str(body.model, 80) || null},
              ${clamp(body.quantity, 0, 9999, 1)}, ${str(body.category, 32) || 'general'},
              ${str(body.hazard_level, 16) || 'none'}, ${str(body.status, 16) || 'available'},
              ${str(body.note, 1000) || null}, now(), now())
      RETURNING id::text
    `);
    return { ok: true, id: str(out[0]?.id) };
  }

  async deleteEquipment(actor: AuthUser, id: string) {
    // 与 saveEquipment 同理：全校共享台账，学生删不得。
    this.assertStaff(actor, '实验室设备台账仅对教师与管理员开放');
    await this.exec(Prisma.sql`DELETE FROM v2_lab_equipment WHERE id = ${id}::uuid`);
    return { ok: true };
  }

  /** 耗材 / 危化品领用归还 */
  async listConsumables(actor: AuthUser, q: Q) {
    const labId = str(q.lab_id, 64);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.lab_id::text, c.student_id::text, c.name, c.quantity, c.unit,
             c.action, c.is_hazardous, c.returned_at, c.note, c.created_at,
             l.name AS lab_name, u.name AS student_name, op.name AS operator_name
        FROM v2_consumable_logs c
        LEFT JOIN labs l ON l.id = c.lab_id
        LEFT JOIN users u ON u.id = c.student_id
        LEFT JOIN users op ON op.id = c.operator_id
       ${labId ? Prisma.sql`WHERE c.lab_id = ${labId}::uuid` : Prisma.empty}
       ORDER BY c.created_at DESC LIMIT 300
    `);
    // 未归还的危化品是安全闭环的关键
    const pending = await this.rows<Row>(Prisma.sql`
      SELECT c.id::text, c.name, c.quantity, c.unit, c.created_at, l.name AS lab_name, u.name AS student_name
        FROM v2_consumable_logs c
        LEFT JOIN labs l ON l.id = c.lab_id
        LEFT JOIN users u ON u.id = c.student_id
       WHERE c.is_hazardous AND c.returned_at IS NULL
       ORDER BY c.created_at LIMIT 100
    `);
    return { items: rows, pending_returns: pending };
  }

  async logConsumable(actor: AuthUser, body: Row) {
    const name = str(body.name, 120);
    if (!name) throw Errors.validation('请填写耗材名称');
    const isHazardous = body.is_hazardous === true || body.is_hazardous === 'true';
    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_consumable_logs
        (lab_id, student_id, session_id, name, quantity, unit, action, is_hazardous, operator_id, note, created_at)
      VALUES (${str(body.lab_id, 64) || null}::uuid, ${str(body.student_id, 64) || null}::uuid,
              ${str(body.session_id, 64) || null}::uuid, ${name}, ${num(body.quantity)},
              ${str(body.unit, 24) || '份'}, ${str(body.action, 16) === 'return' ? 'return' : 'take'},
              ${isHazardous}, ${actor.id}::uuid, ${str(body.note, 1000) || null}, now())
      RETURNING id::text
    `);
    return { ok: true, id: str(out[0]?.id) };
  }

  async returnConsumable(actor: AuthUser, id: string) {
    await this.exec(Prisma.sql`
      UPDATE v2_consumable_logs SET returned_at = now()
       WHERE id = ${id}::uuid AND returned_at IS NULL
    `);
    return { ok: true };
  }

  /** 安全须知签收 */
  async safetyAcks(actor: AuthUser, q: Q) {
    const labId = str(q.lab_id, 64);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT a.id::text, a.user_id::text, a.lab_id::text, a.version, a.acked_at,
             u.name AS user_name, u.class_name, l.name AS lab_name
        FROM v2_safety_acks a
        JOIN users u ON u.id = a.user_id
        JOIN labs  l ON l.id = a.lab_id
       ${labId ? Prisma.sql`WHERE a.lab_id = ${labId}::uuid` : Prisma.empty}
       ORDER BY a.acked_at DESC LIMIT 300
    `);
    return { items: rows };
  }

  async ackSafety(actor: AuthUser, body: Row) {
    const labId = str(body.lab_id, 64);
    if (!labId) throw Errors.validation('请选择实验室');
    const content = str(body.content_md, 8000);
    if (!content) throw Errors.validation('缺少安全须知内容');
    const version = str(body.version, 32) || 'v1';
    await this.exec(Prisma.sql`
      INSERT INTO v2_safety_acks (user_id, lab_id, version, content_md, acked_at)
      VALUES (${actor.id}::uuid, ${labId}::uuid, ${version}, ${content}, now())
      ON CONFLICT (user_id, lab_id, version) DO UPDATE SET acked_at = now(), content_md = EXCLUDED.content_md
    `);
    return { ok: true };
  }

  // ==========================================================
  // 灵感 4 · 课题流程化
  // ==========================================================

  async listStages(actor: AuthUser, q: Q) {
    const projectId = str(q.project_id, 64);
    if (!projectId) throw Errors.validation('缺少课题编号');
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.project_id::text, s.stage_key, s.stage_no, s.title, s.requirement,
             s.status, s.due_date, s.reviewer_id::text, s.review_note, s.submitted_at, s.reviewed_at,
             u.name AS reviewer_name, p.title AS project_title, p.owner_user_id::text
        FROM v2_project_stages s
        LEFT JOIN users u ON u.id = s.reviewer_id
        JOIN v2_projects p ON p.id = s.project_id
       WHERE s.project_id = ${projectId}::uuid
       ORDER BY s.stage_no
    `);
    if (actor.role === 'student') {
      const owner = rows[0] ? str(rows[0].owner_user_id) : '';
      if (owner !== actor.id) throw Errors.forbidden('只能查看自己课题的流程节点');
    }
    return { items: rows };
  }

  /** 立项：按模板给课题铺流程节点。 */
  async initStages(actor: AuthUser, projectId: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'project', projectId);
    const owner = await this.rows<Row>(Prisma.sql`
      SELECT owner_user_id::text, title FROM v2_projects
       WHERE id = ${projectId}::uuid AND deleted_at IS NULL
    `);
    const row = owner[0];
    if (!row) throw Errors.notFound('课题不存在');
    if (actor.role === 'student' && str(row.owner_user_id) !== actor.id) {
      throw Errors.forbidden('只能为自己的课题初始化流程');
    }
    const tplName = str(body.template, 64);
    const tpls = await this.rows<Row>(Prisma.sql`
      SELECT stage_key, title, requirement, sort_no FROM v2_stage_templates
       ${tplName ? Prisma.sql`WHERE name = ${tplName}` : Prisma.empty}
       ORDER BY sort_no
    `);
    if (tpls.length === 0) throw Errors.notFound('没有可用的阶段模板');
    for (const t of tpls) {
      await this.exec(Prisma.sql`
        INSERT INTO v2_project_stages
          (project_id, stage_key, stage_no, title, requirement, status, created_at, updated_at)
        VALUES (${projectId}::uuid, ${str(t.stage_key, 24)}, ${num(t.sort_no) + 1},
                ${str(t.title, 160)}, ${str(t.requirement, 2000) || null}, 'todo', now(), now())
        ON CONFLICT (project_id, stage_key, stage_no) DO NOTHING
      `);
    }
    return { ok: true, count: tpls.length };
  }

  async reviewStage(actor: AuthUser, id: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'stage', id);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.status, s.project_id::text, p.owner_user_id::text, p.title
        FROM v2_project_stages s JOIN v2_projects p ON p.id = s.project_id
       WHERE s.id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('流程节点不存在');
    const status = str(body.status, 16);
    if (!['todo', 'doing', 'submitted', 'passed', 'rejected'].includes(status)) {
      throw Errors.validation('节点状态不正确');
    }
    // 学生只能推进自己的节点到"已提交"；通过/驳回必须教师或管理员。
    if (actor.role === 'student') {
      if (str(row.owner_user_id) !== actor.id) throw Errors.forbidden('只能操作自己课题的节点');
      if (!['doing', 'submitted'].includes(status)) throw Errors.forbidden('无权审核节点');
    }
    await this.exec(Prisma.sql`
      UPDATE v2_project_stages
         SET status = ${status},
             submitted_at = CASE WHEN ${status} = 'submitted' THEN now() ELSE submitted_at END,
             reviewed_at = CASE WHEN ${status} IN ('passed','rejected') THEN now() ELSE reviewed_at END,
             reviewer_id = CASE WHEN ${status} IN ('passed','rejected') THEN ${actor.id}::uuid ELSE reviewer_id END,
             review_note = ${str(body.review_note, 2000) || null},
             updated_at = now()
       WHERE id = ${id}::uuid
    `);
    // 结题通过：课题状态推进
    if (status === 'passed' && str(row.title).includes('结题')) {
      await this.exec(Prisma.sql`
        UPDATE v2_projects SET status = 'closed', updated_at = now() WHERE id = ${str(row.project_id)}::uuid
      `);
    }
    return { ok: true };
  }

  /** 共建「课题库」一键立项：把一条共建内容变成课题档案。 */
  async promoteCobuild(actor: AuthUser, postId: string, body: Row) {
    await assertEntityYearWritable(this.yearGuard, 'cobuild', postId);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, post_type, title, body, author_id::text, class_name
        FROM v2_cobuild_posts WHERE id = ${postId}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('共建内容不存在');
    if (str(row.post_type) !== 'topic') throw Errors.validation('只有「课题库」类型可以一键立项');
    const studentId = actor.role === 'student' ? actor.id : str(body.student_id, 64) || str(row.author_id);
    const year = currentSchoolYear();
    const created = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_projects (title, summary, owner_user_id, class_name, school_year, source, status, created_at, updated_at)
      VALUES (${str(row.title, 160) || '未命名课题'}, ${str(row.body, 2000) || null},
              ${studentId}::uuid, ${str(row.class_name) || null}, ${year}, 'cobuild', 'active', now(), now())
      RETURNING id::text
    `);
    const projectId = str(created[0]?.id);
    if (!projectId) throw Errors.internal('立项失败');
    await this.exec(Prisma.sql`
      INSERT INTO v2_project_members (project_id, user_id, role_in_project)
      VALUES (${projectId}::uuid, ${studentId}::uuid, 'owner') ON CONFLICT DO NOTHING
    `);
    // 记一笔动态流，让来源可追溯
    await this.exec(Prisma.sql`
      INSERT INTO v2_activity_feed (actor_id, actor_name, module, action, title, target_type, target_id)
      VALUES (${actor.id}::uuid, ${actor.name}, 'projects', 'promote', ${`共建课题库立项：${str(row.title, 60)}`}, 'project', ${projectId}::uuid)
    `);
    // 自动铺流程节点
    await this.initStages(actor, projectId, {});
    return { ok: true, project_id: projectId };
  }

  async stageTemplates(_actor: AuthUser) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, name, stage_key, title, requirement, sort_no, is_default
        FROM v2_stage_templates ORDER BY sort_no
    `);
    return { items: rows };
  }

  // ==========================================================
  // 灵感 5 · 教师侧轻教研
  // ==========================================================

  async listComments(actor: AuthUser, q: Q) {
    const category = str(q.category, 32);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, category, content, dimension, use_count, author_name, created_at
        FROM v2_comment_library
       ${category && category !== 'all' ? Prisma.sql`WHERE category = ${category}` : Prisma.empty}
       ORDER BY use_count DESC, created_at DESC LIMIT 200
    `);
    return { items: rows };
  }

  async saveComment(actor: AuthUser, body: Row) {
    // 评语库是教师沉淀的**平台共享**资源（教师教研面板），学生无权写入。
    // 之前这里只校验了内容非空，学生能建能改；编辑时还能带 id 改别人的评语。
    this.assertStaff(actor, '评语库仅对教师与管理员开放');
    const content = str(body.content, 2000);
    if (!content) throw Errors.validation('评语内容不能为空');
    const id = str(body.id, 64);
    if (id) {
      await this.exec(Prisma.sql`
        UPDATE v2_comment_library SET content=${content}, category=${str(body.category, 32) || 'general'},
               dimension=${str(body.dimension, 32) || null}, updated_at=now()
         WHERE id = ${id}::uuid
      `);
      return { ok: true, id };
    }
    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_comment_library (category, content, dimension, author_id, author_name, created_at, updated_at)
      VALUES (${str(body.category, 32) || 'general'}, ${content}, ${str(body.dimension, 32) || null},
              ${actor.id}::uuid, ${actor.name}, now(), now())
      RETURNING id::text
    `);
    return { ok: true, id: str(out[0]?.id) };
  }

  async deleteComment(actor: AuthUser, id: string) {
    // 评语库是平台共享资源，学生删不得：之前这里只按 id 直接 DELETE，
    // 任何登录用户（含学生）都能删掉教师沉淀的评语。
    this.assertStaff(actor, '评语库仅对教师与管理员开放');
    await this.exec(Prisma.sql`DELETE FROM v2_comment_library WHERE id = ${id}::uuid`);
    return { ok: true };
  }

  /** 引用评语：使用次数 +1，方便沉淀「常用评语」。 */
  async useComment(actor: AuthUser, id: string) {
    await this.exec(Prisma.sql`
      UPDATE v2_comment_library SET use_count = use_count + 1, updated_at = now() WHERE id = ${id}::uuid
    `);
    return { ok: true };
  }

  async listCustomRubrics(_actor: AuthUser) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, name, version_label, framework_note, dimensions, status,
             author_name, reviewed_at, created_at
        FROM v2_custom_rubrics ORDER BY created_at DESC LIMIT 100
    `);
    return { items: rows };
  }

  async saveCustomRubric(actor: AuthUser, body: Row) {
    // 自建量规是教师教研的**平台共享**资源，学生无权写入。
    this.assertStaff(actor, '自建量规仅对教师与管理员开放');
    const name = str(body.name, 80);
    const version = str(body.version_label, 32);
    if (!name || !version) throw Errors.validation('量规名称与版本号不能为空');
    const dims = body.dimensions;
    if (!Array.isArray(dims) || dims.length === 0) throw Errors.validation('至少需要一个评分维度');
    const id = str(body.id, 64);
    if (id) {
      await this.exec(Prisma.sql`
        UPDATE v2_custom_rubrics SET name=${name}, framework_note=${str(body.framework_note, 1000) || null},
               dimensions=${JSON.stringify(dims)}::jsonb, updated_at=now()
         WHERE id = ${id}::uuid
      `);
      return { ok: true, id };
    }
    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_custom_rubrics (name, version_label, framework_note, dimensions, status, author_id, author_name, created_at, updated_at)
      VALUES (${name}, ${version}, ${str(body.framework_note, 1000) || null},
              ${JSON.stringify(dims)}::jsonb, ${str(body.status, 16) || 'draft'},
              ${actor.id}::uuid, ${actor.name}, now(), now())
      RETURNING id::text
    `);
    return { ok: true, id: str(out[0]?.id) };
  }

  async deleteCustomRubric(actor: AuthUser, id: string) {
    // 与 deleteComment 同理：平台共享量规，学生删不得。
    this.assertStaff(actor, '自建量规仅对教师与管理员开放');
    await this.exec(Prisma.sql`DELETE FROM v2_custom_rubrics WHERE id = ${id}::uuid`);
    return { ok: true };
  }

  /**
   * AI 草拟描述性评语。
   *
   * 刻意约束：
   * - 只给描述性文字，不给分数、不排名、不做跨学生比较；
   * - 输入是该生自己的成长痕迹，不外泄他人信息；
   * - AI 不可用时返回可手工填写的提示，不阻断教师流程。
   */
  async draftComment(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const evidence = await this.rows<Row>(Prisma.sql`
      SELECT r.question, r.plan, r.failure_note, r.reflection, r.happened_at,
             p.title AS project_title
        FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
       WHERE p.owner_user_id = ${studentId}::uuid AND r.deleted_at IS NULL
       ORDER BY r.happened_at DESC NULLS LAST LIMIT 12
    `);
    if (evidence.length === 0) {
      return {
        ok: true,
        draft: '这名学生本学期还没有实验记录，先让学生补齐「研究问题 / 方案 / 反思」后再起草评语会更贴合实际。',
        source: 'fallback',
      };
    }
    const lines = evidence.map((e) => {
      const parts = [
        e.project_title ? `课题《${str(e.project_title)}》` : '',
        e.question ? `研究问题：${str(e.question, 120)}` : '',
        e.failure_note ? `失败记录：${str(e.failure_note, 120)}` : '',
        e.reflection ? `反思：${str(e.reflection, 120)}` : '',
      ].filter(Boolean);
      return `- ${parts.join('；')}`;
    });
    return {
      ok: true,
      source: 'evidence',
      evidence_count: evidence.length,
      draft_hint:
        '基于该生以下实验痕迹起草一段描述性评语（只描述观察到的过程与变化，不给分数、不排名、不与他人比较）：\n' +
        lines.join('\n'),
    };
  }

  // ==========================================================
  // 灵感 6 · 家校与展示
  // ==========================================================

  /** 生成 / 查询家长学期简报订阅。 */
  async ensureDigest(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const year = str(body.school_year, 16) || currentSchoolYear();
    await assertYearWritable(this.yearGuard, year);
    const term = str(body.term, 8) || '上';
    const existing = await this.rows<Row>(Prisma.sql`
      SELECT id::text, token, enabled FROM v2_digest_subscriptions
       WHERE student_id = ${studentId}::uuid AND school_year = ${year} AND term = ${term}
    `);
    if (existing[0]) {
      return { ok: true, id: str(existing[0].id), token: str(existing[0].token), created: false };
    }
    const token = randomBytes(16).toString('hex');
    const out = await this.rows<Row>(Prisma.sql`
      INSERT INTO v2_digest_subscriptions (student_id, school_year, term, token, channel, enabled, created_at, updated_at)
      VALUES (${studentId}::uuid, ${year}, ${term}, ${token}, ${str(body.channel, 16) || 'link'}, true, now(), now())
      RETURNING id::text
    `);
    return { ok: true, id: str(out[0]?.id), token, created: true };
  }

  async listDigests(actor: AuthUser, q: Q) {
    const studentId = actor.role === 'student' ? actor.id : str(q.student_id, 64) || null;
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT d.id::text, d.student_id::text, d.school_year, d.term, d.channel, d.enabled, d.created_at,
             u.name AS student_name
        FROM v2_digest_subscriptions d JOIN users u ON u.id = d.student_id
       ${studentId ? Prisma.sql`WHERE d.student_id = ${studentId}::uuid` : Prisma.empty}
       ORDER BY d.created_at DESC LIMIT 100
    `);
    return { items: rows };
  }

  async deleteDigest(actor: AuthUser, id: string) {
    // 归属校验：这张表里每个订阅都挂在某个学生名下。
    // 之前这里只按 id 直接 DELETE，学生拿着别人的订阅 id 就能删掉别人的家长链接，
    // 与 ParentFeedbackService.updateSubscription 同一张表却少了这道校验。
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT student_id::text FROM v2_digest_subscriptions WHERE id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('订阅不存在');
    if (actor.role === 'student' && str(row.student_id) !== actor.id) {
      throw Errors.forbidden('只能管理自己的家长链接');
    }
    await this.exec(Prisma.sql`DELETE FROM v2_digest_subscriptions WHERE id = ${id}::uuid`);
    return { ok: true };
  }

  /** 家长视角的学期简报内容（凭 token，无需账号）。 */
  async digestContent(token: string) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT d.student_id::text, d.school_year, d.term, d.enabled,
             u.name AS student_name, u.class_name
        FROM v2_digest_subscriptions d JOIN users u ON u.id = d.student_id
       WHERE d.token = ${token}
    `);
    const sub = rows[0];
    if (!sub) throw Errors.notFound('订阅链接无效');
    if (!sub.enabled) throw Errors.forbidden('该订阅已关闭');
    const studentId = str(sub.student_id);
    const year = str(sub.school_year);
    const term = str(sub.term);
    const projects = await this.rows<Row>(Prisma.sql`
      SELECT p.id::text, p.title, p.summary, p.status, p.progress
        FROM v2_projects p
       WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND p.deleted_at IS NULL
       ORDER BY p.created_at DESC LIMIT 50
    `);
    const records = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text, r.question, r.reflection, r.happened_at, p.title AS project_title
        FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
       WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND r.deleted_at IS NULL
       ORDER BY r.happened_at DESC NULLS LAST LIMIT 50
    `);
    const contributions = await this.rows<Row>(Prisma.sql`
      SELECT id::text, post_type, title, body, created_at FROM v2_cobuild_posts
       WHERE author_id = ${studentId}::uuid AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 30
    `);
    return {
      student_name: sub.student_name,
      class_name: sub.class_name,
      school_year: year,
      term,
      projects,
      records,
      contributions,
    };
  }

  /** 成果展示挂证据链。 */
  async showcaseEvidence(actor: AuthUser, showcaseId: string) {
    // 与写入侧（attach/detach）口径一致：学生只能读自己成果的证据，
    // 否则任何登录用户传他人 showcaseId 即可读取其挂载的证据链。
    await this.assertShowcaseOwner(actor, showcaseId);
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT e.id::text, e.evidence_type, e.ref_id::text, e.title, e.created_at
        FROM v2_showcase_evidence e WHERE e.showcase_id = ${showcaseId}::uuid
       ORDER BY e.created_at
    `);
    return { items: rows };
  }

  async attachShowcaseEvidence(actor: AuthUser, showcaseId: string, body: Row) {
    // 成果展示是学生自己发布的（showcases.author_id），学生只能给自己的成果挂证据。
    // 之前没有任何归属校验，学生能往别人的成果上挂证据。
    await this.assertShowcaseOwner(actor, showcaseId);
    const type = str(body.evidence_type, 16);
    if (!['project', 'record', 'session', 'cobuild'].includes(type)) {
      throw Errors.validation('证据类型不正确');
    }
    const title = str(body.title, 200);
    if (!title) throw Errors.validation('请填写证据标题');
    await this.exec(Prisma.sql`
      INSERT INTO v2_showcase_evidence (showcase_id, evidence_type, ref_id, title, created_at)
      VALUES (${showcaseId}::uuid, ${type}, ${str(body.ref_id, 64) || null}::uuid, ${title}, now())
    `);
    return { ok: true };
  }

  async detachShowcaseEvidence(actor: AuthUser, id: string) {
    // 摘证据同样要按成果归属判断：之前只按证据 id 直接 DELETE，
    // 学生能删掉别人成果上的证据链。
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT e.showcase_id::text FROM v2_showcase_evidence e WHERE e.id = ${id}::uuid
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('证据不存在');
    await this.assertShowcaseOwner(actor, str(row.showcase_id));
    await this.exec(Prisma.sql`DELETE FROM v2_showcase_evidence WHERE id = ${id}::uuid`);
    return { ok: true };
  }

  /**
   * 成果归属校验：学生只能操作自己发布的成果（showcases.author_id），
   * 教师与管理员不受限。
   */
  private async assertShowcaseOwner(actor: AuthUser, showcaseId: string): Promise<void> {
    if (actor.role !== 'student') return;
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT author_id::text FROM showcases
       WHERE id = ${showcaseId}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('成果不存在或已删除');
    if (str(row.author_id) !== actor.id) {
      throw Errors.forbidden('只能操作自己发布的成果');
    }
  }

  /** 实验室二维码：给管理者贴在门口的码，内容是公开页地址 + 实验室 id。 */
  async labQrPayload(q: Q) {
    const labId = str(q.lab_id, 64);
    if (!labId) throw Errors.validation('缺少实验室编号');
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id::text, name, room_code, open_status, hazards FROM labs
       WHERE id = ${labId}::uuid AND deleted_at IS NULL
    `);
    const row = rows[0];
    if (!row) throw Errors.notFound('实验室不存在');
    const today = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text, r.starts_at, r.ends_at, u.name AS user_name, u.class_name
        FROM reservations r JOIN users u ON u.id = r.user_id
       WHERE r.lab_id = ${labId}::uuid AND r.deleted_at IS NULL
         AND r.date = CURRENT_DATE AND r.status = 'approved'
       ORDER BY r.starts_at
    `);
    const recent = await this.rows<Row>(Prisma.sql`
      SELECT s.id::text, s.session_date, s.status, u.name AS student_name, p.title AS project_title
        FROM v2_sessions s
        LEFT JOIN users u ON u.id = s.student_id
        LEFT JOIN v2_projects p ON p.id = s.project_id
       WHERE s.lab_id = ${labId}::uuid AND s.status <> 'cancelled'
       ORDER BY s.session_date DESC LIMIT 8
    `);
    return {
      lab: { id: row.id, name: row.name, room_code: row.room_code, open_status: row.open_status, hazards: row.hazards },
      today: today,
      recent: recent,
      // 二维码里印的地址：公开页 + 实验室标识
      qr_payload: `/public/lab/${labId}`,
    };
  }

  // ==========================================================
  // 灵感 7 · 数据治理
  // ==========================================================

  /** 审计时间线：删除动作 + 关键业务操作，可见可追溯。 */
  async auditTimeline(actor: AuthUser, q: Q) {
    const module = str(q.module, 32);
    const limit = clamp(q.limit, 10, 300, 100);
    const deletions = await this.rows<Row>(Prisma.sql`
      SELECT id::text, module, title, mode, actor_name, created_at, 'deletion' AS source
        FROM v2_deletion_audit
       ${module && module !== 'all' ? Prisma.sql`WHERE module = ${module}` : Prisma.empty}
       ORDER BY created_at DESC LIMIT ${limit}
    `);
    const logs = await this.rows<Row>(Prisma.sql`
      SELECT l.id::text, l.action, l.resource AS entity_type,
             l.resource_id::text AS entity_id,
             COALESCE(u.name, l.action) AS actor_name,
             l.created_at, l.payload_json AS metadata,
             'audit' AS source
        FROM audit_logs l
        LEFT JOIN users u ON u.id = l.actor_id
       ${module && module !== 'all' ? Prisma.sql`WHERE l.action LIKE ${module + '%'}` : Prisma.empty}
       ORDER BY l.created_at DESC LIMIT ${limit}
    `);
    const archives = await this.rows<Row>(Prisma.sql`
      SELECT school_year, status, frozen_at, note, stats FROM v2_school_year_archives
       ORDER BY school_year DESC
    `);
    return { deletions, logs, archives };
  }

  /** 学年归档：冻结该学年的成长数据为只读。 */
  async archiveYear(actor: AuthUser, body: Row) {
    this.assertStaff(actor, '学年归档仅对教师与管理员开放');
    const year = str(body.school_year, 16);
    if (!year) throw Errors.validation('请指定学年');
    const stats = await this.rows<Row>(Prisma.sql`
      SELECT
        (SELECT count(*) FROM v2_projects WHERE school_year = ${year} AND deleted_at IS NULL)::int AS projects,
        (SELECT count(*) FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
          WHERE p.school_year = ${year} AND r.deleted_at IS NULL)::int AS records,
        (SELECT count(*) FROM v2_scale_results WHERE school_year = ${year})::int AS scales,
        (SELECT count(*) FROM v2_sessions s JOIN v2_projects p ON p.id = s.project_id
          WHERE p.school_year = ${year})::int AS sessions
    `);
    const s = stats[0] ?? {};
    await this.exec(Prisma.sql`
      INSERT INTO v2_school_year_archives (school_year, status, frozen_at, frozen_by, stats, note, created_at, updated_at)
      VALUES (${year}, 'archived', now(), ${actor.id}::uuid, ${JSON.stringify(s)}::jsonb,
              ${str(body.note, 1000) || null}, now(), now())
      ON CONFLICT (school_year) DO UPDATE SET status='archived', frozen_at=now(),
              frozen_by=EXCLUDED.frozen_by, stats=EXCLUDED.stats, note=EXCLUDED.note, updated_at=now()
    `);
    return { ok: true, stats: s };
  }

  async restoreYear(actor: AuthUser, body: Row) {
    this.assertStaff(actor, '学年归档仅对教师与管理员开放');
    const year = str(body.school_year, 16);
    if (!year) throw Errors.validation('请指定学年');
    await this.exec(Prisma.sql`
      UPDATE v2_school_year_archives SET status='restored', frozen_at=NULL, updated_at=now()
       WHERE school_year = ${year}
    `);
    return { ok: true };
  }

  /** 某学年是否已冻结：业务写入前先查这个。 */
  async isArchived(year: string): Promise<boolean> {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT status FROM v2_school_year_archives WHERE school_year = ${year}
    `);
    return str(rows[0]?.status) === 'archived';
  }

  /** 一键导出学生全量成长档案（综合素质评价填报用）。 */
  async exportGrowth(actor: AuthUser, body: Row) {
    const studentId = this.resolveStudent(actor, body.student_id);
    const year = str(body.school_year, 16) || currentSchoolYear();
    const student = await this.rows<Row>(Prisma.sql`
      SELECT id::text, name, principal, class_name, grade FROM users WHERE id = ${studentId}::uuid
    `);
    if (!student[0]) throw Errors.notFound('学生不存在');
    const projects = await this.rows<Row>(Prisma.sql`
      SELECT p.id::text, p.title, p.summary, p.status, p.progress, p.source, p.created_at
        FROM v2_projects p
       WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND p.deleted_at IS NULL
       ORDER BY p.created_at
    `);
    const records = await this.rows<Row>(Prisma.sql`
      SELECT r.id::text, r.version_no, r.question, r.hypothesis, r.plan, r.failure_note,
             r.iteration_note, r.reflection, r.happened_at, p.title AS project_title
        FROM v2_experiment_records r JOIN v2_projects p ON p.id = r.project_id
       WHERE p.owner_user_id = ${studentId}::uuid AND p.school_year = ${year} AND r.deleted_at IS NULL
       ORDER BY r.version_no
    `);
    const scales = await this.rows<Row>(Prisma.sql`
      SELECT id::text, instrument, round, raw_total, dimension_scores, administered_at, note
        FROM v2_scale_results WHERE student_id = ${studentId}::uuid AND school_year = ${year}
       ORDER BY administered_at
    `);
    const sessions = await this.rows<Row>(Prisma.sql`
      SELECT id::text, session_date, status, conclusion, checked_in_at, completed_at
        FROM v2_sessions WHERE student_id = ${studentId}::uuid ORDER BY session_date
    `);
    const contributions = await this.rows<Row>(Prisma.sql`
      SELECT id::text, post_type, title, body, review_status, created_at
        FROM v2_cobuild_posts WHERE author_id = ${studentId}::uuid AND deleted_at IS NULL
       ORDER BY created_at
    `);
    const assessments = await this.rows<Row>(Prisma.sql`
      SELECT a.id::text, a.assessor_role, a.round, a.dimension_scores, a.comment, a.created_at,
             u.name AS assessor_name
        FROM v2_assessments a LEFT JOIN users u ON u.id = a.assessor_id
       WHERE a.assessor_id = ${studentId}::uuid AND a.school_year = ${year}
       ORDER BY a.created_at
    `);
    const snapshots = await this.rows<Row>(Prisma.sql`
      SELECT school_year, term, dimensions, projects, records, scales, contributions, reflections, snapshot_at
        FROM v2_snapshots WHERE student_id = ${studentId}::uuid ORDER BY school_year DESC, term DESC
    `);
    await this.exec(Prisma.sql`
      INSERT INTO v2_growth_exports (student_id, school_year, format, operator_id, operator_name, created_at)
      VALUES (${studentId}::uuid, ${year}, ${str(body.format, 16) || 'json'}, ${actor.id}::uuid, ${actor.name}, now())
    `);
    return {
      student: student[0],
      school_year: year,
      exported_at: new Date().toISOString(),
      projects,
      records,
      scales,
      sessions,
      contributions,
      assessments,
      snapshots,
    };
  }

  /** 导出记录（谁在什么时候导出了谁的档案）。 */
  async listExports(actor: AuthUser, q: Q) {
    const rows = await this.rows<Row>(Prisma.sql`
      SELECT e.id::text, e.student_id::text, e.school_year, e.format, e.operator_name, e.created_at,
             u.name AS student_name
        FROM v2_growth_exports e LEFT JOIN users u ON u.id = e.student_id
       ORDER BY e.created_at DESC LIMIT ${clamp(q.limit, 10, 300, 100)}
    `);
    return { items: rows };
  }

  /** 随机 token 生成器：供会话签到码复用。 */
  static newToken(): string {
    return randomUUID().replace(/-/g, '').slice(0, 32);
  }
}
