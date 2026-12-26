/**
 * 预约候补/排队 · 纯逻辑（V2.9.5）
 *
 * 候补与签到是两件完全不同的事：候补是"时段被占满时排队，等释放后按先来后到自动补位"，
 * 不涉及任何到场核验/签到码/核销。本模块只做排队顺序与状态流转判定，不碰预约主表的时段约束。
 */

export const WAITLIST_STATUS = ["waiting", "promoted", "cancelled"] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUS)[number];

/**
 * FIFO 选择只依赖 id / status / created_at 三个字段；
 * 其余业务字段在调用方持有，这里声明为可选以兼容 camelCase 的 Prisma 行。
 */
export type WaitlistEntry = {
  id: string;
  status: WaitlistStatus | string;
  created_at: string;
  lab_id?: string;
  user_id?: string;
  date?: string;
  period_ids?: string[];
};

/** FIFO：从 waiting 候补里按创建时间升序取最早一个。 */
export function pickNextWaitlist<T extends WaitlistEntry>(entries: T[]): T | null {
  const waiting = entries.filter((e) => e.status === "waiting");
  if (waiting.length === 0) return null;
  waiting.sort((a, b) => {
    const ta = Date.parse(a.created_at);
    const tb = Date.parse(b.created_at);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    // 时间相同或非法时按 id 兜底，保证顺序稳定
    return String(a.id).localeCompare(String(b.id));
  });
  return waiting[0]!;
}

/** 同一用户+实验室+日期+节次只允许一条活跃候补，防止反复排队。 */
export function canJoinWaitlist(input: { activeCount: number }): boolean {
  return input.activeCount <= 0;
}

/** 只有 waiting 状态可取消；转正/已取消不可重复取消。 */
export function canCancelWaitlist(status: string): boolean {
  return status === "waiting";
}
