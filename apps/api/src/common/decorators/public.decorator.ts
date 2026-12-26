import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * 可选登录：带 token 就解析成 req.user，不带（或 token 无效）按匿名放行。
 *
 * 用在「登录后看得更多、未登录也能看公开部分」的接口上，
 * 例如成果详情：已登录按角色可见范围（学生本人 / 教师本班 / 管理员全部），
 * 未登录只等同公开详情。与 @Public() 的区别：不短路鉴权，仍尝试解析身份。
 */
export const IS_OPTIONAL_AUTH_KEY = "isOptionalAuth";
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
