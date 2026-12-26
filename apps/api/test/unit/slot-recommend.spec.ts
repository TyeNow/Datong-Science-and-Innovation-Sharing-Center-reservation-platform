/**
 * 智能时段推荐 · 打分纯函数测试
 *
 * 目标：把预约需求从热门时段分流到冷门时段，提升实验室利用率。
 * 打分规则：历史预约次数越少 → 推荐分越高；已完全无历史的时段给基础高分；
 * 输出稳定排序（同分按 period id 字典序），避免前端标记跳动。
 */
import { rankSlotScores } from "../../src/modules/v2/slot-recommend";

describe("智能时段推荐打分", () => {
  it("冷门时段分数高于热门时段", () => {
    const ranked = rankSlotScores([
      { period_id: "p-hot", bookings: 20 },
      { period_id: "p-cold", bookings: 1 },
      { period_id: "p-mid", bookings: 8 },
    ]);
    expect(ranked.map((r) => r.period_id)).toEqual(["p-cold", "p-mid", "p-hot"]);
    expect(ranked[0].score).toBeGreaterThan(ranked[2].score);
  });

  it("零历史时段获得基础推荐分，且不排在最冷门之后", () => {
    const ranked = rankSlotScores([
      { period_id: "p-zero", bookings: 0 },
      { period_id: "p-some", bookings: 3 },
    ]);
    expect(ranked[0].period_id).toBe("p-zero");
    expect(ranked[0].score).toBeGreaterThan(0);
  });

  it("推荐标记只给前三名，其余为 false", () => {
    const ranked = rankSlotScores([
      { period_id: "a", bookings: 0 },
      { period_id: "b", bookings: 1 },
      { period_id: "c", bookings: 2 },
      { period_id: "d", bookings: 30 },
      { period_id: "e", bookings: 40 },
    ]);
    expect(ranked.filter((r) => r.recommended).map((r) => r.period_id)).toEqual(["a", "b", "c"]);
  });

  it("同分按 period_id 稳定排序", () => {
    const ranked = rankSlotScores([
      { period_id: "z", bookings: 5 },
      { period_id: "a", bookings: 5 },
      { period_id: "m", bookings: 5 },
    ]);
    expect(ranked.map((r) => r.period_id)).toEqual(["a", "m", "z"]);
  });

  it("同分按节次顺序 sort_no 优先（冷启动全零也能按第1/2/3节推荐）", () => {
    const ranked = rankSlotScores([
      { period_id: "p3", bookings: 0, sort_no: 3 },
      { period_id: "p1", bookings: 0, sort_no: 1 },
      { period_id: "p2", bookings: 0, sort_no: 2 },
      { period_id: "p4", bookings: 0, sort_no: 4 },
    ]);
    expect(ranked.map((r) => r.period_id)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(ranked.filter((r) => r.recommended).map((r) => r.period_id)).toEqual(["p1", "p2", "p3"]);
  });

  it("冷启动全零：前三名仍被标记推荐，不再返回空", () => {
    const ranked = rankSlotScores([
      { period_id: "a", bookings: 0, sort_no: 1 },
      { period_id: "b", bookings: 0, sort_no: 2 },
      { period_id: "c", bookings: 0, sort_no: 3 },
    ]);
    expect(ranked.length).toBe(3);
    expect(ranked.every((r) => r.recommended)).toBe(true);
  });

  it("空输入返回空数组", () => {
    expect(rankSlotScores([])).toEqual([]);
  });

  it("每条结果都有中文理由", () => {
    const ranked = rankSlotScores([{ period_id: "x", bookings: 0 }]);
    expect(ranked[0].reason).toMatch(/冷门|推荐|空闲/);
  });
});
