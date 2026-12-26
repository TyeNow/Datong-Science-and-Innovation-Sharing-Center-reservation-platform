import { Body, Controller, Get, HttpCode, Post, Req, UsePipes, ValidationPipe } from "@nestjs/common";
import { Public } from "../../common/decorators/public.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { AuthService } from "./auth.service";
import { ChangePasswordDto, LoginDto } from "./dto/login.dto";
import { SubmitNicknameDto } from "./dto/nickname.dto";
import { RegisterDto, RegistrationCredentialsDto, ResubmitRegistrationDto } from "./dto/registration.dto";
import { WxBindAccountDto, WxBindDto, WxCodeDto } from "./dto/wx.dto";

@Controller("auth")
export class AuthController {
  constructor(private readonly service: AuthService) {}

  @Public()
  @Post("login")
  login(
    @Body() dto: LoginDto,
    @Req() req: { ip?: string; headers: Record<string, string | undefined> },
  ) {
    const ip = req.ip || "0.0.0.0";
    const ua = req.headers["user-agent"] || "";
    return this.service.login(dto, ip, ua);
  }

  @Public()
  @Post("register")
  register(@Body() dto: RegisterDto, @Req() req: { ip?: string }) {
    return this.service.register(dto, req.ip || "0.0.0.0");
  }

  /**
   * 查询注册审核状态。
   *
   * 这里挂了自己的宽松 ValidationPipe：全局管道开了 forbidNonWhitelisted，
   * 浏览器里多带一个字段（比如前端表单切换身份后的残留）就会整条 400，
   * 用户看到的只有「参数校验失败」。这里改成静默剥离未知字段，
   * 真正的必填与身份校验放在 service 层，用能看懂的话告诉用户。
   */
  @Public()
  @Post("registration/status")
  // 这是「查询」，不是「创建」——@Post 默认返回 201，会让访问日志里的创建数虚高。
  @HttpCode(200)
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  )
  registrationStatus(@Body() dto: RegistrationCredentialsDto, @Req() req: { ip?: string }) {
    return this.service.registrationStatus(dto, req.ip || "0.0.0.0");
  }

  @Public()
  @Post("registration/resubmit")
  resubmitRegistration(@Body() dto: ResubmitRegistrationDto, @Req() req: { ip?: string }) {
    return this.service.resubmitRegistration(dto, req.ip || "0.0.0.0");
  }

  @Post("change-password")
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.service.changePassword(user, dto);
  }

  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return this.service.me(user);
  }

  /** 学生申请修改昵称（需管理员审核后生效）。 */
  @Post("nickname")
  submitNickname(@CurrentUser() user: AuthUser, @Body() dto: SubmitNicknameDto) {
    return this.service.submitNickname(user, dto);
  }

  @Post("kiosk/heartbeat")
  heartbeat(@CurrentUser() user: AuthUser) {
    return this.service.heartbeat(user);
  }

  @Post("kiosk/logout")
  logout(@CurrentUser() user: AuthUser) {
    return this.service.logoutKiosk(user);
  }

  /**
   * 小程序一键登录：已绑定的微信直接返回令牌；
   * 未绑定返回 need_bind，前端再走手机号校验，不静默建号。
   */
  @Public()
  @Post("wx/login")
  wxLogin(@Body() dto: WxCodeDto) {
    return this.service.wxLogin(dto.code);
  }

  @Public()
  @Post("wx/bind")
  wxBind(@Body() dto: WxBindDto) {
    return this.service.wxBindByPhone(dto.code, dto.phone);
  }

  /** 无手机号的新注册账号用账号 + 密码绑定微信。 */
  @Public()
  @Post("wx/bind-by-account")
  wxBindByAccount(@Body() dto: WxBindAccountDto, @Req() req: { ip?: string }) {
    return this.service.wxBindByAccount(dto.code, dto.principal, dto.password, req.ip || "0.0.0.0");
  }

  @Post("wx/unbind")
  wxUnbind(@CurrentUser() user: AuthUser) {
    return this.service.wxUnbind(user);
  }
}
