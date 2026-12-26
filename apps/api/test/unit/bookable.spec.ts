import { isBookable } from "../../src/modules/labs/bookable";

describe("isBookable", () => {
  it("只看开放状态与软删，核验不再作为可预约门槛", () => {
    expect(isBookable({ openStatus: "open" })).toBe(true);
    expect(isBookable({ openStatus: "closed" })).toBe(false);
    expect(isBookable({ openStatus: "maintenance" })).toBe(false);
    expect(isBookable({ openStatus: "open", deletedAt: new Date() })).toBe(false);
  });
});
