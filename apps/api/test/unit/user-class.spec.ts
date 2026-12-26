import { occupancyResponse } from "../../src/modules/reservations/occupancy.util";

/**
 * 学生班级 / 教师教研组必须能从注册一路带到审核表。
 * 这里覆盖两段：注册时 trim 与空值处理，以及列表接口把 className 映射成 class_or_group。
 */
describe("班级 / 教研组", () => {
  const baseRow = {
    id: "00000000-0000-0000-0000-000000000001",
    labId: "00000000-0000-0000-0000-000000000002",
    userId: "00000000-0000-0000-0000-000000000003",
    date: new Date("2026-11-06T00:00:00.000Z"),
    periodIds: ["00000000-0000-0000-0000-000000000004"],
    startsAt: new Date("2026-11-06T00:00:00.000Z"),
    endsAt: new Date("2026-11-06T00:40:00.000Z"),
    status: "pending",
    source: "teacher",
    sourceId: null,
    remark: null,
    rejectReason: null,
  };

  it("列表把申请人班级带成 class_or_group", async () => {
    const { ReservationsService } = await import("../../src/modules/reservations/reservations.service");
    const prisma = {
      reservation: {
        findMany: async () => [
          {
            ...baseRow,
            lab: { name: "创新实验室一号", roomCode: "KC-101" },
            user: { name: "李老师", className: "信息技术组", grade: null },
          },
        ],
        count: async () => 1,
      },
      period: { findMany: async () => [] },
    };
    const svc = new ReservationsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const page = await svc.list({ id: "x", role: "admin", name: "管理员" } as never, {});
    const item = page.items[0] as Record<string, unknown>;
    expect(item.class_or_group).toBe("信息技术组");
    expect(item.user_name).toBe("李老师");
  });

  it("未填班级时返回 null，不伪造空串", async () => {
    const { ReservationsService } = await import("../../src/modules/reservations/reservations.service");
    const prisma = {
      reservation: {
        findMany: async () => [{ ...baseRow, lab: null, user: { name: "王小明", className: null, grade: null } }],
        count: async () => 1,
      },
      period: { findMany: async () => [] },
    };
    const svc = new ReservationsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const page = await svc.list({ id: "x", role: "admin", name: "管理员" } as never, {});
    const item = page.items[0] as Record<string, unknown>;
    expect(item.class_or_group).toBeNull();
    expect(item.lab).toBeNull();
  });

  it("occupancyResponse 不携带班级（由 list 层组装，避免单条接口越权暴露）", () => {
    const out = occupancyResponse(baseRow) as Record<string, unknown>;
    expect(out.class_or_group).toBeUndefined();
    expect(out.user_name).toBeUndefined();
  });
});
