import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export class AiChatDto {
  /** 最近若干轮对话；服务端会做白名单清洗并截断，只取可信字段。 */
  @IsArray()
  @ArrayMaxSize(20)
  messages!: Array<{ role: string; content: string }>;
}

/** 从模型厂商拉取可用模型；不传时沿用后台已保存的地址与密钥。 */
export class AiModelsDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  base_url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  api_key?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  provider?: string;
}

export class AiConfigDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  provider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  base_url?: string;

  /** 仅在需要新增/更换 KEY 时传；留空表示沿用已保存的密钥 */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  api_key?: string;

  /** 清除已保存的密钥并停用助手（后台换厂商或下线时用） */
  @IsOptional()
  @IsBoolean()
  clear_api_key?: boolean;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  system_prompt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  welcome?: string;

  /** 首页预设问题；最多 8 条，每条不超过 80 字 */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  quick_asks?: string[];
}
