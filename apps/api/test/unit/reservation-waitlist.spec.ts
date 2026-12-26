/**
 * 预约候补/排队 · 纯逻辑测试（V2.9.5）
 *
 * 候补记录独立于 reservations 主表（主表有 GiST 时段排他约束，候补不能落入其中）。
 * 这里验证：FIFO 顺序、状态机、去重、转向可转正判定。严禁任何签到语义。
 */
import {
  pickNextWaitlist,
  canJoinWaitlist,
  canCancelWaitlist,
  WAITLIST_STATUS,
} from "../../src/modules/reservations/waitlist.logic";

const base = (over: Record<string, unknown> = {}) => ({
  id: "w1", lab_id: "lab1", user_id: "u1",
  date: "2026-12-20", period_ids: ["p1", "p2"],
  status: "waiting", created_at: "2026-12-15T09:00:00Z", ...over,
});

describe("预约候补 FIFO 选择", () => {
  it("只选 waiting，按 created_at 升序取最早一个", () => {
    const picked = pickNextWaitlist([
      base({ id: "w3", created_at: "2026-12-15T11:00:00Z" }),
      base({ id: "w1", created_at: "2026-12-15T09:00:00Z" }),
      base({ id: "w2", created_at: "2026-12-15T10:00:00Z" }),
    ]);
    expect(picked?.id).toBe("w1");
  });

  it("忽略已转正/已取消的候补", () => {
    const picked = pickNextWaitlist([
      base({ id: "done", status: "promoted", created_at: "2026-12-15T08:00:00Z" }),
      base({ id: "gone", status: "cancelled", created_at: "2026-12-15T08:30:00Z" }),
      base({ id: "ok", status: "waiting", created_at: "2026-12-15T09:00:00Z" }),
    ]);
    expect(picked?.id).toBe("ok");
  });

  it("没有可转正候补返回 null", () => {
    expect(pickNextWaitlist([])).toBeNull();
    expect(pickNextWaitlist([base({ status: "promoted" })])).toBeNull();
  });
});

describe("候补状态机", () => {
  it("状态取值固定三档，不含任何签到语义", () => {
    expect(WAITLIST_STATUS).toEqual(["waiting", "promoted", "cancelled"]);
  });

  it("只有 waiting 能加入判断通过；重复活跃候补被拒", () => {
    expect(canJoinWaitlist({ activeCount: 0 })).toBe(true);
    expect(canJoinWaitlist({ activeCount: 1 })).toBe(false);
    expect(canJoinWaitlist({ activeCount: 5 })).toBe(false);
  });

  it("只有 waiting 能取消", () => {
    expect(canCancelWaitlist("waiting")).toBe(true);
    expect(canCancelWaitlist("promoted")).toBe(false);
    expect(canCancelWaitlist("cancelled")).toBe(false);
  });
});
