import { resolveRange } from "../../src/common/utils/period-range";

describe("resolveRange", () => {
  const p1 = {
    id: "11111111-1111-4111-8111-111111111111",
    sortNo: 1,
    startsLocal: "08:00:00",
    endsLocal: "08:45:00",
  };
  const p2 = {
    id: "22222222-2222-4222-8222-222222222222",
    sortNo: 2,
    startsLocal: "08:45:00",
    endsLocal: "09:30:00",
  };

  it("uses half-open span from min start to max end", () => {
    const r = resolveRange("2026-03-09", [p1.id, p2.id], [p1, p2]);
    expect(r.startsAt.toISOString()).toBe("2026-03-09T00:00:00.000Z");
    expect(r.endsAt.toISOString()).toBe("2026-03-09T01:30:00.000Z");
    expect(r.startsAt < r.endsAt).toBe(true);
  });

  it("rejects empty period_ids", () => {
    expect(() => resolveRange("2026-03-09", [], [p1])).toThrow();
  });

  /**
   * 回归：periods.starts_local 是 `@db.Time(0)`，Prisma 读出来是
   * **以 UTC 锚定的 Date**（1970-01-01T08:00:00.000Z 表示「08:00」）。
   * 旧实现用 dayjs(value).format("HH:mm:ss")，按进程本地时区格式化，
   * 生产容器 TZ=Asia/Shanghai 下会多出 8 小时 —— 第 3 节（10:00 上课）
   * 被存成 18:00。本地开发 TZ=UTC 时测不出来，所以一直没被发现。
   * 这条用例显式在 TZ=Asia/Shanghai 下跑，锁住行为。
   */
  describe("Date 分支（@db.Time 读出的 UTC 锚定 Date）", () => {
    const origTz = process.env.TZ;
    afterEach(() => {
      if (origTz === undefined) delete process.env.TZ;
      else process.env.TZ = origTz;
    });

    it("Asia/Shanghai 下第 3 节仍解析为本地 10:00（= 02:00Z）", () => {
      process.env.TZ = "Asia/Shanghai";
      const p3 = {
        id: "33333333-3333-4333-8333-333333333333",
        sortNo: 3,
        startsLocal: new Date("1970-01-01T10:00:00.000Z"),
        endsLocal: new Date("1970-01-01T10:45:00.000Z"),
      };
      const r = resolveRange("2026-11-27", [p3.id], [p3]);
      expect(r.startsAt.toISOString()).toBe("2026-11-27T02:00:00.000Z");
      expect(r.endsAt.toISOString()).toBe("2026-11-27T02:45:00.000Z");
    });

    it("Asia/Shanghai 下晚间节次（20:00）不跨日", () => {
      process.env.TZ = "Asia/Shanghai";
      const p7 = {
        id: "77777777-7777-4777-8777-777777777777",
        sortNo: 7,
        startsLocal: new Date("1970-01-01T20:00:00.000Z"),
        endsLocal: new Date("1970-01-01T20:45:00.000Z"),
      };
      const r = resolveRange("2026-11-27", [p7.id], [p7]);
      expect(r.startsAt.toISOString()).toBe("2026-11-27T12:00:00.000Z");
      expect(r.startsAt.toISOString().slice(0, 10)).toBe("2026-11-27");
    });

    it("UTC 与 Asia/Shanghai 下结果一致", () => {
      const p4 = {
        id: "44444444-4444-4444-8444-444444444444",
        sortNo: 4,
        startsLocal: new Date("1970-01-01T14:00:00.000Z"),
        endsLocal: new Date("1970-01-01T14:45:00.000Z"),
      };
      process.env.TZ = "UTC";
      const utc = resolveRange("2026-11-27", [p4.id], [p4]).startsAt.toISOString();
      process.env.TZ = "Asia/Shanghai";
      const sh = resolveRange("2026-11-27", [p4.id], [p4]).startsAt.toISOString();
      expect(utc).toBe("2026-11-27T06:00:00.000Z");
      expect(sh).toBe(utc);
    });
  });
});
