import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";

dayjs.extend(utc);
dayjs.extend(timezone);

const TZ = "Asia/Shanghai";

/** 自主实验申请的审批时限（工作日）。建单、顺延、预览三处共用，别各写一份数字。 */
export const SLA_WORKDAYS = 2;

export type SkippedDay = { date: string; reason: "weekend" | "holiday" };

/**
 * 把「N 个工作日后到期」拆成可解释的明细：到期日 + 一路上跳过了哪些天。
 *
 * 后台假期管理页要把「SLA 到底跳过了什么」显示给管理员看，
 * 所以预览与真实计算必须共用这一份逻辑，不能另写一遍循环。
 */
export function workdayBreakdown(from: Date, days: number, holidays: string[]) {
  const holidaySet = new Set(holidays);
  let remaining = Math.max(0, days);
  let current = dayjs(from).tz(TZ).add(1, "day").startOf("day");
  const skipped: SkippedDay[] = [];
  // 防御：万一有人把未来 400 天全录成假期，也不能把进程卡死在 while 里。
  for (let guard = 0; remaining > 0 && guard < 400; guard += 1) {
    const date = current.format("YYYY-MM-DD");
    const dow = current.day();
    if (dow === 0 || dow === 6) skipped.push({ date, reason: "weekend" });
    else if (holidaySet.has(date)) skipped.push({ date, reason: "holiday" });
    else {
      remaining -= 1;
      if (remaining === 0) {
        return {
          dueAt: current.hour(23).minute(59).second(59).millisecond(0).toDate(),
          dueDate: date,
          skipped,
        };
      }
    }
    current = current.add(1, "day");
  }
  // 理论上到不了这里；真到了也给出一个确定的值，而不是 undefined。
  const fallback = current.hour(23).minute(59).second(59).millisecond(0);
  return { dueAt: fallback.toDate(), dueDate: fallback.format("YYYY-MM-DD"), skipped };
}

/** 申请审批时限：从提交时刻起算 N 个工作日，跳过周末与学校假期。 */
export function addWorkdays(from: Date, days: number, holidays: string[]): Date {
  return workdayBreakdown(from, days, holidays).dueAt;
}
