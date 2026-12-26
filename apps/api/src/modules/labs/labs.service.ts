import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { pickEnum } from "../../common/utils/validate";
import { isBookable } from "./bookable";
import { hazardLabels } from "./hazard-presets";
import { LabPatchDto, LabRequestDto } from "./dto/lab.dto";
import { LabBatchDto } from "./dto/lab-batch.dto";
import { LabsRepository } from "./labs.repository";

export { isBookable };

function assertNoVerifierFields(dto: object) {
  const body = dto as { verified_by?: unknown; verified_at?: unknown };
  if (body.verified_by !== undefined || body.verified_at !== undefined) {
    throw Errors.validation("请求体不得包含 verified_by 或 verified_at");
  }
}

function toPublic(lab: {
  id: string;
  name: string;
  roomCode: string;
  campus: string | null;
  building: string | null;
  roomNo: string | null;
  capacity: number | null;
  images?: string[] | null;
  hazards?: string[] | null;
  subject?: string | null;
  stage?: string | null;
  advisorName?: string | null;
  openStatus: string;
  verificationStatus: string;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  aliases?: Array<{ alias: string }>;
}) {
  return {
    id: lab.id,
    name: lab.name,
    room_code: lab.roomCode,
    campus: lab.campus,
    building: lab.building,
    room_no: lab.roomNo,
    capacity: lab.capacity,
    images: lab.images ?? [],
    hazards: lab.hazards ?? [],
    hazard_labels: hazardLabels(lab.hazards),
    subject: lab.subject ?? null,
    stage: lab.stage ?? null,
    advisor_name: lab.advisorName ?? null,
    // 申请页下拉直接可用：「初中化学实验室（指导老师：陈方睿）」
    display_name: lab.advisorName
      ? `${lab.name}（指导老师：${lab.advisorName}）`
      : lab.name,
    open_status: lab.openStatus,
    // 保留字段仅为兼容旧客户端；核验已不再是业务门槛。
    verification_status: lab.verificationStatus,
    verified_by: lab.verifiedBy,
    verified_at: lab.verifiedAt,
    aliases: (lab.aliases || []).map((a) => a.alias),
  };
}

@Injectable()
export class LabsService {
  constructor(private readonly repo: LabsRepository) {}

  async list(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.LabWhereInput = { deletedAt: null };
    if (actor.role !== "admin") {
      // 教师/学生只看开放的房间；不再叠加核验条件。
      where.openStatus = "open";
    } else {
      // 枚举白名单：非法值报 400，而不是让 Prisma 抛 ValidationError 被全局过滤器当成 500
      const openStatus = pickEnum(
        query.open_status,
        ["open", "closed", "maintenance"] as const,
        "开放状态筛选",
      );
      const verificationStatus = pickEnum(
        query.verification_status,
        ["verified", "pending_verification"] as const,
        "核验状态筛选",
      );
      if (openStatus) where.openStatus = openStatus;
      if (verificationStatus) where.verificationStatus = verificationStatus;
    }
    if (query.keyword) {
      where.OR = [
        { name: { contains: query.keyword, mode: "insensitive" } },
        { roomCode: { contains: query.keyword, mode: "insensitive" } },
      ];
    }
    if (query.building) where.building = query.building;
    // V2.2：申请页按学段 / 学科筛选实验室（不强制）
    if (query.subject) where.subject = query.subject;
    if (query.stage) where.stage = query.stage;
    const [items, total] = await this.repo.list(where, skip, limit);
    return pageResult(items.map(toPublic), total, page, limit);
  }

  async create(actor: AuthUser, dto: LabRequestDto) {
    assertNoVerifierFields(dto);
    const openStatus = dto.open_status || "closed";
    // 核验环节已取消：新建房间默认已核验，开放状态可自由切换。
    const verificationStatus = dto.verification_status || "verified";
    const verified =
      verificationStatus === "verified"
        ? { verifiedBy: actor.id, verifiedAt: new Date() }
        : {};
    try {
      const lab = await this.repo.create({
        name: dto.name,
        roomCode: dto.room_code,
        campus: dto.campus,
        building: dto.building,
        roomNo: dto.room_no,
        capacity: dto.capacity,
        subject: dto.subject,
        stage: dto.stage,
        advisorName: dto.advisor_name,
        openStatus,
        verificationStatus,
        ...verified,
        aliases: dto.aliases?.length
          ? { create: dto.aliases.map((alias) => ({ alias })) }
          : undefined,
      });
      return toPublic(lab);
    } catch (err) {
      throw mapPgError(err) || err;
    }
  }

