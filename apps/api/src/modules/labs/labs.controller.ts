import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { HAZARD_PRESETS, HAZARD_TEMPLATES } from "./hazard-presets";
import { LabHazardsDto } from "./dto/lab-hazards.dto";
import { LabImagesDto } from "./dto/lab-images.dto";
import { LabPatchDto, LabRequestDto } from "./dto/lab.dto";
import { LabBatchDto } from "./dto/lab-batch.dto";
import { LabsService } from "./labs.service";

@Controller("labs")
export class LabsController {
  constructor(private readonly service: LabsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.service.list(user, query);
  }

  /** 设置页的安全隐患预设清单与快捷组合，前端据此渲染勾选项。 */
  @Get("hazard-presets")
  hazardPresets() {
    return { items: HAZARD_PRESETS, templates: HAZARD_TEMPLATES };
  }

  @Post()
  @Roles("admin")
  create(@CurrentUser() user: AuthUser, @Body() dto: LabRequestDto) {
    return this.service.create(user, dto);
  }

  @Post("batch")
  @Roles("admin")
  batch(@CurrentUser() user: AuthUser, @Body() dto: LabBatchDto) {
    return this.service.batch(user, dto);
  }

  /** 实拍图维护：教师与实验员都能改，且只允许改 images，不动开放状态。 */
  @Patch(":id/images")
  @Roles("admin", "teacher")
  setImages(@Param("id") id: string, @Body() dto: LabImagesDto) {
    return this.service.setImages(id, dto.images);
  }

  /** 安全隐患标注：管理员在设置页勾选预设，保存后公开主页同步展示。 */
  @Patch(":id/hazards")
  @Roles("admin")
  setHazards(@Param("id") id: string, @Body() dto: LabHazardsDto) {
    return this.service.setHazards(id, dto.hazards);
  }

  @Patch(":id")
  @Roles("admin")
  patch(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: LabPatchDto) {
    return this.service.patch(user, id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string) {
    return this.service.remove(id);
  }
}
