import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { jwtExpiresInSeconds } from "./common/utils/duration";
import { jwtSecret } from "./common/config/env";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { KioskGuard } from "./common/guards/kiosk.guard";
import { MaintenanceGuard } from "./common/guards/maintenance.guard";
import { PasswordChangeGuard } from "./common/guards/password-change.guard";
import { RolesGuard } from "./common/guards/roles.guard";
import { ResponseInterceptor } from "./common/interceptors/response.interceptor";
import { IdempotencyInterceptor } from "./common/interceptors/idempotency.interceptor";
import { GlobalIdempotencyService } from "./common/idempotency/global-idempotency.service";
import { PrismaModule } from "./common/prisma/prisma.module";
import { RateLimitMiddleware } from "./common/middleware/rate-limit.middleware";
import { CsrfMiddleware } from "./common/middleware/csrf.middleware";
import { SecurityHeadersMiddleware } from "./common/middleware/security-headers.middleware";
import { BodyNormalizerMiddleware } from "./common/middleware/body-normalizer.middleware";
import { AuditModule } from "./modules/audit-logs/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CoursesModule } from "./modules/courses/courses.module";
import { ExperimentRequestsModule } from "./modules/experiment-requests/experiment-requests.module";
import { ExportsModule } from "./modules/exports/exports.module";
import { EquipmentModule } from "./modules/equipment/equipment.module";
import { RecycleBinModule } from "./modules/recycle-bin/recycle-bin.module";
import { FeatureFlagsModule } from "./modules/feature-flags/feature-flags.module";
import { FeedbackModule } from "./modules/feedback/feedback.module";
import { ActivitiesModule } from "./modules/activities/activities.module";
import { GuideModule } from "./modules/guide/guide.module";
import { HealthModule } from "./modules/health/health.module";
import { HolidaysModule } from "./modules/holidays/holidays.module";
import { LabsModule } from "./modules/labs/labs.module";
import { MigrationsModule } from "./modules/migrations/migrations.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { MailModule } from "./modules/mail/mail.module";
import { PeriodsModule } from "./modules/periods/periods.module";
import { PublicModule } from "./modules/public/public.module";
import { ReconcileModule } from "./modules/reconcile/reconcile.module";
import { ReservationsModule } from "./modules/reservations/reservations.module";
import { ShowcasesModule } from "./modules/showcases/showcases.module";
import { StatsModule } from "./modules/stats/stats.module";
import { UploadsModule } from "./modules/uploads/uploads.module";
import { UsersModule } from "./modules/users/users.module";
import { ClassesModule } from "./modules/classes/classes.module";
import { RosterModule } from "./modules/roster/roster.module";
import { AiModule } from "./modules/ai/ai.module";
import { V2Module } from "./modules/v2/v2.module";
import { SystemSettingsModule } from "./modules/system-settings/system-settings.module";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    JwtModule.register({
      global: true,
      secret: jwtSecret(),
      signOptions: { expiresIn: jwtExpiresInSeconds() },
    }),
    PrismaModule,
    HealthModule,
    PublicModule,
    AuthModule,
    UsersModule,
    ClassesModule,
    RosterModule,
    AiModule,
    LabsModule,
    PeriodsModule,
    HolidaysModule,
    ReservationsModule,
    ExperimentRequestsModule,
    CoursesModule,
    NotificationsModule,
    MailModule,
    FeedbackModule,
    ActivitiesModule,
    AuditModule,
    ExportsModule,
    EquipmentModule,
    RecycleBinModule,
    UploadsModule,
    GuideModule,
    MigrationsModule,
    ReconcileModule,
    FeatureFlagsModule,
    ShowcasesModule,
    StatsModule,
    V2Module,
    SystemSettingsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // 维护模式守卫必须排在 JwtAuthGuard 之后 —— 它要读 req.user.role
    // 来判断「管理员放行、其他角色挡住」；也要排在 RolesGuard 之前，
    // 否则普通用户会先撞上 403 而不是 503，提示不到点上。
    { provide: APP_GUARD, useClass: MaintenanceGuard },
    { provide: APP_GUARD, useClass: PasswordChangeGuard },
    { provide: APP_GUARD, useClass: KioskGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    GlobalIdempotencyService,
    // 顺序要紧：ResponseInterceptor 是外层，IdempotencyInterceptor 是内层。
    // 内层缓存 handler 的原始返回值，重放时由外层统一包成 { code:0, data }。
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  /**
   * 安全中间件顺序（顺序很重要）：
   * 1. 请求体归一化 —— 必须排在最前：Express 5 在请求不带
   *    Content-Type: application/json 时不会解析请求体，req.body 会是
   *    undefined。先补成空对象，后面的中间件与 service 才拿得到对象。
   * 2. 安全响应头 —— 尽早设上，后续任何异常响应也带着这些头；
   * 3. 限流 —— 在 CSRF 之前，挡住暴力请求（否则攻击者可以拿 CSRF 校验当噪音放大器）；
   * 4. CSRF —— 只对写操作生效。
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        BodyNormalizerMiddleware,
        SecurityHeadersMiddleware,
        RateLimitMiddleware,
        CsrfMiddleware,
      )
      // Nest 11 的命名通配符写法，等价于自动转换后的 /{*path}，不再触发 LegacyRouteConverter 警告。
      .forRoutes('{*path}');
  }
}
