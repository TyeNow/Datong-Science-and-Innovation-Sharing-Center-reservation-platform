import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateFeedbackDto, ReplyFeedbackDto, UpdateFeedbackStatusDto } from "./dto/feedback.dto";
import { FeedbackService } from "./feedback.service";

/**
 * 意见反馈：教师 / 学生提交并查看自己的反馈；管理员接收全部反馈并回复、改状态。
 * 静态路由（categories / mine / stats）必须声明在 :id 之前，否则会被当成 id 匹配。
 */
@Controller("feedback")
export class FeedbackController {
  constructor(private readonly service: FeedbackService) {}

  @Get("categories")
  categories() {
    return this.service.categories();
  }

  @Post()
  @Roles("teacher", "student")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateFeedbackDto) {
    return this.service.create(user, dto);
  }

  @Get("mine")
  @Roles("teacher", "student")
  mine(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.listMine(user, query);
  }

  @Get("stats")
  @Roles("admin")
  stats() {
    return this.service.stats();
  }

  @Get()
  @Roles("admin")
  list(@Query() query: Record<string, string | undefined>) {
    return this.service.listAll(query);
  }

  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.detail(user, id);
  }

  @Patch(":id/reply")
  @Roles("admin")
  reply(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: ReplyFeedbackDto) {
    return this.service.reply(user, id, dto);
  }

  @Patch(":id/status")
  @Roles("admin")
  setStatus(@Param("id") id: string, @Body() dto: UpdateFeedbackStatusDto) {
    return this.service.setStatus(id, dto);
  }
}
