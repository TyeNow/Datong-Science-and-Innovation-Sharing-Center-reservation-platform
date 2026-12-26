import { IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

/** 博客图文块。后端会做白名单清洗，只保留下列字段，避免把任意 JSON 透传到前端。 */
export type ShowcaseBlock = {
  type: "heading" | "paragraph" | "image";
  text?: string;
  src?: string;
  caption?: string;
};

export const BLOCK_TYPES = ["heading", "paragraph", "image"] as const;

export class CreateShowcaseDto {
  @IsString()
  @MaxLength(120)
  title!: string;

  /**
   * 成果归属到哪个学生。
   *
   * 管理员 / 教师代替学生记录成果时必须写 —— 学生成果的归属人是
   * 「谁做的」，不是「谁录的」，否则成果墙与本班筛选都指不到人。
   * 不写就是平台级成果（首页那一批），不归属于任何学生。
   */
  @IsOptional()
  @IsUUID()
  author_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string;

  /** 纯文本正文，按空行分段渲染；与 blocks 可同时使用 */
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  content?: string;

  /** 富文本正文 HTML；服务端会做白名单清洗，只允许排版标签与安全链接 */
  @IsOptional()
  @IsString()
  @MaxLength(60000)
  body_html?: string;

  /** 图文块，按顺序渲染：[{ type, text?, src?, caption? }] */
  @IsOptional()
  @IsArray()
  blocks?: ShowcaseBlock[];

  @IsOptional()
  @IsString()
  cover_storage_key?: string;

  @IsOptional()
  @IsIn(["school_only", "campus_network_readonly", "internet_public"])
  visibility?: "school_only" | "campus_network_readonly" | "internet_public";

  @IsOptional()
  @IsBoolean()
  contains_minors?: boolean;

  @IsOptional()
  @IsIn(["unverified", "verified", "not_applicable"])
  consent_status?: "unverified" | "verified" | "not_applicable";
}

export class UpdateShowcaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  content?: string;

  /** 富文本正文 HTML；服务端会做白名单清洗 */
  @IsOptional()
  @IsString()
  @MaxLength(60000)
  body_html?: string;

  @IsOptional()
  @IsArray()
  blocks?: ShowcaseBlock[];

  @IsOptional()
  @IsString()
  cover_storage_key?: string;

  @IsOptional()
  @IsIn(["school_only", "campus_network_readonly", "internet_public"])
  visibility?: "school_only" | "campus_network_readonly" | "internet_public";

  @IsOptional()
  @IsBoolean()
  contains_minors?: boolean;

  @IsOptional()
  @IsIn(["unverified", "verified", "not_applicable"])
  consent_status?: "unverified" | "verified" | "not_applicable";
}

export class RejectShowcaseDto {
  @IsString()
  reason!: string;
}
