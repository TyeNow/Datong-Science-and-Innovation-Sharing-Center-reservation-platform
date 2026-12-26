import { experimentRequestPublic } from "../../src/modules/experiment-requests/experiment-request.mapper";

/**
 * 小程序与网页都要知道"申请的是哪一天哪几节"。
 * 这两个字段挂在关联占用上，mapper 不读就会静默返回 null，
 * 前端只能显示"待定"——用户以为没提交成功。
 */
describe("experimentRequestPublic", () => {
  const base = {
    id: "r1",
    userId: "u1",
    labId: "l1",
    title: "探究单摆周期",
    description: null,
    status: "pending",
    dueAt: new Date("2026-11-06T15:59:59.000Z"),
    slaOverdue: false,
    reservationId: "res1",
    submittedBy: null,
    rejectReasonCode: null,
    rejectReasonDetail: null,
  };

  it("带回关联占用的日期与节次", () => {
    const out = experimentRequestPublic({
      ...base,
      reservation: {
        date: new Date("2026-11-11T00:00:00.000Z"),
        periodIds: ["p1", "p2"],
        startsAt: new Date("2026-11-11T00:00:00.000Z"),
        endsAt: new Date("2026-11-11T01:30:00.000Z"),
        status: "pending",
      },
    });
    expect(out.date).toBe("2026-11-11");
    expect(out.period_ids).toEqual(["p1", "p2"]);
    expect(out.reservation_status).toBe("pending");
  });

  it("没有关联占用时给出空值而不是抛错", () => {
    const out = experimentRequestPublic({ ...base, reservation: null });
    expect(out.date).toBeNull();
    expect(out.period_ids).toEqual([]);
    expect(out.starts_at).toBeNull();
  });
});
