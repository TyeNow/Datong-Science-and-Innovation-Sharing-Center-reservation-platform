import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { Errors } from "../errors/app-error";

dayjs.extend(utc);
dayjs.extend(timezone);

const TZ = "Asia/Shanghai";

export type PeriodLike = {
  id: string;
  startsLocal: Date | string;
  endsLocal: Date | string;
  sortNo: number;
};

/**
 * 取「墙上时钟」的时分秒。
 *
 * periods.starts_local / ends_local 在库里是 `@db.Time(0)`，Prisma 读出来是
 * **以 UTC 锚定的 Date**（1970-01-01T08:00:00.000Z 表示「08:00」）。
 * 这里必须按 UTC 取时分（toISOString），不能用 dayjs(value).format() ——
 * 后者按进程本地时区格式化，生产容器 TZ=Asia/Shanghai 下会多出 8 小时，
 * 再被下面的 dayjs.tz() 当上海本地时间解析一次，两次转换互相抵消成错值，
 * 最终第 3 节（10:00 上课）被存成 18:00。本地开发 TZ=UTC 时测不出来。
 */
function timePart(value: Date | string): string {
  if (typeof value === "string") {
    if (/^\d{2}:\d{2}/.test(value)) return value.slice(0, 8);
    return dayjs(value).format("HH:mm:ss");
  }
  return value.toISOString().slice(11, 19);
}

export function resolveRange(date: string, periodIds: string[], periods: PeriodLike[]): {
  startsAt: Date;
  endsAt: Date;
} {
  if (!periodIds.length) throw Errors.validation("period_ids 不能为空", { fields: ["period_ids"] });
  const map = new Map(periods.map((p) => [p.id, p]));
  const selected: PeriodLike[] = [];
  for (const id of periodIds) {
    const p = map.get(id);
    if (!p) throw Errors.validation("节次不存在", { fields: ["period_ids"] });
    selected.push(p);
  }
  selected.sort((a, b) => a.sortNo - b.sortNo);
  const start = timePart(selected[0].startsLocal);
  const end = timePart(selected[selected.length - 1].endsLocal);
  const startsAt = dayjs.tz(`${date} ${start}`, TZ).toDate();
  const endsAt = dayjs.tz(`${date} ${end}`, TZ).toDate();
  if (!(startsAt < endsAt)) throw Errors.validation("时段无效");
  return { startsAt, endsAt };
}
