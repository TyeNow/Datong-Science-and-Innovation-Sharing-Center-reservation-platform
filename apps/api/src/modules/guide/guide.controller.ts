import { Body, Controller, Get, Param, Post, Put } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { SaveGuideContentDto } from "./guide.dto";
import { GuideService } from "./guide.service";

@Controller("guide-contents")
export class GuideController {
  constructor(private readonly service: GuideService) {}

  /** 前台读取已发布的教程文案；登录即可，无需角色限制。 */
  @Get()
  published() {
    return this.service.published();
  }

  /** 后台列表（含草稿），仅管理员。 */
  @Get("admin")
  @Roles("admin")
  adminList() {
    return this.service.adminList();
  }

  /** 保存即落草稿，仅管理员。 */
  @Put()
  @Roles("admin")
  save(@CurrentUser() user: AuthUser, @Body() dto: SaveGuideContentDto) {
    return this.service.save(user, dto);
  }

  @Post(":id/publish")
  @Roles("admin")
  publish(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.publish(user, id);
  }

  @Post(":id/unpublish")
  @Roles("admin")
  unpublish(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.unpublish(user, id);
  }
}
