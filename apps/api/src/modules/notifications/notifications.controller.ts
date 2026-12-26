import { Controller, Get, Param, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { NotificationsService } from "./notifications.service";

@Controller("notifications")
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.list(user, query);
  }

  @Get("unread-count")
  unread(@CurrentUser() user: AuthUser) {
    return this.service.unreadCount(user);
  }

  @Post("read-all")
  readAll(@CurrentUser() user: AuthUser) {
    return this.service.readAll(user);
  }

  @Post(":id/read")
  read(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.read(user, id);
  }
}
