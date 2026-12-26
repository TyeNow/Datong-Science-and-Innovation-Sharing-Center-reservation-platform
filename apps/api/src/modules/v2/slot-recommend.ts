/**
 * 智能时段推荐 · 打分（V2.9.5）
 *
 * 数据基础：近 N 天该实验室各节次的历史预约次数（仅 approved/completed）。
 * 策略：预约越少越空闲 → 越推荐。目的是把需求从爆满时段引导到冷门时段，
 * 提升整体利用率。只读派生，不改任何预约数据，也不涉及签到。
 */

export type SlotStat = { period_id: string; bookings: number; sort_no?: number };
export type RankedSlot = {
  period_id: string;
  bookings: number;
  score: number;
  recommended: boolean;
  reason: string;
};

const TOP_N = 3;
const BASE_SCORE = 100;
const STEP = 5;

/** 由历史预约次数排序并打分；返回顺序即推荐优先级（高到低）。 */
export function rankSlotScores(stats: SlotStat[]): RankedSlot[] {
  const normalized = stats.map((s) => ({
    period_id: String(s.period_id ?? ""),
    bookings: Math.max(0, Number(s.bookings) || 0),
    sort_no: Number.isFinite(s.sort_no) ? Number(s.sort_no) : Number.MAX_SAFE_INTEGER,
  }));
  // 冷门优先；同次数按节次顺序（sort_no）、再按 id 兜底，保证输出稳定且符合直觉。
  normalized.sort((a, b) =>
    a.bookings !== b.bookings
      ? a.bookings - b.bookings
      : a.sort_no !== b.sort_no
        ? a.sort_no - b.sort_no
        : a.period_id.localeCompare(b.period_id),
  );
  return normalized.map((s, i) => {
    const score = Math.max(0, BASE_SCORE - s.bookings * STEP);
    const recommended = i < TOP_N;
    const reason =
      s.bookings === 0
        ? "近期空闲，推荐预约"
        : recommended
          ? "近期较少预约，推荐选择"
          : "近期较热门，可能冲突";
    return {
      period_id: s.period_id,
      bookings: s.bookings,
      score,
      recommended,
      reason,
    };
  });
}
