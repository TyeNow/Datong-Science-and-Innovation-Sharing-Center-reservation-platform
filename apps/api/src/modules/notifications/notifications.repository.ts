import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";

@Injectable()
export class NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async insertIgnore(
    tx: Prisma.TransactionClient | PrismaService,
    data: {
      userId: string;
      event: string;
      resourceType: string;
      resourceId: string;
      dedupeKey: string;
      title: string;
      body: string;
    },
  ): Promise<void> {
    try {
      await tx.notification.create({ data });
    } catch (err) {
      // Prisma 7 + driver adapter 把 Postgres 23505 包成 P2002，真实 SQLSTATE 藏在
      // meta.driverAdapterError.cause.originalCode。只判断 err.code === "23505" 会漏判，
      // 于是「同一申请给多位管理员发通知」时第二条起去重失败、错误冒泡成 409 资源冲突。
      const e = err as {
        code?: string;
        meta?: { driverAdapterError?: { cause?: { originalCode?: string } } };
      };
      const original = e.meta?.driverAdapterError?.cause?.originalCode;
      if (e.code === "23505" || e.code === "P2002" || original === "23505") return;
      throw err;
    }
  }

  /**
   * 业务单审核 / 撤回后，把发给所有管理员的「待办型」通知闭环。
   * 必须在同一个事务里调用：状态改了但通知没清，铃铛就会一直显示「待审 XXX」。
   */
  async resolvePending(
    tx: Prisma.TransactionClient | PrismaService,
    resourceType: string,
    resourceId: string,
    /**
     * 可选：指定要闭环的事件类型。
     * 默认只闭环预约/实验/共建三类待办；
     * 授权待办（consent_pending）走自己的业务，需要显式传事件名。
     */
    events?: string[],
  ): Promise<void> {
    const target = events ?? ["reservation_pending", "experiment_pending", "cobuild_pending"];
    await tx.notification.updateMany({
      where: {
        resourceType,
        resourceId,
        event: { in: target },
        resolvedAt: null,
        deletedAt: null,
      },
      data: { resolvedAt: new Date(), readAt: new Date() },
    });
  }

  /** 已闭环的待办通知默认不进通知流；传 includeResolved 可查历史。 */
  list(userId: string, unreadOnly: boolean, skip: number, take: number, includeResolved = false) {
    return this.prisma.notification.findMany({
      where: {
        userId,
        deletedAt: null,
        ...(includeResolved ? {} : { resolvedAt: null }),
        ...(unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: "desc" },
      skip,
      take,
    });
  }

  count(userId: string, unreadOnly: boolean, includeResolved = false) {
    return this.prisma.notification.count({
      where: {
        userId,
        deletedAt: null,
        ...(includeResolved ? {} : { resolvedAt: null }),
        ...(unreadOnly ? { readAt: null } : {}),
      },
    });
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({
      where: { userId, readAt: null, resolvedAt: null, deletedAt: null },
    });
  }

  markRead(userId: string, id: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId, deletedAt: null },
      data: { readAt: new Date() },
    });
  }

  markAll(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, readAt: null, deletedAt: null },
      data: { readAt: new Date() },
    });
  }
}
