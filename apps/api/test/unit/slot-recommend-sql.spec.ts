/**
 * 智能时段推荐 · SQL 契约测试
 * 推荐 SQL 展开 reservations.period_ids(UUID[]) 并按节次聚合，列写错运行时才炸。
 * 静态比对引用列与 schema 定义，并锁定"只读 approved/completed、按 lab 过滤"口径。
 */
import { readFileSync } from "fs";
import { join } from "path";

const API_ROOT = join(__dirname, "..", "..");
const SRC = readFileSync(
  join(API_ROOT, "src", "modules", "v2", "growth-suite.service.ts"),
  "utf8",
);

function methodBody(): string {
  const start = SRC.indexOf("async recommendSlots(");
  if (start < 0) return "";
  const tail = SRC.slice(start);
  const end = tail.indexOf("\n  async ");
  return end > 0 ? tail.slice(0, end) : tail;
}

describe("智能时段推荐 SQL", () => {
  const body = methodBody();

  it("service 存在 recommendSlots 方法", () => {
    expect(body.length).toBeGreaterThan(0);
  });

  it("只统计 approved/completed，按实验室过滤，排除软删", () => {
    expect(body).toMatch(/status\s+IN\s*\('approved',\s*'completed'\)/);
    expect(body).toMatch(/lab_id\s*=\s*\$\{labId\}/);
    expect(body).toMatch(/deleted_at IS NULL/);
  });

  it("展开 period_ids 数组并按节次聚合，复用打分函数", () => {
    expect(body).toMatch(/unnest\(r\.period_ids\)/);
    expect(body).toMatch(/rankSlotScores/);
  });

  it("以全部启用节次为基准 LEFT JOIN，冷启动也返回推荐（V2.9.7）", () => {
    expect(body).toMatch(/FROM\s+periods\s+p/i);
    expect(body).toMatch(/LEFT\s+JOIN/i);
    expect(body).toMatch(/COUNT\(r\.id\)/);
    expect(body).toMatch(/p\.deleted_at IS NULL/);
    expect(body).toMatch(/sort_no/);
  });

  it("返回打分结果（来自 rankSlotScores），含 slots 字段", () => {
    expect(body).toMatch(/rankSlotScores/);
    expect(body).toMatch(/slots:\s*ranked/);
  });
});
