import { addWorkdays } from "../../src/common/utils/workdays";

describe("addWorkdays", () => {
  it("Friday 16:00 plus 2 workdays is next Tuesday 23:59:59 Shanghai", () => {
    const from = new Date("2026-03-06T08:00:00.000Z");
    const due = addWorkdays(from, 2, []);
    expect(due.toISOString()).toBe("2026-03-10T15:59:59.000Z");
  });

  it("weekend submission starts from next workday", () => {
    const from = new Date("2026-03-07T08:00:00.000Z");
    const due = addWorkdays(from, 2, []);
    expect(due.toISOString()).toBe("2026-03-10T15:59:59.000Z");
  });

  it("skips holidays", () => {
    const from = new Date("2026-03-06T08:00:00.000Z");
    const due = addWorkdays(from, 2, ["2026-03-09"]);
    expect(due.toISOString()).toBe("2026-03-11T15:59:59.000Z");
  });
});
