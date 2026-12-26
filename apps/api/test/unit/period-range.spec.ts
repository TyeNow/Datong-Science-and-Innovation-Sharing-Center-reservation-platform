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
});
