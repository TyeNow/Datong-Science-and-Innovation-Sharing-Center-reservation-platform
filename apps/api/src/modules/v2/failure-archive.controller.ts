import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { FailureArchiveService } from "./failure-archive.service";

type Q = Record<string, string | undefined>;

/**
 * V2.4 · 失败与试错档案（灵感 4）
 *
 * 路径挂在 /v2-ext/failure-archive 下。
 * 学生只能读写自己的档案；教师与管理员可按学生或班级查看。
 */
@UsePipes(new UuidParamPipe())
@Controller("v2-ext/failure-archive")
export class FailureArchiveController {
  constructor(private readonly service: FailureArchiveService) {}

  /** 失败原因分类元数据（九类受控枚举）。 */
  @Get("categories")
  categories() {
    return this.service.categories();
  }

  /** 失败档案列表。 */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.list(user, q);
  }

  /** 单条失败档案。 */
  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.detail(user, id);
  }

  /** 迭代过程：失败 → 改进 → 解决的时间线。 */
  @Get("iteration/timeline")
  iteration(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.iteration(user, q);
  }

  /** 汇总：失败原因分布、迭代深度、未解决清单。 */
  @Get("summary/stats")
  summary(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.summary(user, q);
  }

  /** 新建失败档案（分类可自动归类）。 */
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.service.create(user, body);
  }

  /** 编辑：补原因、改改进措施、调整分类、标记已解决。 */
  @Patch(":id")
  update(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.update(user, id, body);
  }

  /** 删除（软删，进回收站口径）。 */
  @Delete(":id")
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.remove(user, id);
  }
}
