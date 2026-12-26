import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../errors/app-error";
import { PrismaService } from "../prisma/prisma.service";
import { canonicalJson, sha256 } from "../utils/hash";

/**
 * V2.4 · 接口幂等键全链路化（灵感 #127-4）
 *
 * 之前只有 V1 的预约 / 自主实验申请 / 报名 / 课程四个创建服务有幂等，
 * 而且是在各自的业务事务里手动 begin/complete。V2 之后新增的几十个写接口
 * （签到、证据、课题全周期、家长回执、平面图、授权……）一个都没有：
 * 网络抖一下重发、现场手抖点两下，就会写出两条记录。
 *
 * 逐个服务去改不现实，也容易漏。这里改成**全局拦截**：只要请求带了
 * Idempotency-Key，就用同一张 idempotency_keys 表做「一次领取 → 成功缓存
 * → 重放」的状态机，自动覆盖所有写接口。
 *
 * 与 V1 事务版的两个关键差异：
 *  1. 这里**不用业务事务**。V1 版本必须靠 ON CONFLICT DO NOTHING 是因为
 *     PostgreSQL 事务里任何报错都会把事务置为 aborted，catch 里再查必然 500；
 *     全局版每条语句独立执行，不共享事务，所以可以用更直白的三步状态机。
 *  2. 业务失败会**主动释放** processing 键，用户可以改完内容立刻重试，
 *     不会被一个永远 processing 的僵尸键锁死；服务崩溃留下的僵尸键
 *     超过 STALE_AFTER_SEC 后也能被重新认领。
 *
 * 前端不传 Idempotency-Key 时完全跳过，不影响任何现有客户端。
 */

export const IDEMPOTENCY_HEADER = "idempotency-key";
/** 与 V1 的 client_token 隔开命名空间，避免同一个字符串撞车。 */
export const GLOBAL_KEY_PREFIX = "g:";

const STALE_AFTER_SEC = 30;
const CLEANUP_CHANCE = 0.01;
const RETENTION_HOURS = 24;
const MAX_CACHED_BYTES = 64 * 1024;

export type AcquireResult =
  | { kind: "skip" }
  | { kind: "fresh"; key: string }
  | { kind: "replay"; statusCode: number; body: unknown };

function endpointOf(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}

function hashOf(method: string, path: string, body: unknown): string {
  return sha256(`${method.toUpperCase()} ${path}\n${canonicalJson(body ?? {})}`);
}

@Injectable()
export class GlobalIdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async acquire(
    userId: string,
    rawKey: string,
    method: string,
    path: string,
    body: unknown,
  ): Promise<AcquireResult> {
    const key = GLOBAL_KEY_PREFIX + rawKey;
    const endpoint = endpointOf(method, path);
    const hash = hashOf(method, path, body);

    // 1) 认领超时僵尸键：业务失败后没来得及释放、或 api 重启留下的 processing。
    //    单条 UPDATE ... WHERE state='processing' AND updated_at < 阈值 是原子的，
    //    并发下只有一个请求能认领成功。
    const staleBefore = new Date(Date.now() - STALE_AFTER_SEC * 1000);
    const claimed = await this.prisma.idempotencyKey.updateMany({
      where: {
        userId,
        clientToken: key,
        state: "processing",
        updatedAt: { lt: staleBefore },
      },
      data: { endpoint, requestHash: hash, updatedAt: new Date() },
    });
    if (claimed.count > 0) {
      void this.maybeCleanup();
      return { kind: "fresh", key };
    }

    // 2) 新键：直接 create，靠主键唯一约束识别「已经有键」。
    //    V1 版本不能用 create + catch 是因为它跑在业务事务里，任何报错都会把
    //    事务置为 aborted（25P02），catch 内的查询必 500；这里没有外层事务，
    //    单条语句失败不影响后续查询，所以可以走更直白的写法。
    try {
      await this.prisma.idempotencyKey.create({
        data: { userId, clientToken: key, endpoint, requestHash: hash, state: "processing" },
      });
      void this.maybeCleanup();
      return { kind: "fresh", key };
    } catch (err) {
      // 只有「查得到既有键」才说明是唯一冲突；其他错误原样抛出，不吞异常。
      const found = await this.prisma.idempotencyKey.findUnique({
        where: { userId_clientToken: { userId, clientToken: key } },
      });
      if (!found) throw err;
    }

    // 3) 已有键：按 endpoint + 请求体哈希判定是重放、冲突，还是别人正在处理。
    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { userId_clientToken: { userId, clientToken: key } },
    });
    if (!existing) throw Errors.idempotencyMismatch();
    if (existing.endpoint !== endpoint || existing.requestHash !== hash) {
      throw Errors.idempotencyMismatch();
    }
    if (existing.state === "processing") throw Errors.idempotencyProcessing();
    if (existing.state === "completed") {
      return {
        kind: "replay",
        statusCode: existing.statusCode || 200,
        body: existing.responseJson,
      };
    }
    throw Errors.idempotencyMismatch();
  }

  /**
   * 长请求保活：只刷新仍在 processing 的键，避免超过 STALE_AFTER_SEC 后
   * 同键重试把合法进行中的请求误判成僵尸键并重复执行业务。
   */
  async heartbeat(userId: string, key: string): Promise<void> {
    await this.prisma.idempotencyKey.updateMany({
      where: { userId, clientToken: key, state: "processing" },
      data: { updatedAt: new Date() },
    });
  }

  /** 业务成功才缓存响应；响应过大就释放键，宁可不重放也不把巨型对象塞进库。 */
  async complete(userId: string, key: string, statusCode: number, body: unknown): Promise<void> {
    const serialized = JSON.stringify(body ?? {});
    if (Buffer.byteLength(serialized, "utf8") > MAX_CACHED_BYTES) {
      await this.release(userId, key);
      return;
    }
    await this.prisma.idempotencyKey.update({
      where: { userId_clientToken: { userId, clientToken: key } },
      data: {
        state: "completed",
        statusCode,
        responseJson: JSON.parse(serialized) as Prisma.InputJsonValue,
        updatedAt: new Date(),
      },
    });
  }

  /** 业务失败：只删 processing，绝不误删已经 completed 的响应。 */
  async release(userId: string, key: string): Promise<void> {
    await this.prisma.idempotencyKey.deleteMany({
      where: { userId, clientToken: key, state: "processing" },
    });
  }

  /**
   * idempotency_keys 是流水表，不清理会无限增长（#103 已经在 reconcile_runs
   * 上踩过一次）。借每次领取做 1% 概率的过期清理，配 created_at 索引避免全表扫。
   */
  private async maybeCleanup(): Promise<void> {
    if (Math.random() >= CLEANUP_CHANCE) return;
    try {
      await this.prisma.idempotencyKey.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - RETENTION_HOURS * 3600 * 1000) } },
      });
    } catch {
      // 清理失败不该影响业务请求
    }
  }
}
