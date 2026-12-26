import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 注册判重只看存活账号。
   *
   * V2.4.35：users.principal 的唯一性已改为「部分唯一索引」
   * （0042_users_principal_live_unique，WHERE deleted_at IS NULL），软删账号
   * 不再占登录名。同名不同人重新注册时这里查不到任何存活账号，直接 INSERT
   * 一条全新 id 的记录：旧账号连同整套成长档案保持软删可追溯，新人不会继承。
   *
   * 之前 V2.4.33 的「复活软删占位账号」做法被删除了 —— 那是 UPDATE 同一个
   * id，77 张外键表（v2_sessions / v2_snapshots / v2_consent_records …）都挂在
   * 旧 id 上，会让新人看到前一个人的成长数据。
   */
  findByPrincipal(principal: string) {
    return this.prisma.user.findFirst({
      where: { principal, deletedAt: null },
    });
  }

  createRegistration(data: Prisma.UserUncheckedCreateInput) {
    return this.prisma.user.create({ data });
  }

  resubmitRegistration(id: string, data: Prisma.UserUpdateInput) {
    return this.prisma.user.updateMany({
      where: { id, approvalStatus: "rejected", deletedAt: null },
      data,
    });
  }

  touchLogin(id: string) {
    return this.prisma.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  }

  bumpTokenAndPassword(id: string, passwordHash: string) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          passwordHash,
          mustChangePassword: false,
          tokenVer: { increment: 1 },
        },
      });
      await tx.kioskSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return user;
    });
  }

  createKioskSession(userId: string, deviceId: string) {
    const now = new Date();
    return this.prisma.kioskSession.create({
      data: {
        userId,
        deviceId,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),
      },
    });
  }

  heartbeat(id: string, userId: string) {
    return this.prisma.kioskSession.updateMany({
      where: { id, userId, revokedAt: null },
      data: { lastSeenAt: new Date() },
    });
  }

  logoutKiosk(id: string, userId: string) {
    return this.prisma.kioskSession.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  findById(id: string) {
    return this.prisma.user.findFirst({ where: { id, deletedAt: null } });
  }

  /** 提交昵称待审：只写 pending，不动 name —— 显示名要等审核通过才换。 */
  submitNickname(id: string, nickname: string) {
    return this.prisma.user.updateMany({
      where: { id, deletedAt: null },
      data: {
        nicknamePending: nickname,
        nicknameStatus: "pending",
        nicknameRejectReason: null,
      },
    });
  }
}
