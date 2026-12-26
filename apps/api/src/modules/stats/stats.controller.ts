import { Body, Controller, Get, Post } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { StatsService } from "./stats.service";

@Controller("stats")
@Roles("admin")
export class StatsController {
  constructor(private readonly service: StatsService) {}

  @Get("activity-counts")
  counts() {
    return this.service.activityCounts();
  }

  @Post("activity-counts/corrections")
  correct(
    @CurrentUser() user: AuthUser,
    @Body() body: { from_value: number; to_value: number; reason: string },
  ) {
    return this.service.correct(user, body);
  }
}
