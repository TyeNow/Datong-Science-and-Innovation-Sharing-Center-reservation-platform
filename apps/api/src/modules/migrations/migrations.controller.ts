import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { CreateMigrationBatchDto } from "./dto/create-migration-batch.dto";
import { MigrationsService } from "./migrations.service";

@Controller("migrations/batches")
@Roles("admin")
export class MigrationsController {
  constructor(private readonly service: MigrationsService) {}

  @Get()
  list() {
    return this.service.list();
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateMigrationBatchDto) {
    return this.service.create(user, body);
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.service.get(id);
  }

  @Post(":id/review")
  review(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.review(user, id);
  }

  @Post(":id/commit")
  commit(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.commit(user, id);
  }

  @Post(":id/cutover")
  cutover(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.cutover(user, id);
  }
}
