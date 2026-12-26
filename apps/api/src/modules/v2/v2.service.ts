import { Injectable, OnModuleInit, Optional } from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "crypto";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import { extname, join } from "path";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthUser } from "../../common/guards/auth.types";
import { Errors } from "../../common/errors/app-error";
import { pageResult, parsePage } from "../../common/utils/pagination";
import {
  COBUILD_TYPES,
  DIMENSION_KEYS,
  LEVEL_LABELS,
  LEVEL_ORDER,
  RUBRIC_DIMENSIONS,
  RUBRIC_FRAMEWORK,
  RUBRIC_VERSION,
  currentSchoolYear,
} from "./v2-rubric-presets";
import {
  CreateAssessmentDto,
  CreateCobuildDto,
  CreateProjectDto,
  CreateRecordDto,
  CreateScaleDto,
  CreateShareDto,
  CreateStatDto,
  QuickRecordDto,
  RelayProjectDto,
  ReviewCobuildDto,
  UpdateProjectDto,
  UpdateRecordDto,
} from "./dto/v2.dto";
import { YearArchiveGuard, assertYearWritable, assertProjectYearWritable, assertEntityYearWritable } from "./year-archive.guard";

const UPLOAD_EXT = new Set([
  ".doc", ".docx", ".xls", ".xlsx", ".pdf", ".txt", ".csv",
  ".png", ".jpg", ".jpeg", ".webp", ".gif",
]);

/**
 * 下载时按扩展名重新派生 Content-Type，不采信上传时客户端声明的 mimetype。
 *
 * 库里的 mimeType 直接来自 multipart 的 Content-Type 头，攻击者可以传一个
 * `.txt` 文件却声明 `text/html`；读取接口又是 `Content-Disposition: inline`，
 * 一旦按这个类型回给浏览器，文件里的 HTML/脚本就会在站内上下文执行——
 * 存储型 XSS。`nosniff` 帮不上忙：它要求浏览器「按服务器声明的类型处理」，
 * 而服务器声明的正是 text/html。
 *
 * 这里从白名单扩展名反推安全类型；不在表内的一律 application/octet-stream。
 * 纯文本明确带 charset=utf-8，避免浏览器按本地编码猜出乱码。
 */
