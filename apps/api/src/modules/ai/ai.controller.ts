import { Body, Controller, Get, Post, Put } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { AiChatDto, AiConfigDto, AiModelsDto } from "./dto/ai.dto";
import { AiService } from "./ai.service";

@Controller("ai")
export class AiController {
  constructor(private readonly service: AiService) {}

  /** 提供商与模型预设，后台配置页与首页共用 */
  @Public()
  @Get("providers")
  providers() {
    return this.service.providers();
  }

  /** 首页据此决定是否显示助手入口、展示什么欢迎语与预设问题；不含密钥 */
  @Public()
  @Get("status")
  status() {
    return this.service.status();
  }

  /**
   * 对话必须登录后使用：不标 @Public，走全局 JwtAuthGuard。
   * 前端隐藏入口只是体验，真正的门禁在这里。
   */
  @Post("chat")
  chat(@CurrentUser() user: AuthUser, @Body() dto: AiChatDto) {
    return this.service.chat(dto, user.id);
  }

  /** 从模型厂商拉取可用模型；仅管理员，密钥不出服务器 */
  @Post("models")
  @Roles("admin")
  models(@Body() dto: AiModelsDto) {
    return this.service.models(dto);
  }

  @Get("config")
  @Roles("admin")
  config() {
    return this.service.config();
  }

  @Put("config")
  @Roles("admin")
  save(@Body() dto: AiConfigDto) {
    return this.service.saveConfig(dto);
  }
}
