import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { map } from "rxjs/operators";

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<{
      statusCode: number;
      setHeader: (k: string, v: string) => void;
    }>();
    res.setHeader("Cache-Control", "no-store");
    return next.handle().pipe(
      map((data) => {
        if (data && typeof data === "object" && "code" in (data as object)) {
          return data;
        }
        return { code: 0, data: data ?? {}, message: "" };
      }),
    );
  }
}