const ATTACHMENT_MIME: Record<string, string> = {
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

/** 由文件名派生安全的下载 Content-Type；未知类型一律二进制下载。 */
export function safeAttachmentMime(fileName: string): string {
  const ext = extname(fileName).toLowerCase();
  return ATTACHMENT_MIME[ext] ?? "application/octet-stream";
}

const MAX_UPLOAD = 10 * 1024 * 1024;

const USER_SELECT = { id: true, name: true, role: true, className: true, grade: true } as const;

type RubricRow = { id: string; versionLabel: string; dimensions: Prisma.JsonValue; status: string };

@Injectable()
export class V2Service implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly yearGuard?: YearArchiveGuard,
  ) {}

  /** 量规 v0.1 已由教研组确认，服务启动时内置为「已发布」，评分功能上线即可用。 */
  async onModuleInit() {
    try {
      const exists = await this.prisma.v2Rubric.findUnique({
        where: { versionLabel: RUBRIC_VERSION },
      });
      if (!exists) {
        await this.prisma.v2Rubric.create({
          data: {
            versionLabel: RUBRIC_VERSION,
            frameworkNote: RUBRIC_FRAMEWORK,
            dimensions: RUBRIC_DIMENSIONS as unknown as Prisma.InputJsonValue,
            status: "published",
            publishedAt: new Date(),
          },
        });
      } else {
        // 内置量规是评分唯一入口：管理员点「发布」某个自建量规时，publishRubric 会把
        // 所有已发布量规置 retired（含内置 v0.1），导致之后所有评分报「量规尚未发布」。
        // 启动时若没有任何 published，就把内置 v0.1 恢复为 published（幂等）。
        const published = await this.prisma.v2Rubric.findFirst({ where: { status: "published" } });
        if (!published && exists.status !== "published") {
          await this.prisma.v2Rubric.update({
            where: { id: exists.id },
            data: { status: "published", publishedAt: new Date() },
          });
        }
      }
    } catch {
      // 迁移尚未执行时（如本地类型检查）静默跳过，下次启动会补齐
    }
  }

  private year(dto?: string) {
    return dto || currentSchoolYear();
  }

  private async userMap(ids: string[]) {
    // 指导教师常为空，调用方会传 "" 占位；空串进 UUID 的 IN 会让 PG 直接报 P2007。
    const clean = [...new Set(ids.filter((id) => Boolean(id)))];
    if (clean.length === 0) return new Map<string, { id: string; name: string; role: string; className: string | null; grade: string | null }>();
    // 已软删用户（毕业学生 / 离职教师）不再以真名出现在项目、评估、量表、
    // 共建等列表里；调用方对查不到的 id 已有 `?? "—"` 兜底，收窄显示范围安全。
    // 与全库其它用户查询（mail-notifier / classes / experiment-requests）口径一致。
    const rows = await this.prisma.user.findMany({
      where: { id: { in: clean }, deletedAt: null },
      select: USER_SELECT,
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async activeRubric(): Promise<RubricRow> {
    const row = await this.prisma.v2Rubric.findFirst({
      where: { status: "published" },
      orderBy: { createdAt: "desc" },
    });
    if (!row) throw Errors.validation("量规尚未发布，请联系管理员");
    return row;
  }

  /** 学生只能进自己的课题；教师与管理员可读全部课题。 */
  private async projectAccess(actor: AuthUser, projectId: string, write = false) {
    const p = await this.prisma.v2Project.findUnique({ where: { id: projectId } });
    if (!p || p.deletedAt) throw Errors.notFound("课题不存在");
    if (actor.role !== "student") return p;
    const isMember = await this.prisma.v2ProjectMember.count({
      where: { projectId, userId: actor.id },
    });
    if (p.ownerUserId !== actor.id && isMember === 0) {
      throw Errors.forbidden("无权访问该课题");
    }
    if (write && p.status === "closed") throw Errors.validation("课题已关闭");
    return p;
  }

  async meta(actor: AuthUser) {
    const rubric = await this.prisma.v2Rubric.findFirst({
      where: { status: "published" },
      orderBy: { createdAt: "desc" },
      select: { id: true, versionLabel: true, frameworkNote: true, status: true },
    });
    const [projectCount, recordCount] = await Promise.all([
      this.prisma.v2Project.count({
        where: actor.role === "student" ? { ownerUserId: actor.id, deletedAt: null } : { deletedAt: null },
      }),
      this.prisma.v2ExperimentRecord.count({
        where: actor.role === "student" ? { createdBy: actor.id, deletedAt: null } : { deletedAt: null },
      }),
    ]);
    return {
      school_year: currentSchoolYear(),
      role: actor.role,
      // 其余 /v2/* 接口统一用 snake_case，这里也要对齐，前端与小程序只读一份形状。
      rubric: rubric ? {
        id: rubric.id,
        version_label: rubric.versionLabel,
        framework_note: rubric.frameworkNote,
        status: rubric.status,
      } : null,
      cobuild_types: COBUILD_TYPES,
      levels: LEVEL_LABELS,
      project_count: projectCount,
      record_count: recordCount,
    };
  }

  // ---------------------------------------------------------------- 课题
  async listProjects(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.V2ProjectWhereInput = { deletedAt: null };
    if (actor.role === "student") {
      const memberRows = await this.prisma.v2ProjectMember.findMany({
        where: { userId: actor.id },
        select: { projectId: true },
      });
      where.OR = [
        { ownerUserId: actor.id },
        { id: { in: memberRows.map((m) => m.projectId) } },
      ];
    }
    if (query.school_year) where.schoolYear = query.school_year;
    if (query.class_name) where.className = query.class_name;
    const [rows, total] = await Promise.all([
      this.prisma.v2Project.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.v2Project.count({ where }),
    ]);
    const users = await this.userMap(rows.flatMap((r) => [r.ownerUserId, r.advisorUserId ?? ""]));
    const counts = await Promise.all(
      rows.map((r) => this.prisma.v2ExperimentRecord.count({ where: { projectId: r.id, deletedAt: null } })),
    );
    return pageResult(
      rows.map((r, i) => ({
        id: r.id,
        title: r.title,
        summary: r.summary,
        class_name: r.className,
        school_year: r.schoolYear,
        source: r.source,
        parent_project_id: r.parentProjectId,
        status: r.status,
        owner_id: r.ownerUserId,
        owner_name: users.get(r.ownerUserId)?.name ?? "—",
        advisor_name: r.advisorUserId ? users.get(r.advisorUserId)?.name ?? "—" : null,
        record_count: counts[i],
        created_at: r.createdAt,
      })),
      total,
      page,
      limit,
    );
  }

  async createProject(actor: AuthUser, dto: CreateProjectDto) {
    const schoolYear = this.year(dto.school_year);
    await assertYearWritable(this.yearGuard, schoolYear);
    const className = dto.class_name ?? (await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { className: true },
    }))?.className ?? null;
    const row = await this.prisma.v2Project.create({
      data: {
        title: dto.title.trim(),
        summary: dto.summary?.trim() || null,
        ownerUserId: actor.id,
        advisorUserId: dto.advisor_user_id || null,
        className,
        schoolYear,
        source: "new",
      },
    });
    const members = new Set([actor.id, ...(dto.member_ids ?? [])]);
    await this.prisma.v2ProjectMember.createMany({
      data: [...members].map((userId) => ({ projectId: row.id, userId })),
      skipDuplicates: true,
    });
    return { id: row.id, title: row.title, school_year: row.schoolYear };
  }

  async getProject(actor: AuthUser, id: string) {
    const p = await this.projectAccess(actor, id);
    const [records, members, users] = await Promise.all([
      this.prisma.v2ExperimentRecord.findMany({
        where: { projectId: id, deletedAt: null },
        orderBy: { versionNo: "desc" },
      }),
      this.prisma.v2ProjectMember.findMany({ where: { projectId: id } }),
      this.userMap([p.ownerUserId, p.advisorUserId ?? ""]),
    ]);
    const attachments = await this.prisma.v2Attachment.findMany({
      where: { projectId: id },
      orderBy: { createdAt: "desc" },
    });
    return {
      id: p.id,
      title: p.title,
      summary: p.summary,
      class_name: p.className,
      school_year: p.schoolYear,
      source: p.source,
      parent_project_id: p.parentProjectId,
      status: p.status,
      owner_id: p.ownerUserId,
      owner_name: users.get(p.ownerUserId)?.name ?? "—",
      advisor_name: p.advisorUserId ? users.get(p.advisorUserId)?.name ?? null : null,
      created_at: p.createdAt,
      members: members.map((m) => ({ user_id: m.userId, role: m.roleInProject })),
      records: records.map((r) => this.recordDto(r)),
      attachments: attachments.map((a) => this.attachmentDto(a)),
    };
  }

  async updateProject(actor: AuthUser, id: string, dto: UpdateProjectDto) {
    const p = await this.projectAccess(actor, id, true);
    await assertProjectYearWritable(this.yearGuard, id);
    if (actor.role === "student" && p.ownerUserId !== actor.id) {
      throw Errors.forbidden("只有课题负责人可编辑");
    }
    const row = await this.prisma.v2Project.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.summary !== undefined ? { summary: dto.summary.trim() } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.advisor_user_id !== undefined ? { advisorUserId: dto.advisor_user_id || null } : {}),
      },
    });
    return { id: row.id, status: row.status };
  }

  async relayProject(actor: AuthUser, id: string, dto: RelayProjectDto) {
    const p = await this.projectAccess(actor, id);
    await assertProjectYearWritable(this.yearGuard, id);
    const row = await this.prisma.v2Project.create({
      data: {
        title: dto.title?.trim() || `${p.title}（接力）`,
        summary: dto.summary?.trim() || p.summary,
        ownerUserId: actor.id,
        advisorUserId: p.advisorUserId,
        className: p.className,
        schoolYear: currentSchoolYear(),
        source: "relayed",
        parentProjectId: p.id,
      },
    });
    await this.prisma.v2ProjectMember.create({
      data: { projectId: row.id, userId: actor.id, roleInProject: "owner" },
    });
    return { id: row.id, title: row.title, parent_project_id: p.id };
  }

  // ---------------------------------------------------------------- 实验档案
  private recordDto(r: {
    id: string; projectId: string; versionNo: number; question: string | null;
    hypothesis: string | null; plan: string | null; failureNote: string | null;
    iterationNote: string | null; reflection: string | null; happenedAt: Date | null;
    createdBy: string; createdAt: Date; updatedAt: Date;
  }) {
    return {
      id: r.id,
      project_id: r.projectId,
      version_no: r.versionNo,
      question: r.question,
      hypothesis: r.hypothesis,
      plan: r.plan,
      failure_note: r.failureNote,
      iteration_note: r.iterationNote,
      reflection: r.reflection,
      happened_at: r.happenedAt,
      created_by: r.createdBy,
      created_at: r.createdAt,
      updated_at: r.updatedAt,
    };
  }

  async createRecord(actor: AuthUser, projectId: string, dto: CreateRecordDto) {
    await this.projectAccess(actor, projectId, true);
    await assertProjectYearWritable(this.yearGuard, projectId);
    const last = await this.prisma.v2ExperimentRecord.findFirst({
      where: { projectId },
      orderBy: { versionNo: "desc" },
      select: { versionNo: true },
    });
    const row = await this.prisma.v2ExperimentRecord.create({
      data: {
        projectId,
        versionNo: (last?.versionNo ?? 0) + 1,
        question: dto.question?.trim() || null,
        hypothesis: dto.hypothesis?.trim() || null,
        plan: dto.plan?.trim() || null,
        failureNote: dto.failure_note?.trim() || null,
        iterationNote: dto.iteration_note?.trim() || null,
        reflection: dto.reflection?.trim() || null,
        happenedAt: dto.happened_at ? new Date(dto.happened_at) : null,
        labId: dto.lab_id || null,
        createdBy: actor.id,
      },
    });
    return this.recordDto(row);
  }

  async getRecord(actor: AuthUser, id: string) {
    const r = await this.prisma.v2ExperimentRecord.findUnique({ where: { id } });
    if (!r || r.deletedAt) throw Errors.notFound("实验记录不存在");
    await this.projectAccess(actor, r.projectId);
    const [attachments, assessments] = await Promise.all([
      this.prisma.v2Attachment.findMany({ where: { recordId: id }, orderBy: { createdAt: "desc" } }),
      this.prisma.v2Assessment.findMany({ where: { recordId: id }, orderBy: { createdAt: "desc" } }),
    ]);
    const users = await this.userMap(assessments.map((a) => a.assessorId));
    return {
      ...this.recordDto(r),
      attachments: attachments.map((a) => this.attachmentDto(a)),
      assessments: assessments.map((a) => ({
        id: a.id,
        assessor_role: a.assessorRole,
        assessor_name: users.get(a.assessorId)?.name ?? "—",
        round: a.round,
        dimension_scores: a.dimensionScores,
        comment: a.comment,
        created_at: a.createdAt,
      })),
    };
  }

  async updateRecord(actor: AuthUser, id: string, dto: UpdateRecordDto) {
    const r = await this.prisma.v2ExperimentRecord.findUnique({ where: { id } });
    if (!r || r.deletedAt) throw Errors.notFound("实验记录不存在");
    await this.projectAccess(actor, r.projectId, true);
    await assertProjectYearWritable(this.yearGuard, r.projectId);
    const row = await this.prisma.v2ExperimentRecord.update({
      where: { id },
      data: {
        ...(dto.question !== undefined ? { question: dto.question.trim() || null } : {}),
        ...(dto.hypothesis !== undefined ? { hypothesis: dto.hypothesis.trim() || null } : {}),
        ...(dto.plan !== undefined ? { plan: dto.plan.trim() || null } : {}),
        ...(dto.failure_note !== undefined ? { failureNote: dto.failure_note.trim() || null } : {}),
        ...(dto.iteration_note !== undefined ? { iterationNote: dto.iteration_note.trim() || null } : {}),
        ...(dto.reflection !== undefined ? { reflection: dto.reflection.trim() || null } : {}),
        ...(dto.happened_at !== undefined ? { happenedAt: dto.happened_at ? new Date(dto.happened_at) : null } : {}),
      },
    });
    return this.recordDto(row);
  }

  // ---------------------------------------------------------------- 附件
  private attachmentDto(a: {
    id: string; recordId: string | null; projectId: string | null; fileName: string;
    mimeType: string | null; sizeBytes: bigint | null; versionNo: number;
    uploadedBy: string; createdAt: Date;
  }) {
    return {
      id: a.id,
      record_id: a.recordId,
      project_id: a.projectId,
      file_name: a.fileName,
      mime_type: a.mimeType,
      size_bytes: a.sizeBytes ? Number(a.sizeBytes) : 0,
      version_no: a.versionNo,
      uploaded_by: a.uploadedBy,
      created_at: a.createdAt,
      url: `/api/v1/v2/attachments/${a.id}/file`,
    };
  }

  async uploadAttachment(actor: AuthUser, recordId: string, file?: Express.Multer.File) {
    if (!file) throw Errors.validation("缺少文件");
    if (file.size > MAX_UPLOAD) throw Errors.validation("文件超过 10MB");
    const ext = extname(file.originalname).toLowerCase();
    if (!UPLOAD_EXT.has(ext)) throw Errors.validation("仅支持 Word / Excel / PDF / 文本 / 图片");
    const r = await this.prisma.v2ExperimentRecord.findUnique({ where: { id: recordId } });
    if (!r || r.deletedAt) throw Errors.notFound("实验记录不存在");
    await this.projectAccess(actor, r.projectId, true);
    await assertProjectYearWritable(this.yearGuard, r.projectId);
    const key = randomUUID();
    const dir = process.env.UPLOAD_DIR || "./data/uploads";
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, key), file.buffer);
    const row = await this.prisma.v2Attachment.create({
      data: {
        recordId,
        projectId: r.projectId,
        storageKey: key,
        fileName: file.originalname,
        mimeType: file.mimetype || ext,
        sizeBytes: file.size,
        uploadedBy: actor.id,
      },
    });
    return this.attachmentDto(row);
  }

  async readAttachment(actor: AuthUser, id: string) {
    const a = await this.prisma.v2Attachment.findUnique({ where: { id } });
    if (!a) throw Errors.notFound("附件不存在");
    if (a.projectId) await this.projectAccess(actor, a.projectId);
    else if (actor.role === "student" && a.uploadedBy !== actor.id) throw Errors.forbidden();
    const dir = process.env.UPLOAD_DIR || "./data/uploads";
    try {
      const buffer = await readFile(join(dir, a.storageKey));
      // 不采信库里 client 声明的 mimeType，见 safeAttachmentMime 的说明。
      return { buffer, fileName: a.fileName, contentType: safeAttachmentMime(a.fileName) };
    } catch {
      throw Errors.notFound("附件文件已丢失");
    }
  }

  async deleteAttachment(actor: AuthUser, id: string) {
    const a = await this.prisma.v2Attachment.findUnique({ where: { id } });
    if (!a) throw Errors.notFound("附件不存在");
    if (actor.role === "student" && a.uploadedBy !== actor.id) throw Errors.forbidden();
    await assertEntityYearWritable(this.yearGuard, 'attachment', id);
    await this.prisma.v2Attachment.delete({ where: { id } });
    const dir = process.env.UPLOAD_DIR || "./data/uploads";
    await unlink(join(dir, a.storageKey)).catch(() => undefined);
    return { ok: true };
  }

  // ---------------------------------------------------------------- 量规
  async listRubrics() {
    const rows = await this.prisma.v2Rubric.findMany({ orderBy: { createdAt: "desc" } });
    return {
      items: rows.map((r) => ({
        id: r.id,
        version_label: r.versionLabel,
        framework_note: r.frameworkNote,
        status: r.status,
        dimensions: r.dimensions,
        published_at: r.publishedAt,
      })),
      levels: LEVEL_LABELS,
    };
  }

  async publishRubric(actor: AuthUser, id: string) {
    // 内置量规是评分主入口，卸载旧版本时不能连它一起 retired：
    // 只 retire「非内置版本」的旧 published。
    await this.prisma.v2Rubric.updateMany({
      where: { status: "published", versionLabel: { not: RUBRIC_VERSION } },
      data: { status: "retired" },
    });
    const row = await this.prisma.v2Rubric.update({
      where: { id },
      data: { status: "published", reviewedBy: actor.id, publishedAt: new Date() },
    });
    return { id: row.id, version_label: row.versionLabel, status: row.status };
  }

  // ---------------------------------------------------------------- 评分
  async createAssessment(actor: AuthUser, dto: CreateAssessmentDto) {
    if (actor.role === "student" && dto.assessor_role === "teacher") {
      throw Errors.forbidden("学生不能提交教师评分");
    }
    if (actor.role !== "student" && dto.assessor_role !== "teacher") {
      throw Errors.forbidden("教师请提交教师评分");
    }
    const rubric = dto.rubric_id
      ? await this.prisma.v2Rubric.findUnique({ where: { id: dto.rubric_id } })
      : await this.activeRubric();
    if (!rubric || rubric.status !== "published") throw Errors.validation("量规未发布");
    const r = await this.prisma.v2ExperimentRecord.findUnique({ where: { id: dto.record_id } });
    if (!r || r.deletedAt) throw Errors.notFound("实验记录不存在");
    await this.projectAccess(actor, r.projectId);
    const scores = dto.dimension_scores ?? {};
    for (const [k, v] of Object.entries(scores)) {
      if (!DIMENSION_KEYS.includes(k)) throw Errors.validation(`未知维度 ${k}`);
      if (!LEVEL_ORDER.includes(v)) throw Errors.validation(`等级非法：${v}`);
    }
    if (Object.keys(scores).length === 0) throw Errors.validation("请至少评价一个维度");
    const round = dto.round ?? "process";
    const schoolYear = this.year(dto.school_year);
    await assertYearWritable(this.yearGuard, schoolYear);
    const row = await this.prisma.v2Assessment.upsert({
      where: {
        recordId_rubricId_assessorId_round: {
          recordId: dto.record_id,
          rubricId: rubric.id,
          assessorId: actor.id,
          round,
        },
      },
      create: {
        recordId: dto.record_id,
        projectId: r.projectId,
        rubricId: rubric.id,
        assessorId: actor.id,
        assessorRole: dto.assessor_role,
        round,
        schoolYear,
        dimensionScores: scores as Prisma.InputJsonValue,
        comment: dto.comment?.trim() || null,
      },
      update: {
        dimensionScores: scores as Prisma.InputJsonValue,
        comment: dto.comment?.trim() || null,
      },
    });
    return { id: row.id, assessor_role: row.assessorRole, round: row.round };
  }

  async listAssessments(actor: AuthUser, recordId: string) {
    const r = await this.prisma.v2ExperimentRecord.findUnique({ where: { id: recordId } });
    // 与 getRecord / updateRecord / createAssessment 口径一致：已软删的实验记录
    // 视为不存在，不再对外提供其评估列表（此前只判断 !r，删除后仍可读评估）。
    if (!r || r.deletedAt) throw Errors.notFound("实验记录不存在");
    await this.projectAccess(actor, r.projectId);
    const rows = await this.prisma.v2Assessment.findMany({
      where: { recordId },
      orderBy: { createdAt: "desc" },
    });
    const users = await this.userMap(rows.map((a) => a.assessorId));
    return rows.map((a) => ({
      id: a.id,
      assessor_role: a.assessorRole,
      assessor_name: users.get(a.assessorId)?.name ?? "—",
      round: a.round,
      dimension_scores: a.dimensionScores,
      comment: a.comment,
      created_at: a.createdAt,
    }));
  }

  // ---------------------------------------------------------------- 前后测
  async listScales(actor: AuthUser, query: Record<string, string | undefined>) {
    const where: Prisma.V2ScaleResultWhereInput = {};
    if (query.student_id) where.studentId = query.student_id;
    if (query.school_year) where.schoolYear = query.school_year;
    if (actor.role === "student") where.studentId = actor.id;
    const rows = await this.prisma.v2ScaleResult.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const users = await this.userMap(rows.map((r) => r.studentId));
    return rows.map((r) => ({
      id: r.id,
      student_id: r.studentId,
      student_name: users.get(r.studentId)?.name ?? "—",
      school_year: r.schoolYear,
      round: r.round,
      instrument: r.instrument,
      dimension_scores: r.dimensionScores,
      raw_total: r.rawTotal,
      administered_at: r.administeredAt,
      note: r.note,
    }));
  }

  async createScale(actor: AuthUser, dto: CreateScaleDto) {
    if (actor.role === "student") throw Errors.forbidden("前后测由教师录入");
    await assertYearWritable(this.yearGuard, this.year(dto.school_year));
    const row = await this.prisma.v2ScaleResult.create({
      data: {
        studentId: dto.student_id,
        schoolYear: this.year(dto.school_year),
        round: dto.round,
        instrument: dto.instrument.trim(),
        dimensionScores: dto.dimension_scores as Prisma.InputJsonValue,
        rawTotal: dto.raw_total ?? null,
        administeredBy: actor.id,
        administeredAt: dto.administered_at ? new Date(dto.administered_at) : new Date(),
        note: dto.note?.trim() || null,
      },
    });
    return { id: row.id, round: row.round };
  }

  // ---------------------------------------------------------------- 活动统计
  async listStats(query: Record<string, string | undefined>) {
    const rows = await this.prisma.v2ActivityStat.findMany({
      where: {
        ...(query.school_year ? { schoolYear: query.school_year } : {}),
        ...(query.class_name ? { className: query.class_name } : {}),
      },
      orderBy: [{ schoolYear: "desc" }, { term: "desc" }],
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      school_year: r.schoolYear,
      term: r.term,
      class_name: r.className,
      experiment_count: r.experimentCount,
      student_participation_count: r.studentParticipationCount,
      exhibition_count: r.exhibitionCount,
      scale_score_summary: r.scaleScoreSummary,
      created_at: r.createdAt,
    }));
  }

  async createStat(actor: AuthUser, dto: CreateStatDto) {
    if (actor.role === "student") throw Errors.forbidden("汇总数据由教师录入");
    const schoolYear = this.year(dto.school_year);
    await assertYearWritable(this.yearGuard, schoolYear);
    const className = dto.class_name ?? null;
    const existing = await this.prisma.v2ActivityStat.findFirst({
      where: { schoolYear, term: dto.term, className },
    });
    const values = {
      experimentCount: dto.experiment_count ?? 0,
      studentParticipationCount: dto.student_participation_count ?? 0,
      exhibitionCount: dto.exhibition_count ?? 0,
      enteredBy: actor.id,
    };
    const row = existing
      ? await this.prisma.v2ActivityStat.update({ where: { id: existing.id }, data: values })
      : await this.prisma.v2ActivityStat.create({
          data: { schoolYear, term: dto.term, className, ...values },
        });
    return { id: row.id };
  }

  // ---------------------------------------------------------------- 班级共建
  async listCobuild(actor: AuthUser, query: Record<string, string | undefined>) {
    const where: Prisma.V2CobuildPostWhereInput = { deletedAt: null };
    if (actor.role === "student") {
      const mine = await this.prisma.user.findUnique({
        where: { id: actor.id },
        select: { className: true },
      });
      where.className = mine?.className ?? "__none__";
      where.OR = [{ reviewStatus: "approved" }, { authorId: actor.id }];
    } else if (query.class_name) {
      where.className = query.class_name;
    }
    if (query.post_type) where.postType = query.post_type;
    if (query.status) where.reviewStatus = query.status;
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const [rows, total] = await Promise.all([
      this.prisma.v2CobuildPost.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.v2CobuildPost.count({ where }),
    ]);
    const users = await this.userMap(rows.map((r) => r.authorId));
    return pageResult(
      rows.map((r) => ({
        id: r.id,
        post_type: r.postType,
        post_type_label: COBUILD_TYPES.find((t) => t.key === r.postType)?.label ?? r.postType,
        title: r.title,
        body: r.body,
        attachments: r.attachments,
        display_name: r.displayName,
        class_name: r.className,
        review_status: r.reviewStatus,
        project_id: r.projectId,
        // 实名只对教师与管理员下发，学生端只看到昵称
        real_name: actor.role !== "student" ? users.get(r.authorId)?.name ?? "—" : null,
        created_at: r.createdAt,
      })),
      total,
      page,
      limit,
    );
  }

  async createCobuild(actor: AuthUser, dto: CreateCobuildDto) {
    if (dto.project_id) await assertProjectYearWritable(this.yearGuard, dto.project_id);
    const me = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { className: true, name: true },
    });
    const row = await this.prisma.v2CobuildPost.create({
      data: {
        postType: dto.post_type,
        projectId: dto.project_id || null,
        className: me?.className ?? "未分班",
        title: dto.title.trim(),
        body: dto.body?.trim() || null,
        attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
        authorId: actor.id,
        displayName: dto.display_name?.trim() || me?.name || "同学",
        reviewStatus: actor.role === "student" ? "pending" : "approved",
        reviewedBy: actor.role === "student" ? null : actor.id,
        reviewedAt: actor.role === "student" ? null : new Date(),
      },
    });
    // 学生发布需审核：给所有在职管理员推一条「待办」通知，审核后由 resolve 闭环。
    if (row.reviewStatus === "pending") {
      const admins = await this.prisma.user.findMany({
        where: { role: "admin", status: "active", deletedAt: null },
        select: { id: true },
      });
      for (const admin of admins) {
        await this.prisma.notification.create({
          data: {
            userId: admin.id,
            event: "cobuild_pending",
            resourceType: "cobuild",
            resourceId: row.id,
            dedupeKey: `${admin.id}:cobuild_pending:cobuild:${row.id}`,
            title: "待审共建",
            body: row.title,
          },
        }).catch(() => undefined);
      }
    }
    return { id: row.id, review_status: row.reviewStatus };
  }

  async reviewCobuild(actor: AuthUser, id: string, dto: ReviewCobuildDto) {
    if (actor.role === "student") throw Errors.forbidden();
    await assertEntityYearWritable(this.yearGuard, 'cobuild', id);
    const action = dto.action === "approve" ? "approved" : "rejected";
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.v2CobuildPost.update({
        where: { id },
        data: { reviewStatus: action, reviewedBy: actor.id, reviewedAt: new Date() },
      });
      // 与预约 / 自主实验同机制：业务单出结果，管理员侧「待审共建」待办通知立即闭环。
      await tx.notification.updateMany({
        where: { resourceType: "cobuild", resourceId: id, event: "cobuild_pending", resolvedAt: null },
        data: { resolvedAt: new Date(), readAt: new Date() },
      });
      return updated;
    });
    // 结果通知属于旁路，放事务外：在事务里 catch 唯一冲突会把事务打成 25P02 aborted。
    void this.prisma.notification.create({
      data: {
        userId: row.authorId,
        event: action === "approved" ? "cobuild_approved" : "cobuild_rejected",
        resourceType: "cobuild",
        resourceId: row.id,
        dedupeKey: `${row.authorId}:cobuild_${action}:cobuild:${row.id}`,
        title: action === "approved" ? "共建内容已通过" : "共建内容需修改",
        body: row.title,
      },
    }).catch(() => undefined);
    return { id: row.id, review_status: row.reviewStatus };
  }

  // ---------------------------------------------------------------- 成长报告
  async growthReport(studentId: string, schoolYear: string, viewer: AuthUser | null) {
    if (viewer && viewer.role === "student" && viewer.id !== studentId) {
      throw Errors.forbidden("只能查看自己的成长报告");
    }
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, name: true, className: true, grade: true },
    });
    if (!student) throw Errors.notFound("学生不存在");
    const memberRows = await this.prisma.v2ProjectMember.findMany({
      where: { userId: studentId },
      select: { projectId: true },
    });
    const owned = await this.prisma.v2Project.findMany({
      where: { ownerUserId: studentId, deletedAt: null },
      select: { id: true },
    });
    const projectIds = [...new Set([...owned.map((p) => p.id), ...memberRows.map((m) => m.projectId)])];
    const records = projectIds.length
      ? await this.prisma.v2ExperimentRecord.findMany({
          where: { projectId: { in: projectIds }, deletedAt: null },
          orderBy: { createdAt: "desc" },
          select: { id: true, question: true, reflection: true, createdAt: true },
        })
      : [];
    const recordIds = records.map((r) => r.id);
    const assessments = recordIds.length
      ? await this.prisma.v2Assessment.findMany({
          where: { recordId: { in: recordIds } },
          orderBy: { createdAt: "desc" },
        })
      : [];
    const scales = await this.prisma.v2ScaleResult.findMany({
      where: { studentId, schoolYear },
      orderBy: { createdAt: "desc" },
    });

    const byDim = RUBRIC_DIMENSIONS.map((d) => {
      const pick = (role: string) => {
        const hit = assessments.find(
          (a) => a.assessorRole === role &&
            typeof a.dimensionScores === "object" && a.dimensionScores !== null &&
            (a.dimensionScores as Record<string, string>)[d.key],
        );
        return hit ? (hit.dimensionScores as Record<string, string>)[d.key] : null;
      };
      // 证据取「该维度最近一次被评价的实验记录问题」——此前误用 assessments[0]
      // （最新一条评价，且不一定是这个维度的），会串行到别的维度。
      const evidence = (() => {
        const hit = assessments.find(
          (a) => typeof a.dimensionScores === "object" && a.dimensionScores !== null &&
            (a.dimensionScores as Record<string, string>)[d.key],
        );
        return hit ? records.find((r) => r.id === hit.recordId)?.question?.trim() || null : null;
      })();
      return {
        key: d.key,
        label: d.label,
        source: d.source,
        levels: d.levels,
        self: pick("self"),
        peer: pick("peer"),
        teacher: pick("teacher"),
        teacher_label: (() => {
          const v = pick("teacher");
          const hit = v && LEVEL_LABELS[v] ? `${v} ${LEVEL_LABELS[v]}` : v || null;
          return hit;
        })(),
        evidence,
      };
    });

    const pre = scales.find((s) => s.round === "pre");
    const post = scales.find((s) => s.round === "post");
    const assessed = byDim.filter((d) => d.teacher).length;

    // V2.4 · 失败与试错档案：报告里呈现「我试了几次才成功」，而不只列最终结果。
    const failureCases = projectIds.length
      ? await this.prisma.v2FailureCase.findMany({
          where: { studentId, projectId: { in: projectIds }, deletedAt: null },
          orderBy: [{ attemptNo: "asc" }, { createdAt: "asc" }],
        })
      : [];
    const projectTitleMap = new Map<string, string>();
    if (projectIds.length) {
      const ps = await this.prisma.v2Project.findMany({
        where: { id: { in: projectIds } },
        select: { id: true, title: true },
      });
      for (const p of ps) projectTitleMap.set(p.id, p.title);
    }
    const attemptByProject = new Map<string, number>();
    for (const f of failureCases) {
      attemptByProject.set(f.projectId, Math.max(attemptByProject.get(f.projectId) ?? 0, f.attemptNo));
    }
    const failureTimeline = failureCases.map((f) => ({
      id: f.id,
      project_id: f.projectId,
      project_title: projectTitleMap.get(f.projectId) ?? "—",
      attempt_no: f.attemptNo,
      category: f.category,
      symptom: f.symptom,
      cause: f.cause,
      change: f.change,
      status: f.status,
      occurred_on: f.occurredOn ? f.occurredOn.toISOString().slice(0, 10) : null,
    }));
    const totalAttempts = failureCases.length;
    const resolvedAttempts = failureCases.filter((f) => f.status === "resolved").length;

    const baseNarrative = assessed === 0
      ? "本学年还没有教师评分。完成实验档案并请指导教师按量规评价后，这里会生成维度描述与成长轨迹。"
      : `本学年共沉淀 ${records.length} 份实验档案，教师在 ${assessed} 个维度上给出了评价。` +
        `目前以「${byDim.filter((d) => d.teacher).map((d) => d.label).join("、")}」的观察最为充分。` +
        `报告只呈现维度等级与文字描述，不计算总分、不排名、不用于评优。`;
    // V2.4 · 迭代过程也写进描述：失败并不可怕，写清才可信。
    const narrative = totalAttempts > 0
      ? `${baseNarrative}本报告同时记录了 ${totalAttempts} 次失败与尝试（已解决 ${resolvedAttempts} 次）：` +
        `过程往往比结果更能说明问题，这些记录不参与评分，只用于呈现迭代轨迹。`
      : baseNarrative;

    return {
      student: {
        id: student.id,
        name: student.name,
        class_name: student.className,
        grade: student.grade,
      },
      school_year: schoolYear,
      rubric_version: RUBRIC_VERSION,
      levels: LEVEL_LABELS,
      dimensions: byDim,
      record_count: records.length,
      project_count: projectIds.length,
      failure_count: totalAttempts,
      resolved_failure_count: resolvedAttempts,
      attempts_by_project: [...attemptByProject.entries()].map(([projectId, attempts]) => ({
        project_id: projectId,
        title: projectTitleMap.get(projectId) ?? "—",
        attempts,
      })),
      failure_timeline: failureTimeline,
      has_baseline: Boolean(pre) || assessments.some((a) => a.round === "pre"),
      has_post: Boolean(post) || assessments.some((a) => a.round === "post"),
      scale: {
        pre: pre ? { instrument: pre.instrument, dimension_scores: pre.dimensionScores } : null,
        post: post ? { instrument: post.instrument, dimension_scores: post.dimensionScores } : null,
      },
      narrative,
      generated_at: new Date(),
    };
  }

  async reportFor(actor: AuthUser, studentId: string | undefined, year: string | undefined) {
    const sid = studentId || (actor.role === "student" ? actor.id : "");
    if (!sid) throw Errors.validation("请指定学生");
    return this.growthReport(sid, this.year(year), actor);
  }

  async createShare(actor: AuthUser, dto: CreateShareDto) {
    const studentId = dto.student_id || (actor.role === "student" ? actor.id : "");
    if (!studentId) throw Errors.validation("请指定学生");
    if (actor.role === "student" && studentId !== actor.id) throw Errors.forbidden();
    await assertYearWritable(this.yearGuard, this.year(dto.school_year));
    const token = randomBytes(24).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + (dto.expires_in_days ?? 14) * 86400000);
    await this.prisma.v2GrowthReportShare.create({
      data: {
        studentId,
        schoolYear: this.year(dto.school_year),
        tokenHash,
        expiresAt,
        createdBy: actor.id,
      },
    });
    return { token, url: `/v2/report/${token}`, expires_at: expiresAt };
  }

  async publicReport(token: string) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const row = await this.prisma.v2GrowthReportShare.findUnique({ where: { tokenHash } });
    if (!row || row.revokedAt || row.expiresAt < new Date()) {
      throw Errors.notFound("链接已失效或已过期");
    }
    const report = await this.growthReport(row.studentId, row.schoolYear, null);
    return { ...report, shared: true };
  }

  // ---------------------------------------------------------------- 小程序随手记
  async quickRecords(actor: AuthUser) {
    const rows = await this.prisma.v2ExperimentRecord.findMany({
      where: { createdBy: actor.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    return rows.map((r) => this.recordDto(r));
  }

  async createQuickRecord(actor: AuthUser, dto: QuickRecordDto) {
    const filled = [dto.question, dto.hypothesis, dto.plan, dto.failure_note, dto.iteration_note, dto.reflection]
      .some((v) => v && v.trim());
    if (!filled) throw Errors.validation("请至少填写一项内容");
    await assertYearWritable(this.yearGuard, currentSchoolYear());
    let projectId = dto.project_id;
    if (!projectId) {
      const me = await this.prisma.user.findUnique({
        where: { id: actor.id },
        select: { className: true },
      });
      const existing = await this.prisma.v2Project.findFirst({
        where: { ownerUserId: actor.id, source: "quick", schoolYear: currentSchoolYear(), deletedAt: null },
      });
      if (existing) {
        projectId = existing.id;
      } else {
        const created = await this.prisma.v2Project.create({
          data: {
            title: "我的随手记",
            ownerUserId: actor.id,
            className: me?.className ?? null,
            schoolYear: currentSchoolYear(),
            source: "quick",
          },
        });
        await this.prisma.v2ProjectMember.create({
          data: { projectId: created.id, userId: actor.id, roleInProject: "owner" },
        });
        projectId = created.id;
      }
    }
    return this.createRecord(actor, projectId, dto as CreateRecordDto);
  }
}
