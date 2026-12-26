import { Controller, Get, Query } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { ClassPortraitService } from "./class-portrait.service";

type Q = Record<string, string | undefined>;

/**
 * V2.4 · 班级维度成长画像（灵感 3）
 *
 * 班主任 / 年级组长视角。学生账号可读自己班，但只能看到自己那一行。
 */
@Controller("v2-ext/class-portrait")
export class ClassPortraitController {
  constructor(private readonly portrait: ClassPortraitService) {}

  /** 班级列表：人数、课题数、实验记录数、器材种类。 */
  @Get("classes")
  classes(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.portrait.listClasses(user, q);
  }

  /** 班级画像详情：成长曲线、素养画像、小组进度雷达。 */
  @Get()
  detail(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.portrait.classPortrait(user, q);
  }

  /** 学生在班内的相对位置（分位，不是名次）。 */
  @Get("position")
  position(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.portrait.studentPosition(user, q);
  }
}
