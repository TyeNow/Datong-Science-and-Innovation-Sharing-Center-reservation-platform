import { ArrayMaxSize, IsArray, IsString, Matches } from "class-validator";

/** 实验室实拍图：只允许站内上传地址、站内图库路径与 http(s) 图片，挡掉 javascript:/data: 注入。 */
export class LabImagesDto {
  @IsArray()
  @ArrayMaxSize(8, { message: "每个实验室最多 8 张实拍图" })
  @IsString({ each: true })
  @Matches(/^(\/api\/v1\/uploads\/[0-9a-f-]{36}|\/gallery\/[\w\-./]+|https?:\/\/\S+)$/i, {
    each: true,
    message: "图片地址不合法",
  })
  images!: string[];
}
