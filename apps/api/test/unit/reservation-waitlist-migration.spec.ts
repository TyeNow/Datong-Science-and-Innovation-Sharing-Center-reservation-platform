/**
 * 预约候补表 · 迁移与 schema 一致性守卫（V2.9.5）
 * 迁移写错列、schema 漏字段、误加签到字段，都会在 CI 阶段被拦下。
 */
import { readFileSync } from "fs";
import { join } from "path";

const API_ROOT = join(__dirname, "..", "..");
const MIG = readFileSync(
  join(API_ROOT, "prisma", "migrations", "0048_reservation_waitlist", "migration.sql"),
  "utf8",
);
const SCHEMA = readFileSync(join(API_ROOT, "prisma", "schema.prisma"), "utf8");

describe("预约候补表迁移", () => {
  it("建表含排队所需列，无签到/到场核验字段", () => {
    for (const col of ["lab_id", "user_id", "date", "period_ids", "status", "client_token", "created_at"]) {
      expect(MIG).toMatch(new RegExp(`\\b${col}\\b`));
    }
    // 严禁签到语义
    expect(MIG).not.toMatch(/check_in|sign_in|签到|核销|verified_at/);
  });

  it("status 三档约束 + FIFO 索引 + 活跃去重 + 幂等 token", () => {
    expect(MIG).toMatch(/CHECK \(status IN \('waiting', 'promoted', 'cancelled'\)\)/);
    expect(MIG).toMatch(/idx_waitlist_fifo/);
    expect(MIG).toMatch(/WHERE status = 'waiting'/);
    expect(MIG).toMatch(/reservation_waitlists_token_unique/);
  });

  it("schema 的 model 反向关系齐全，Prisma 可生成", () => {
    expect(SCHEMA).toMatch(/model ReservationWaitlist \{/);
    expect(SCHEMA).toMatch(/waitlists\s+ReservationWaitlist\[\]/); // Lab 与 User 各一处
    expect((SCHEMA.match(/waitlists\s+ReservationWaitlist\[\]/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(SCHEMA).toMatch(/@@map\("reservation_waitlists"\)/);
  });
});
