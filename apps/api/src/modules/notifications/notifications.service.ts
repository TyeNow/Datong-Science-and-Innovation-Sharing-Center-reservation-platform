import { Injectable } from "@nestjs/common";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { pageResult, parsePage } from "../../common/utils/pagination";
import { NotificationsRepository } from "./notifications.repository";

@Injectable()
export class NotificationsService {
  constructor(private readonly repo: NotificationsRepository) {}

  async list(actor: AuthUser, query: Record<string, string | undefined>) {
    const { page, limit, skip } = parsePage(query.page, query.limit);
    const unreadOnly = query.unread_only === "true" || query.unread_only === "1";
    const includeResolved = query.include_resolved === "true" || query.include_resolved === "1";
    const [items, total] = await Promise.all([
      this.repo.list(actor.id, unreadOnly, skip, limit, includeResolved),
      this.repo.count(actor.id, unreadOnly, includeResolved),
    ]);
    return pageResult(
      items.map((n) => ({
        id: n.id,
        event: n.event,
        resource_type: n.resourceType,
        resource_id: n.resourceId,
        title: n.title,
        body: n.body,
        read_at: n.readAt,
        resolved_at: n.resolvedAt,
        created_at: n.createdAt,
      })),
      total,
      page,
      limit,
    );
  }

  async unreadCount(actor: AuthUser) {
    return { count: await this.repo.unreadCount(actor.id) };
  }

  async read(actor: AuthUser, id: string) {
    const result = await this.repo.markRead(actor.id, id);
    if (result.count === 0) throw Errors.notFound("通知不存在");
    return { ok: true };
  }

  async readAll(actor: AuthUser) {
    await this.repo.markAll(actor.id);
    return { ok: true };
  }
}
