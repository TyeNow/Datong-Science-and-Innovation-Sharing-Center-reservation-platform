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

function timePart(value: Date | string): string {
  if (typeof value === "string") {
    if (/^\d{2}:\d{2}/.test(value)) return value.slice(0, 8);
    return dayjs(value).format("HH:mm:ss");
  }
  return dayjs(value).format("HH:mm:ss");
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