  async patch(actor: AuthUser, id: string, dto: LabPatchDto) {
    assertNoVerifierFields(dto);
    const current = await this.repo.findById(id);
    if (!current) throw Errors.notFound("实验室不存在");
    const data: Prisma.LabUpdateInput = {};
    if (dto.name) data.name = dto.name;
    if (dto.room_code) data.roomCode = dto.room_code;
    if (dto.campus !== undefined) data.campus = dto.campus;
    if (dto.building !== undefined) data.building = dto.building;
    if (dto.room_no !== undefined) data.roomNo = dto.room_no;
    if (dto.capacity !== undefined) data.capacity = dto.capacity;
    if (dto.subject !== undefined) data.subject = dto.subject;
    if (dto.stage !== undefined) data.stage = dto.stage;
    if (dto.advisor_name !== undefined) data.advisorName = dto.advisor_name;
    if (dto.open_status) data.openStatus = dto.open_status;
    if (dto.verification_status === "verified") {
      data.verificationStatus = "verified";
      data.verifier = { connect: { id: actor.id } };
      data.verifiedAt = new Date();
    } else if (dto.verification_status) {
      data.verificationStatus = dto.verification_status;
    }
    if (dto.aliases) {
      data.aliases = {
        deleteMany: {},
        create: dto.aliases.map((alias) => ({ alias })),
      };
    }
    try {
      const lab = await this.repo.update(id, data);
      return toPublic(lab);
    } catch (err) {
      throw mapPgError(err) || err;
    }
  }

  /** 维护实验室实拍图；教师与实验员共用，只写 images 字段。 */
  async setImages(id: string, images: string[]) {
    const current = await this.repo.findById(id);
    if (!current) throw Errors.notFound("实验室不存在");
    const lab = await this.repo.update(id, { images: { set: images } });
    return toPublic(lab);
  }

  /** 维护安全隐患标注；只写 hazards 字段，key 已由 DTO 限制在预设白名单内。 */
  async setHazards(id: string, hazards: string[]) {
    const current = await this.repo.findById(id);
    if (!current) throw Errors.notFound("实验室不存在");
    const keys = [...new Set(hazards)];
    const lab = await this.repo.update(id, { hazards: { set: keys } });
    return toPublic(lab);
  }

  /** 批量开放 / 关闭 / 删除。逐条执行，单行失败不影响其余。verify 仅兼容旧客户端。 */
  async batch(actor: AuthUser, dto: LabBatchDto) {
    const ids = [...new Set(dto.ids)];
    if (!ids.length) throw Errors.validation("请至少选择一条");
    if (ids.length > 200) throw Errors.validation("单次最多 200 条");
    let succeeded = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
      const lab = await this.repo.findById(id);
      if (!lab) {
        skipped.push({ id, reason: "不存在" });
        continue;
      }
      try {
        if (dto.action === "delete") {
          await this.repo.update(id, { deletedAt: new Date(), openStatus: "closed" });
        } else if (dto.action === "verify") {
          // 兼容旧调用：核验已取消，等价的空操作。
          await this.repo.update(id, { verificationStatus: "verified" });
        } else if (dto.action === "open") {
          await this.repo.update(id, { openStatus: "open" });
        } else if (dto.action === "maintenance") {
          await this.repo.update(id, { openStatus: "maintenance" });
        } else {
          await this.repo.update(id, { openStatus: "closed" });
        }
        succeeded += 1;
      } catch {
        skipped.push({ id, reason: "处理失败" });
      }
    }
    return { total: ids.length, succeeded, skipped };
  }

  /** 真删除（软删 + 强制关闭预约），不再只是下架。 */
  async remove(id: string) {
    const lab = await this.repo.findById(id);
    if (!lab) throw Errors.notFound("实验室不存在");
    await this.repo.update(id, { deletedAt: new Date(), openStatus: "closed" });
    return { ok: true };
  }

  async requireBookable(labId: string) {
    const lab = await this.repo.findById(labId);
    if (!lab) throw Errors.notFound("实验室不存在");
    if (!isBookable(lab)) {
      throw Errors.validation("实验室当前不可预约", { reason: "LAB_NOT_BOOKABLE" });
    }
    return lab;
  }
}
