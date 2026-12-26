import { Injectable, Logger } from "@nestjs/common";
import { statfsSync } from "fs";
import { AuditService } from "../audit-logs/audit.service";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthUser } from "../../common/guards/auth.types";

/** 维护模式开关的存储 key */
export const MAINTENANCE_KEY = "maintenance_mode";
/** 重启请求的存储 key */
export const RESTART_KEY = "restart_request";

type MaintenanceValue = {
  enabled: boolean;
  message?: string;
  updated_at?: string;
};

type RestartValue = {
  nonce: string;
  requested_at: string;
  requested_by?: string;
  requested_by_name?: string;
  /** 已处理的 nonce，避免同一个请求被重复执行 */
  handled_at?: string;
};

/**
 * 管理员「系统设置」。
 *
 * 关于「重启服务」为什么不是 API 直接执行：
 *   API 跑在容器里，镜像内没有 docker 客户端，也没有挂 docker.sock
 *   （挂 socket 等于把宿主 root 权限交给容器，安全上不能接受）。
 *   所以这里只做「置位 + 记录」：API 把重启请求写进 system_settings，
 *   由宿主上的守护脚本轮询这张表并执行 docker compose。
 *   同一张表也承载维护模式 —— 它需要被每个请求读到，因此带 5 秒内存缓存，
 *   避免每个请求都打一次数据库。
 */
@Injectable()
export class SystemSettingsService {
  private readonly logger = new Logger(SystemSettingsService.name);
  /** 维护模式的内存缓存，5 秒过期 */
  private cache: { value: MaintenanceValue; at: number } | null = null;
  private static readonly CACHE_MS = 5000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** 读一项设置（原始 JSON）。 */
  async get<T>(key: string): Promise<T | null> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key } });
    return (row?.value ?? null) as T | null;
  }

  /** 写一项设置，并留下审计。 */
  async set<T>(key: string, value: T, actor: AuthUser | null, action: string) {
    const row = await this.prisma.systemSetting.upsert({
      where: { key },
      update: { value: value as never, updatedBy: actor?.id ?? null },
      create: { key, value: value as never, updatedBy: actor?.id ?? null },
    });
    await this.audit.write(actor?.id ?? null, action, "system_settings", null, {
      key,
      value,
    });
    return row;
  }

  /**
   * 当前维护模式状态。
   *
   * 带 5 秒缓存：维护模式要在每个请求上判定，
   * 每请求一次 DB 查询在高并发下是浪费；而维护模式本来就是
   * 「管理员开 → 全站挡」这种秒级生效的操作，5 秒延迟完全可接受。
   */
  async maintenance(): Promise<MaintenanceValue> {
    const now = Date.now();
    if (this.cache && now - this.cache.at < SystemSettingsService.CACHE_MS) {
      return this.cache.value;
    }
    const raw = await this.get<MaintenanceValue>(MAINTENANCE_KEY);
    const value: MaintenanceValue = {
      enabled: Boolean(raw?.enabled),
      message: raw?.message,
      updated_at: raw?.updated_at,
    };
    this.cache = { value, at: now };
    return value;
  }

  /** 切换维护模式。 */
  async setMaintenance(actor: AuthUser, enabled: boolean, message?: string) {
    const value: MaintenanceValue = {
      enabled,
      message: message?.trim() || (enabled ? "系统正在维护，请稍后再试。" : undefined),
      updated_at: new Date().toISOString(),
    };
    await this.set(MAINTENANCE_KEY, value, actor, enabled ? "maintenance_on" : "maintenance_off");
    // 立刻失效缓存，让管理员点完就生效，不用等 5 秒
    this.cache = null;
    return value;
  }

  /** 读取当前的重启请求（如果有）。 */
  async restartRequest(): Promise<RestartValue | null> {
    return this.get<RestartValue>(RESTART_KEY);
  }

  /**
   * 登记一次重启请求。
   *
   * 只置位不执行 —— 执行方是宿主上的守护脚本（见 ops/restart-watch.sh）。
   * 这里返回 nonce，宿主脚本执行完会把同一个 nonce 标成 handled，
   * 这样「已请求」和「已完成」在界面上能区分开，
   * 不会出现管理员点了以后永远显示「等待中」。
   */
  async requestRestart(actor: AuthUser) {
    const value: RestartValue = {
      nonce: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      requested_at: new Date().toISOString(),
      requested_by: actor.id,
      requested_by_name: actor.name,
    };
    await this.set(RESTART_KEY, value, actor, "restart_requested");
    this.logger.warn(`收到重启请求 ${value.nonce}，等待宿主守护脚本执行`);
    return value;
  }

  /** 宿主脚本回执：标记某次重启请求已处理。 */
  async markRestartHandled(nonce: string) {
    const current = await this.restartRequest();
    if (!current || current.nonce !== nonce) return null;
    return this.set<RestartValue>(
      RESTART_KEY,
      { ...current, handled_at: new Date().toISOString() },
      null,
      "restart_handled",
    );
  }

  /**
   * 运行状态：给管理员看系统现在什么样。
   *
   * 全部用 Node 内置能力读，不执行任何外部命令
   * （容器里没有 shell 工具链，也不该有）。
   */
  runtime() {
    const mem = process.memoryUsage();
    const uptimeSeconds = Math.floor(process.uptime());
    const startedAt = new Date(Date.now() - uptimeSeconds * 1000).toISOString();
    let disk = { total: 0, free: 0, usedPercent: 0 };
    try {
      // statfsSync 读文件系统统计，不需要任何外部命令
      const s = statfsSync("/");
      const total = Number(s.blocks) * Number(s.bsize);
      const free = Number(s.bfree) * Number(s.bsize);
      disk = {
        total,
        free,
        usedPercent: total > 0 ? Math.round(((total - free) / total) * 100) : 0,
      };
    } catch {
      // 某些沙箱环境禁用了 statfs，不影响其它指标
    }
    return {
      node_version: process.version,
      platform: `${process.platform} ${process.arch}`,
      uptime_seconds: uptimeSeconds,
      started_at: startedAt,
      memory: {
        rss: mem.rss,
        heap_used: mem.heapUsed,
        heap_total: mem.heapTotal,
      },
      disk,
      api_version: "2.6.4",
    };
  }

  /** 一次性返回系统设置页要的全部数据。 */
  async overview(_actor: AuthUser) {
    const [maintenance, restart] = await Promise.all([
      this.maintenance(),
      this.restartRequest(),
    ]);
    return {
      maintenance,
      restart,
      runtime: this.runtime(),
    };
  }
}
