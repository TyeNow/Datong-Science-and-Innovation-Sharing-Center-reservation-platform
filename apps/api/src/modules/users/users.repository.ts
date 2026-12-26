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
   * 教师代学生提交时按学号/姓名搜学生。只取三个字段，
   * 不把手机号、密码状态之类的信息带到代提交页面上。
   */
  searchStudents(keyword: string, take = 10) {
    return this.prisma.user.findMany({
      where: {
        role: "student",
        status: "active",
        approvalStatus: "approved",
        deletedAt: null,
        OR: [
          { principal: { contains: keyword, mode: "insensitive" } },
          { name: { contains: keyword, mode: "insensitive" } },
        ],
      },
      select: { id: true, principal: true, name: true },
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

  create(data: Prisma.UserCreateInput) {
    return this.prisma.user.create({ data });
  }

  update(id: string, data: Prisma.UserUpdateInput) {
    return this.prisma.user.update({ where: { id }, data });
  }

  async revokeSessions(userId: string) {
    await this.prisma.kioskSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
