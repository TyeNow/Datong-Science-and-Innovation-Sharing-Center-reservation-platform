import { Injectable } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { importExportLimiter } from "../../common/utils/rate-limit";
import { checkPrincipal, type PrincipalRole } from "../../common/utils/principal-rule";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { pickEnum } from "../../common/utils/validate";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuditService } from "../audit-logs/audit.service";
import { ClassRegistryService } from "../classes/classes.service";
import { MailNotifier } from "../mail/mail-notifier";
import { CreateUserDto, ImportUsersDto, RejectRegistrationDto, UpdateUserDto } from "./dto/user.dto";
import { RejectNicknameDto } from "./dto/nickname-review.dto";
import { RegistrationBatchDto } from "./dto/user-batch.dto";
import { UserPermissionBatchDto } from "./dto/user-permission.dto";
import { publicUserPhone } from "./public-user";
import { UsersRepository } from "./users.repository";

function tempPassword(): string {
  return randomBytes(4).toString("hex") + "Aa1";
}

function registrationUser(u: {
  id: string;
  principal: string;
  name: string;
  role: string;
  className?: string | null;
  grade?: string | null;
  phone?: string | null;
  approvalStatus: string;
  registrationSubmittedAt: Date | null;
  registrationReviewedAt: Date | null;
  registrationRejectReason: string | null;
}) {
  return {
    id: u.id,
    principal: u.principal,
    name: u.name,
    role: u.role,
    class_name: u.className ?? null,
    grade: u.grade ?? null,
    // 审核时能一眼看到手机号，才不会批完才发现没法用微信登录
    phone: publicUserPhone(u.phone),
    status: u.approvalStatus,
    submitted_at: u.registrationSubmittedAt,
    reviewed_at: u.registrationReviewedAt,
    reject_reason: u.registrationRejectReason,
  };
}

