import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { PrismaService } from "../../common/prisma/prisma.service";

export type IdempotentResult<T> = {
  replay: boolean;
  statusCode: number;
  body: T;
};

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async begin(
    tx: Prisma.TransactionClient,
    userId: string,
    clientToken: string | undefined,
    endpoint: string,
    requestHash: string,
  ) {
    if (!clientToken) throw Errors.validation("缺少 client_token", { fields: ["client_token"] });
    /**
     * 不能再用「create 抛唯一冲突 → catch 里 findUnique」来识别重放。
     * PostgreSQL 里任何语句报错都会把整个事务置为 aborted（25P02），
     * catch 内的查询必定失败，重放请求直接 500。这里改用
     * ON CONFLICT DO NOTHING + RETURNING 做「无错误探测」，事务始终保持健康。
     * 预约、自主实验申请、报名、课程四个服务共用本方法，一处修复全部受益。
     */
    const inserted = await tx.$queryRaw<{ client_token: string }[]>(Prisma.sql`
      INSERT INTO idempotency_keys (user_id, client_token, endpoint, request_hash, state)
      VALUES (${userId}::uuid, ${clientToken}, ${endpoint}, ${requestHash}, 'processing')
      ON CONFLICT (user_id, client_token) DO NOTHING
      RETURNING client_token
    `);
    if (inserted.length > 0) return { kind: "fresh" as const };

    const existing = await tx.idempotencyKey.findUnique({
      where: { userId_clientToken: { userId, clientToken } },
    });
    if (!existing) throw Errors.idempotencyMismatch();
    if (existing.endpoint !== endpoint || existing.requestHash !== requestHash) {
      throw Errors.idempotencyMismatch();
    }
    if (existing.state === "processing") throw Errors.idempotencyProcessing();
    if (existing.state === "completed") {
      return {
        kind: "replay" as const,
        statusCode: existing.statusCode || 200,
        body: existing.responseJson,
      };
    }
    throw Errors.idempotencyMismatch();
  }

  async complete(
    tx: Prisma.TransactionClient,
    userId: string,
    clientToken: string,
    statusCode: number,
    body: unknown,
    resource?: { type: string; id: string },
  ): Promise<void> {
    await tx.idempotencyKey.update({
      where: { userId_clientToken: { userId, clientToken } },
      data: {
        state: "completed",
        statusCode,
        responseJson: body as Prisma.InputJsonValue,
        resourceType: resource?.type,
        resourceId: resource?.id,
      },
    });
  }
}
