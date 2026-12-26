import { occupancyResponse } from "../../src/modules/reservations/occupancy.util";

/**
 * 审核表能否被人读懂，取决于列表接口有没有把关联名称带出来。
 * 这里锁住两点：occupancyResponse 只做基础字段映射（不吞字段），
 * 以及 ReservationsService.list 确实组装了 user_name / lab / period_names。
 */
describe("预约列表的可读字段", () => {
  const row = {
    id: "00000000-0000-0000-0000-000000000001",
    labId: "00000000-0000-0000-0000-000000000002",
    userId: "00000000-0000-0000-0000-000000000003",
    date: new Date("2026-11-05T00:00:00.000Z"),
    periodIds: ["00000000-0000-0000-0000-000000000004"],
    startsAt: new Date("2026-11-05T00:00:00.000Z"),
    endsAt: new Date("2026-11-05T00:40:00.000Z"),
    status: "pending",
    source: "teacher",
    sourceId: null,
    remark: "结构测试",
    rejectReason: null,
  };

  it("occupancyResponse 保留基础字段且日期取到天", () => {
    const out = occupancyResponse(row);
    expect(out.date).toBe("2026-11-05");
    expect(out.lab_id).toBe(row.labId);
    expect(out.status).toBe("pending");
    expect(out.remark).toBe("结构测试");
  });

  it("拼接后的响应带得出申请人、实验室与节次名称", async () => {
    const { ReservationsService } = await import("../../src/modules/reservations/reservations.service");
    const prisma = {
      reservation: {
        findMany: async () => [
          {
            ...row,
            lab: { name: "创新实验室一号", roomCode: "KC-101" },
            user: { name: "张三" },
          },
        ],
        count: async () => 1,
      },
      period: {
        findMany: async () => [{ id: "00000000-0000-0000-0000-000000000004", name: "第一节" }],
      },
    };
    const svc = new ReservationsService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const page = await svc.list({ id: "x", role: "admin", name: "管理员" } as never, {});
    const item = page.items[0] as Record<string, unknown>;
    expect(item.user_name).toBe("张三");
    expect(item.lab).toEqual({ name: "创新实验室一号", room_code: "KC-101" });
    expect(item.period_names).toEqual(["第一节"]);
  });
});
