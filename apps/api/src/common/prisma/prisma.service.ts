import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma";
import { attachRateLimitDb, detachRateLimitDb } from "../utils/rate-limit";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const url = process.env.DATABASE_URL;
    if (!url) {
      super({ adapter: new PrismaPg({ connectionString: "postgresql://invalid" }) });
      return;
    }
    super({ adapter: new PrismaPg({ connectionString: url }) });
  }

  async onModuleInit(): Promise<void> {
    if (!process.env.DATABASE_URL) {
      this.logger.warn("DATABASE_URL missing; prisma not connected");
      return;
    }
    await this.$connect();
    // 限流计数共享存储：把连接交给 SharedRateLimiter，之后所有 hit/reset 都落到
    // rate_limit_counters 表，容器重启不再清零，多副本也共用同一份计数。
    attachRateLimitDb(this);
    // 验收 / 应急复位开关。生产默认不开，开着等于每次重启都给爆破放行一次。
    if (process.env.RATE_LIMIT_RESET_ON_BOOT === "1") {
      try {
        await this.$executeRawUnsafe("DELETE FROM rate_limit_counters");
        this.logger.warn("RATE_LIMIT_RESET_ON_BOOT=1：已清空共享限流计数（仅供验收/应急）");
      } catch (e) {
        this.logger.warn(`清空共享限流计数失败：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const mode = process.env.OCCUPANCY_MODE || "exclude_gist";
    if (mode === "exclude_gist") {
      const rows = await this.$queryRawUnsafe<{ exists: boolean }[]>(
        "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') AS exists",
      );
      if (!rows[0]?.exists) {
        throw new Error("OCCUPANCY_MODE=exclude_gist but btree_gist extension is missing");
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    detachRateLimitDb();
    await this.$disconnect();
  }
}
