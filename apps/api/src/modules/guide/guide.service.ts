import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuditService } from "../audit-logs/audit.service";
import { SaveGuideContentDto } from "./guide.dto";

/**
 * V2.2 · 成长工作台教程文案（G 组 N1）
 *
 * 口径：
 *  - 只有管理员能编辑（E 组：仅管理员可写文案）；
 *  - 可编辑两类内容：面板说明（scope=panel，key=面板 tab）与角色上手文案（scope=role，key=角色名）；
 *  - 编辑后落为 draft，**必须再点「发布」才生效**（需审核后生效）；
 *  - 前台只读 published；某条目没有已发布版本时回退到代码内置文案，不会开天窗。
 */
@Injectable()
export class GuideService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private toDto(row: {
    id: string;
    scope: string;
    key: string;
    role: string;
    content: unknown;
    status: string;
    updatedAt: Date;
    publishedAt: Date | null;
  }) {
    return {
      id: row.id,
      scope: row.scope,
      key: row.key,
      role: row.role,
      content: (row.content ?? {}) as Record<string, unknown>,
      status: row.status,
      updated_at: row.updatedAt,
      published_at: row.publishedAt,
    };
  }

  /** 前台读取：只返回已发布内容，按 scope 分组，前端与内置文案合并。 */
  async published() {
    const rows = await this.prisma.v2GuideContent.findMany({
      where: { status: "published" },
      orderBy: { scope: "asc" },
    });
    return {
      panels: rows
        .filter((r) => r.scope === "panel")
        .map((r) => ({ key: r.key, content: (r.content ?? {}) as Record<string, unknown> })),
      roles: rows
        .filter((r) => r.scope === "role")
        .map((r) => ({ key: r.key, content: (r.content ?? {}) as Record<string, unknown> })),
      generated_at: new Date().toISOString(),
    };
  }

  /** 后台列表：含草稿，管理员能看到「哪些还没发布」。 */
  async adminList() {
    const rows = await this.prisma.v2GuideContent.findMany({ orderBy: [{ scope: "asc" }, { key: "asc" }] });
    return { items: rows.map((r) => this.toDto(r)), total: rows.length };
  }

  /** 保存即落草稿：已发布的条目被改动后会自动退回 draft，需重新发布才生效。 */
  async save(actor: AuthUser, dto: SaveGuideContentDto) {
    const scope = dto.scope;
    const key = dto.key.trim();
    const role = (dto.role ?? "all").trim() || "all";
    const content = (dto.content ?? {}) as Prisma.InputJsonValue;

    const existing = await this.prisma.v2GuideContent.findUnique({
      where: { scope_key_role: { scope, key, role } },
    });

    const row = existing
      ? await this.prisma.v2GuideContent.update({
          where: { id: existing.id },
          data: { content, status: "draft", updatedBy: actor.id, publishedAt: null },
        })
      : await this.prisma.v2GuideContent.create({
          data: { scope, key, role, content, status: "draft", updatedBy: actor.id },
        });

    await this.audit.write(actor.id, "guide_content_save", "v2_guide_contents", row.id, { scope, key, role });
    return this.toDto(row);
  }

  /** 发布：草稿 → published，从此刻起前台读到新文案。 */
  async publish(actor: AuthUser, id: string) {
    const row = await this.prisma.v2GuideContent.findUnique({ where: { id } });
    if (!row) throw Errors.notFound("教程文案不存在");
    if (row.status === "published") throw Errors.conflict("该文案已发布");
    const updated = await this.prisma.v2GuideContent.update({
      where: { id },
      data: { status: "published", publishedAt: new Date(), updatedBy: actor.id },
    });
    await this.audit.write(actor.id, "guide_content_publish", "v2_guide_contents", id, {
      scope: row.scope,
      key: row.key,
    });
    return this.toDto(updated);
  }

  /** 撤回：published → draft，前台回退到内置文案。 */
  async unpublish(actor: AuthUser, id: string) {
    const row = await this.prisma.v2GuideContent.findUnique({ where: { id } });
    if (!row) throw Errors.notFound("教程文案不存在");
    if (row.status !== "published") throw Errors.conflict("该文案不是已发布状态");
    const updated = await this.prisma.v2GuideContent.update({
      where: { id },
      data: { status: "draft", updatedBy: actor.id },
    });
    await this.audit.write(actor.id, "guide_content_unpublish", "v2_guide_contents", id, {
      scope: row.scope,
      key: row.key,
    });
    return this.toDto(updated);
  }
}
