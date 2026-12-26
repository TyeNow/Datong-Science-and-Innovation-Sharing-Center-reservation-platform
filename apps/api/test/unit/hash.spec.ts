import { requestHash } from "../../src/common/utils/hash";

describe("requestHash", () => {
  it("ignores client_token and is stable", () => {
    const a = requestHash("POST", "/api/v1/reservations", {
      lab_id: "x",
      client_token: "11111111-1111-4111-8111-111111111111",
    });
    const b = requestHash("POST", "/api/v1/reservations", {
      client_token: "22222222-2222-4222-8222-222222222222",
      lab_id: "x",
    });
    expect(a).toBe(b);
  });
});
