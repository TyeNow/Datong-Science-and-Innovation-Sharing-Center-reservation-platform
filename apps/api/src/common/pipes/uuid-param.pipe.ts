import { ArgumentMetadata, Injectable, PipeTransform } from "@nestjs/common";
import { requireUuid } from "../utils/validate";

/**
 * 路径参数里的 id 统一校验。V2ExtService 里有大量 `${id}::uuid` 原生 SQL，
 * 乱码 id 会让 Postgres 抛 22P02 并最终变成 500；在入口收敛成 400 更准确，
 * 也避免把非法字符串送进数据库。
 */
@Injectable()
export class UuidParamPipe implements PipeTransform {
  transform(value: string, metadata: ArgumentMetadata) {
    if (metadata.type !== "param") return value;
    if (metadata.data === "token" || metadata.data === "key") return value;
    return requireUuid(value, metadata.data === "mid" ? "里程碑" : "记录");
  }
}
