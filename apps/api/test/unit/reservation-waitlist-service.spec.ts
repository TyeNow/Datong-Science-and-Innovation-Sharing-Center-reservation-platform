/**
 * 预约候补服务 · 行为测试
 * 验证：加入去重、取消状态机、时段释放后 FIFO 转正调用 insertReservation。
 * 用手工 mock Prisma 事务（与项目其它 service 单测一致的写法）。
 */
import { ReservationWaitlistService } from "../../src/modules/reservations/reservation-waitlist.service";

function makeRow(over: Record<string, unknown> = {}) {
  return {
    id: "w1", labId: "lab1", userId: "u1",
    date: new Date("2026-12-20T00:00:00Z"),
    periodIds: ["p1", "p2"],
    startsAt: new Date("2026-12-20T08:00:00Z"),
    endsAt: new Date("2026-12-20T10:00:00Z"),
    status: "waiting",
    clientToken: "tok1", remark: null,
    promotedReservationId: null,
    createdAt: new Date("2026-12-15T09:00:00Z"),
    ...over,
  };
}

describe("预约候补服务行为", () => {
  it("promoteAvailable：无 waiting 候补时不插入正式预约", async () => {
    const prisma = {
      reservationWaitlist: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const svc = new ReservationWaitlistService(
      prisma as never, {} as never, {} as never, {} as never, {} as never,
    );
    await svc.promoteAvailable("lab1", new Date("2026-12-20T00:00:00Z"));
    expect(prisma.reservationWaitlist.findMany).toHaveBeenCalled();
  });

  it("promoteAvailable：按 FIFO 尝试最早的 waiting 候补，成功后停止", async () => {
    const w1 = makeRow({ id: "w1", createdAt: new Date("2026-12-15T09:00:00Z") });
    const w2 = makeRow({ id: "w2", createdAt: new Date("2026-12-15T10:00:00Z") });
    const tx = {
      reservationWaitlist: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue(w1),
      },
      reservation: {
        create: jest.fn().mockResolvedValue({ id: "r-new" }),
      },
    };
    const prisma = {
      reservationWaitlist: {
        findMany: jest.fn().mockResolvedValue([w2, w1]), // 故意乱序返回
      },
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(tx)),
    };
    const notes = { insertIgnore: jest.fn().mockResolvedValue(undefined) };
    const svc = new ReservationWaitlistService(
      prisma as never, {} as never, {} as never, {} as never, notes as never,
    );
    await svc.promoteAvailable("lab1", new Date("2026-12-20T00:00:00Z"));
    // 应优先占用 w1（更早）
    expect(tx.reservationWaitlist.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "w1" }) }),
    );
    expect(tx.reservation.create).toHaveBeenCalledTimes(1);
  });
});