function publicUser(u: {
  id: string;
  principal: string;
  name: string;
  role: string;
  status: string;
  mustChangePassword: boolean;
  createdAt: Date;
  className?: string | null;
  classId?: string | null;
  grade?: string | null;
  phone?: string | null;
}) {
  return {
    id: u.id,
    principal: u.principal,
    name: u.name,
    role: u.role,
    status: u.status,
    must_change_password: u.mustChangePassword,
    created_at: u.createdAt,
    class_name: u.className ?? null,
    // 班级 id 一并给出：管理员在「账号与权限」里要看到学生挂在哪个班，
    // 只给名字的话，改班级时得靠字符串猜是哪一条记录。
    class_id: u.classId ?? null,
    grade: u.grade ?? null,
    // 管理员需要看到自己录过什么号码，空值统一给 null 而不是空串
    phone: publicUserPhone(u.phone),
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly repo: UsersRepository,
    private readonly audit: AuditService,
    private readonly mailer: MailNotifier,
    private readonly prisma: PrismaService,
    private readonly classes: ClassRegistryService,
  ) {}

  async list(query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    // 枚举白名单：非法值报 400，而不是让 Prisma 抛 ValidationError 被全局过滤器当成 500
    const role = pickEnum(query.role, ["student", "teacher", "admin"] as const, "角色");
    const status = pickEnum(query.status, ["active", "disabled"] as const, "账号状态");
    const [items, total] = await this.repo.list({
      skip,
      take: limit,
      role,
      keyword: query.keyword,
      status,
    });
    return pageResult(items.map(publicUser), total, page, limit);
  }

  async get(id: string) {
    const user = await this.repo.findById(id);
    if (!user) throw Errors.notFound("用户不存在");
    return publicUser(user);
  }

  /**
   * 学生下拉用的候选名单。
   * 关键词为空时返回一份默认名单（按学号排序），让老师/管理员打开下拉就能直接选人，
   * 不必先记住"至少要打两个字"；有关键词时按学号或姓名模糊搜。
   */
  async searchStudents(keyword: string | undefined) {
    const kw = (keyword ?? "").trim();
    const rows = await this.repo.searchStudents(kw, kw ? 20 : 50);
    return rows.map((r) => ({
      id: r.id,
      principal: r.principal,
      name: r.name,
      class_name: r.className ?? null,
    }));
  }

  async listRegistrations(query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const status = query.status || "pending";
    if (!["pending", "approved", "rejected"].includes(status)) {
      throw Errors.validation("审核状态不合法");
    }
    if (query.role && !["student", "teacher"].includes(query.role)) {
      throw Errors.validation("角色不合法");
    }
    const [items, total] = await this.repo.listRegistrations({
      skip,
      take: limit,
      status,
      role: query.role,
    });
    return pageResult(items.map(registrationUser), total, page, limit);
  }

  /** 昵称审核列表（管理员）。 */
  async listNicknameRequests(query: Record<string, string | undefined>) {
    const status = String(query.status ?? "pending");
    if (!["pending", "approved", "rejected", "all"].includes(status)) {
      throw Errors.validation("审核状态不合法");
    }
    const items = await this.repo.listNicknameRequests(status);
    return {
      items: items.map((u) => ({
        id: u.id,
        principal: u.principal,
        current_name: u.nickname ?? u.name,
        requested_nickname: u.nicknamePending,
        status: u.nicknameStatus,
        reject_reason: u.nicknameRejectReason ?? null,
        reviewed_at: u.nicknameReviewedAt ?? null,
        class_name: u.className ?? null,
      })),
    };
  }

  /** 通过昵称申请：待审昵称正式生效。 */
  async approveNickname(actor: AuthUser, id: string) {
    const result = await this.repo.approveNickname(id);
    if (result.count !== 1) throw Errors.conflict("申请不存在或已处理");
    await this.audit.write(actor.id, "nickname_approve", "users", id, {});
    return { ok: true, message: "昵称已更新" };
  }

  /** 驳回昵称申请：原因要回写给本人。 */
  async rejectNickname(actor: AuthUser, id: string, dto: RejectNicknameDto) {
    const reason = dto.reason.trim();
    if (!reason) throw Errors.validation("请填写驳回原因");
    const result = await this.repo.rejectNickname(id, reason);
    if (result.count !== 1) throw Errors.conflict("申请不存在或已处理");
    await this.audit.write(actor.id, "nickname_reject", "users", id, { reason });
    return { ok: true, message: "已驳回，原因会展示给学生" };
  }

  async approveRegistration(actor: AuthUser, id: string) {
    const result = await this.repo.reviewRegistration(id, {
      approvalStatus: "approved",
      registrationReviewedAt: new Date(),
      registrationReviewedBy: actor.id,
      registrationRejectReason: null,
    });
    if (result.count !== 1) throw Errors.conflict("申请不存在或已审核");
    await this.audit.write(actor.id, "registration_approve", "users", id, {});
    const user = await this.repo.findById(id);
    if (!user) throw Errors.notFound("用户不存在");
    // V2.2：注册审核结果走邮件通道（旁路，失败不阻断审核）
    void this.mailer.notifyReviewResult({
      kind: "注册",
      applicant: user.name,
      applicantId: user.id,
      approved: true,
      detail: "你的注册申请已通过审核，现在可以登录科创共享中心了。",
    });
    return registrationUser(user);
  }

  async rejectRegistration(actor: AuthUser, id: string, dto: RejectRegistrationDto) {
    const reason = dto.reason.trim();
    if (!reason) throw Errors.validation("请填写驳回原因");
    const result = await this.repo.reviewRegistration(id, {
      approvalStatus: "rejected",
      registrationReviewedAt: new Date(),
      registrationReviewedBy: actor.id,
      registrationRejectReason: reason,
      tokenVer: { increment: 1 },
    });
    if (result.count !== 1) throw Errors.conflict("申请不存在或已审核");
    await this.repo.revokeSessions(id);
    await this.audit.write(actor.id, "registration_reject", "users", id, { reason });
    const user = await this.repo.findById(id);
    if (!user) throw Errors.notFound("用户不存在");
    void this.mailer.notifyReviewResult({
      kind: "注册",
      applicant: user.name,
      applicantId: user.id,
      approved: false,
      detail: `注册申请未通过：${reason}。可在注册页重新提交。`,
    });
    return registrationUser(user);
  }

  async create(actor: AuthUser, dto: CreateUserDto) {
    const check = checkPrincipal(dto.role as PrincipalRole, dto.principal);
    if (!check.ok) throw Errors.validation(`工号格式不合规：${check.reason}`);
    const password = dto.initial_password || tempPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    try {
      const className = dto.class_name?.trim() || null;
      const user = await this.repo.create({
        principal: dto.principal,
        name: dto.name,
        role: dto.role,
        passwordHash,
        mustChangePassword: true,
        approvalStatus: "approved",
        className,
        classId:
          dto.role === "student" && this.classes
            ? await this.classes.resolveClassIdByName(className)
            : null,
        grade: dto.grade?.trim() || null,
        phone: dto.phone?.trim() || null,
      });
      await this.audit.write(actor.id, "user_create", "users", user.id, {
        principal: user.principal,
      });
      return { ...publicUser(user), initial_password: password };
    } catch (err) {
      throw mapPgError(err) || err;
    }
  }

  async importRows(actor: AuthUser, dto: ImportUsersDto) {
    const hit = await importExportLimiter.hit(`import:${actor.id}`);
    if (!hit.allowed) throw Errors.importRate();
    const created: unknown[] = [];
    const skipped: Array<{ principal: string; reason: string }> = [];
    for (const row of dto.rows) {
      // 格式不合规只跳过该行，不整批失败——批量导入几百行时，
      // 一行写错不该把其余 299 行一起废掉。
      const check = checkPrincipal(row.role as PrincipalRole, row.principal);
      if (!check.ok) {
        skipped.push({ principal: row.principal, reason: check.reason });
        continue;
      }
      const password = tempPassword();
      const rowClassName = row.class_name?.trim() || null;
      try {
        const user = await this.repo.create({
          principal: row.principal,
          name: row.name,
          role: row.role,
          passwordHash: await bcrypt.hash(password, 10),
          mustChangePassword: true,
          approvalStatus: "approved",
          className: rowClassName,
          classId:
            row.role === "student" && this.classes
              ? await this.classes.resolveClassIdByName(rowClassName)
              : null,
          grade: row.grade?.trim() || null,
        });
        created.push({ ...publicUser(user), initial_password: password });
      } catch (err) {
        const mapped = mapPgError(err);
        if (mapped && mapped.code === 40912) {
          skipped.push({ principal: row.principal, reason: "PRINCIPAL_EXISTS" });
          continue;
        }
        throw mapped || err;
      }
    }
    await this.audit.write(actor.id, "user_import", "users", null, {
      created: created.length,
      skipped: skipped.length,
    });
    return { created, skipped };
  }

  async patch(actor: AuthUser, id: string, dto: UpdateUserDto) {
    const user = await this.repo.findById(id);
    if (!user) throw Errors.notFound("用户不存在");
    const data: Prisma.UserUncheckedUpdateInput = {};
    if (dto.name) data.name = dto.name;
    if (dto.role) data.role = dto.role;
    if (dto.status) data.status = dto.status;
    // 手机号用于小程序微信登录时核对身份；传空串表示清空，不传表示不动
    if (dto.phone !== undefined) {
      const phone = dto.phone.trim();
      if (phone && !/^1\d{10}$/.test(phone)) throw Errors.validation("手机号应为 11 位");
      data.phone = phone || null;
    }
    let revoke = Boolean(dto.force_revoke);
    if (dto.reset_password) {
      data.passwordHash = await bcrypt.hash(dto.reset_password, 10);
      data.mustChangePassword = true;
      data.tokenVer = { increment: 1 };
      revoke = true;
    }
    if (dto.status === "disabled" || dto.force_revoke) {
      data.tokenVer = { increment: 1 };
      revoke = true;
    }
    // 学生班级归属：class_id 是权威事实，class_name 只是同步过去的快照。
    if (dto.class_id !== undefined) {
      const target = dto.class_id.trim();
      if (!target) {
        data.classId = null;
        data.className = null;
      } else {
        const cls = await this.prisma.class.findFirst({
          where: { id: target, deletedAt: null },
          select: { id: true, name: true },
        });
        if (!cls) throw Errors.validation("班级不存在或已删除");
        data.classId = cls.id;
        data.className = cls.name;
      }
    }
    const updated = await this.repo.update(id, data);
    if (revoke) await this.repo.revokeSessions(id);
    await this.audit.write(actor.id, "user_update", "users", id, dto as never);
    return publicUser(updated);
  }

  /** 批量通过 / 驳回 / 删除注册申请，逐条执行，单行失败不影响其余。 */
  async batchReview(actor: AuthUser, dto: RegistrationBatchDto) {
    const reason = dto.reason?.trim() || "";
    if (dto.action === "reject" && !reason) throw Errors.validation("请填写驳回原因");
    const ids = [...new Set(dto.ids)];
    if (!ids.length) throw Errors.validation("请至少选择一条");
    let succeeded = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
      const user = await this.repo.findById(id);
      if (!user || user.deletedAt) {
        skipped.push({ id, reason: "不存在" });
        continue;
      }
      try {
        if (dto.action === "delete") {
          await this.repo.update(id, {
            deletedAt: new Date(),
            tokenVer: { increment: 1 },
            status: "disabled",
          });
          await this.repo.revokeSessions(id);
          await this.audit.write(actor.id, "user_delete", "users", id, {});
        } else if (user.approvalStatus !== "pending") {
          skipped.push({ id, reason: "非待审核状态" });
          continue;
        } else if (dto.action === "approve") {
          await this.repo.reviewRegistration(id, {
            approvalStatus: "approved",
            registrationReviewedAt: new Date(),
            registrationReviewedBy: actor.id,
            registrationRejectReason: null,
          });
          await this.audit.write(actor.id, "registration_approve", "users", id, {});
        } else {
          await this.repo.reviewRegistration(id, {
            approvalStatus: "rejected",
            registrationReviewedAt: new Date(),
            registrationReviewedBy: actor.id,
            registrationRejectReason: reason,
            tokenVer: { increment: 1 },
          });
          await this.repo.revokeSessions(id);
          await this.audit.write(actor.id, "registration_reject", "users", id, { reason });
        }
        succeeded += 1;
      } catch {
        skipped.push({ id, reason: "处理失败" });
      }
    }
    return { total: ids.length, succeeded, skipped };
  }

  /**
   * 账号与权限批量设置。逐条执行，单行失败不影响其余。
   * 两道保护：不能改自己；不能让系统只剩 0 个启用中的管理员。
   */
  async batchPermissions(actor: AuthUser, dto: UserPermissionBatchDto) {
    const ids = [...new Set(dto.ids)];
    if (!ids.length) throw Errors.validation("请至少选择一条");
    if (dto.action === "set_role" && !dto.role) throw Errors.validation("请选择要设置的角色");
    let succeeded = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
      if (id === actor.id) {
        skipped.push({ id, reason: "不能修改当前登录账号" });
        continue;
      }
      const user = await this.repo.findById(id);
      if (!user) {
        skipped.push({ id, reason: "不存在" });
        continue;
      }
      const removesAdmin =
        user.role === "admin" &&
        user.status === "active" &&
        (dto.action === "delete" ||
          dto.action === "disable" ||
          (dto.action === "set_role" && dto.role !== "admin"));
      if (removesAdmin && (await this.repo.countActiveAdmins()) <= 1) {
        skipped.push({ id, reason: "系统至少需保留一名启用中的管理员" });
        continue;
      }
      try {
        const data: Record<string, unknown> = {};
        let revoke = false;
        if (dto.action === "set_role") data.role = dto.role;
        if (dto.action === "enable") data.status = "active";
        if (dto.action === "disable") {
          data.status = "disabled";
          data.tokenVer = { increment: 1 };
          revoke = true;
        }
        if (dto.action === "revoke") {
          data.tokenVer = { increment: 1 };
          revoke = true;
        }
        if (dto.action === "delete") {
          data.deletedAt = new Date();
          data.status = "disabled";
          data.tokenVer = { increment: 1 };
          revoke = true;
        }
        await this.repo.update(id, data);
        if (revoke) await this.repo.revokeSessions(id);
        await this.audit.write(actor.id, `user_permission_${dto.action}`, "users", id, {
          role: dto.role ?? null,
        });
        succeeded += 1;
      } catch {
        skipped.push({ id, reason: "处理失败" });
      }
    }
    return { total: ids.length, succeeded, skipped };
  }

  async remove(actor: AuthUser, id: string) {
    const user = await this.repo.findById(id);
    if (!user) throw Errors.notFound("用户不存在");
    await this.repo.update(id, {
      deletedAt: new Date(),
      tokenVer: { increment: 1 },
      status: "disabled",
    });
    await this.repo.revokeSessions(id);
    await this.audit.write(actor.id, "user_delete", "users", id, {});
    return { ok: true };
  }
}
