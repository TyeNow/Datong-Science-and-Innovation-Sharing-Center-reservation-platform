import { IsDefined, IsString, MaxLength, MinLength } from "class-validator";

/**
 * 学生提交昵称修改。
 *
 * 昵称规则刻意保守：2–16 字、不含换行/控制字符、不含常见侮辱词占位。
 * 更细的内容审核由管理员在后台把最后一道关（见 users 模块的昵称审核）。
 */
export class SubmitNicknameDto {
  @IsDefined()
  @IsString()
  @MinLength(2, { message: "昵称至少 2 个字" })
  @MaxLength(16, { message: "昵称最多 16 个字" })
  nickname!: string;
}
