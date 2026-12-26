import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../common/prisma/prisma.service";
import { pageResult, parsePage } from "../../common/utils/pagination";

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  write(
    actorId: string | null,
    action: string,
    resource: string,
    resourceId: string | null,
    payload: Record<string, unknown>,
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    return db.auditLog.create({
      data: {
        actorId,
        action,
        resource,
        resourceId,
        payloadJson: payload as Prisma.InputJsonValue,
      },
    });
  }

  async list(query: {
    page?: string;
    limit?: string;
    actor_id?: string;
    action?: string;
    resource?: string;
  }) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const where: Prisma.AuditLogWhereInput = {
      ...(query.actor_id ? { actorId: query.actor_id } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.resource ? { resource: query.resource } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return pageResult(items, total, page, limit);
  }
}
