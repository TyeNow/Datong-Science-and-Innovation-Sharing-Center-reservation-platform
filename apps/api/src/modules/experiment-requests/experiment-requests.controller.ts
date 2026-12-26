import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateExperimentRequestDto, ReviewExperimentDto } from "./dto/experiment-request.dto";
import { ExperimentRequestsService } from "./experiment-requests.service";

@Controller("experiment-requests")
export class ExperimentRequestsController {
  constructor(private readonly service: ExperimentRequestsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.list(user, query);
  }

  @Post()
  @Roles("student", "teacher", "admin")
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateExperimentRequestDto) {
    return this.service.create(user, dto);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.get(user, id);
  }

  @Post(":id/approve")
  @Roles("admin")
  approve(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.approve(id, user);
  }

  @Post(":id/reject")
  @Roles("admin")
  reject(@Param("id") id: string, @Body() dto: ReviewExperimentDto) {
    return this.service.reject(id, dto);
  }

  @Post(":id/withdraw")
  @Roles("student")
  withdraw(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.withdraw(user, id);
  }
}
