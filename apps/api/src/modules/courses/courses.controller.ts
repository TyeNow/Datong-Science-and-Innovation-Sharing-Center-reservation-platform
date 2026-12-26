import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { CourseBatchDto } from "./dto/course-batch.dto";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { EnrollmentsService } from "../enrollments/enrollments.service";
import { CoursesService } from "./courses.service";
import { CreateCourseDto, EnrollDto, PublishCourseDto } from "./dto/course.dto";

@Controller("courses")
export class CoursesController {
  constructor(
    private readonly courses: CoursesService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: Record<string, string | undefined>) {
    return this.courses.list(user, query);
  }

  @Post()
  @Roles("admin")
  create(@Body() dto: CreateCourseDto) {
    return this.courses.create(dto);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.courses.get(user, id);
  }

  @Patch(":id")
  @Roles("admin")
  patch(@Param("id") id: string, @Body() dto: CreateCourseDto) {
    return this.courses.patch(id, dto);
  }

  @Post("batch")
  @Roles("admin")
  batch(@Body() dto: CourseBatchDto) {
    return this.courses.batchDelete(dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string) {
    return this.courses.remove(id);
  }

  @Post(":id/publish")
  @Roles("admin")
  publish(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: PublishCourseDto,
  ) {
    return this.courses.publish(user, id, dto);
  }

  /** 报名名单：学生仅见本人，教师/管理员见全部（口径见 openapi）。 */
  @Get(":id/enrollments")
  listEnrollments(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query() query: Record<string, string | undefined>,
  ) {
    return this.enrollments.list(user, id, query);
  }

  @Post(":id/enrollments")
  @Roles("student")
  enroll(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() dto: EnrollDto,
  ) {
    return this.enrollments.enroll(user, id, dto);
  }

  @Delete(":id/enrollments/:enrollmentId")
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("enrollmentId") enrollmentId: string,
    @Query("reason") reason?: string,
  ) {
    return this.enrollments.cancel(user, id, enrollmentId, reason);
  }
}
