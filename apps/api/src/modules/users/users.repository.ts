import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(params: {
    skip: number;
    take: number;
    role?: string;
    keyword?: string;
    status?: string;
  }) {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(params.role ? { role: params.role as Prisma.EnumUserRoleFilter["equals"] } : {}),
      ...(params.status ? { status: params.status as never } : {}),
      ...(params.keyword
        ? {
            OR: [
              { principal: { contains: params.keyword, mode: "insensitive" } },
              { name: { contains: params.keyword, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    return Promise.all([
      this.prisma.user.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.user.count({ where }),
    ]);
  }

  findById(id: string) {
    return this.prisma.user.findFirst({ where: { id, deletedAt: null } });
  }

  /** 权限批量操作前校验：系统至少要留一名启用中的管理员。 */
  countActiveAdmins() {
    return this.prisma.user.count({
      where: { role: "admin", status: "active", deletedAt: null },
    });
  }

  /**
   * 教师代学生提交时按学号/姓名搜学生；关键词为空时给一份默认名单，
   * 让老师打开下拉就能直接挑人，不必先打字。
   * 只取下拉要显示的字段，不把手机号、密码状态之类的信息带到代提交页面上。
   */
  searchStudents(keyword: string | undefined, take = 50) {
    const kw = (keyword ?? "").trim();
    return this.prisma.user.findMany({
      where: {
        role: "student",
        status: "active",
        approvalStatus: "approved",
        deletedAt: null,
        ...(kw
          ? {
              OR: [
                { principal: { contains: kw, mode: "insensitive" } },
                { name: { contains: kw, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, principal: true, name: true, className: true },
      orderBy: { principal: "asc" },
      take,
    });
  }

  listRegistrations(params: { skip: number; take: number; status: string; role?: string }) {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      registrationSubmittedAt: { not: null },
      approvalStatus: params.status as Prisma.EnumUserApprovalStatusFilter["equals"],
      ...(params.role ? { role: params.role as Prisma.EnumUserRoleFilter["equals"] } : {}),
    };
    return Promise.all([
      this.prisma.user.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { registrationSubmittedAt: "asc" },
      }),
      this.prisma.user.count({ where }),
    ]);
  }

  reviewRegistration(id: string, data: Prisma.UserUpdateInput) {
    return this.prisma.user.updateMany({
      where: { id, approvalStatus: "pending", deletedAt: null },
      data,
    });
  }

  /** 昵称待审列表：只看真正提交了申请的学生。 */
  listNicknameRequests(status: string) {
    return this.prisma.user.findMany({
      where: {
        deletedAt: null,
        nicknamePending: { not: null },
        ...(status === "approved" || status === "rejected"
          ? { nicknameStatus: status }
          : status === "all"
            ? {}
            : { nicknameStatus: "pending" }),
      },
      select: {
        id: true,
        principal: true,
        name: true,
        nickname: true,
        nicknamePending: true,
        nicknameStatus: true,
        nicknameRejectReason: true,
        nicknameReviewedAt: true,
        className: true,
      },
      orderBy: { nicknameReviewedAt: "desc" },
      take: 300,
    });
  }

  /** 审核通过：把待审昵称写进 name 与 nickname，并清空待审状态。 */
  approveNickname(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: { id, deletedAt: null, nicknameStatus: "pending" },
        select: { nicknamePending: true },
      });
      if (!user?.nicknamePending) return { count: 0 };
      const result = await tx.user.updateMany({
        where: { id, deletedAt: null, nicknameStatus: "pending" },
        data: {
          name: user.nicknamePending,
          nickname: user.nicknamePending,
          nicknameStatus: "approved",
          nicknamePending: null,
          nicknameRejectReason: null,
          nicknameReviewedAt: new Date(),
        },
      });
      return { count: result.count };
    });
  }

  /** 驳回：保留待审昵称供学生查看改了什么，写回驳回原因。 */
  rejectNickname(id: string, reason: string) {
    return this.prisma.user.updateMany({
      where: { id, deletedAt: null, nicknameStatus: "pending" },
      data: {
        nicknameStatus: "rejected",
        nicknameRejectReason: reason,
        nicknameReviewedAt: new Date(),
      },
    });
  }

  create(data: Prisma.UserUncheckedCreateInput) {
    return this.prisma.user.create({ data });
  }

  /**
   * 用 Unchecked 输入更新 —— 需要直接写 class_id 这类标量外键，
   * 走 Checked 的 UserUpdateInput 会因为关系存在而拿不到这些字段。
   */
  update(id: string, data: Prisma.UserUncheckedUpdateInput) {
    return this.prisma.user.update({ where: { id }, data });
  }

  async revokeSessions(userId: string) {
    await this.prisma.kioskSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
