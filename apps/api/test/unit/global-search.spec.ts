/**
 * 全局搜索增强 · SQL 列契约与隐私裁剪测试
 *
 * 背景：globalSearch 用裸 SQL  UNION 多张表，列写错编译期无感、运行时 500。
 * 且搜索是跨模块入口，一旦漏掉归属过滤，学生可能搜到别人的成果/参赛记录。
 * 这里静态比对「SQL 引用的列」与「迁移真实列」，并锁死隐私裁剪规则。
 */
import { readFileSync } from "fs";
import { join } from "path";

const API_ROOT = join(__dirname, "..", "..");
const SERVICE = readFileSync(
  join(API_ROOT, "src", "modules", "v2", "v2-ext.service.ts"),
  "utf8",
);

function globalSearchBody(): string {
  const start = SERVICE.indexOf("async globalSearch(");
  expect(start).toBeGreaterThan(-1);
  const tail = SERVICE.slice(start);
  const end = tail.indexOf("\n  async ");
  return end > 0 ? tail.slice(0, end) : tail;
}

/** 从 schema.prisma 的 model 定义抽列（@map 后的物理列名），这是最权威的列来源。 */
function columnsFromSchema(model: string): Set<string> {
  const schema = readFileSync(join(API_ROOT, "prisma", "schema.prisma"), "utf8");
  const re = new RegExp(`model\\s+${model}\\s*\\{([\\s\\S]*?)\\n\\}`, "m");
  const m = schema.match(re);
  const cols = new Set<string>();
  if (!m) return cols;
  for (const line of m[1].split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("///") || t.startsWith("//")) continue;
    const cm = t.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s/);
    if (!cm) continue;
    const mapped = t.match(/@map\("([^"]+)"\)/);
    cols.add((mapped ? mapped[1] : cm[1]).toLowerCase());
  }
  return cols;
}

describe("全局搜索增强", () => {
  it("覆盖五类结果：课题 / 随手记 / 共建 / 成果 / 参赛 / 用户", () => {
    const body = globalSearchBody();
    for (const kind of ["project", "quick", "cobuild", "showcase", "activity", "user"]) {
      expect(body).toContain(`'${kind}' AS kind`);
    }
  });

  it("成果分支只取已发布且非删除，学生另按作者裁剪", () => {
    const body = globalSearchBody();
    expect(body).toMatch(/FROM showcases s/);
    expect(body).toMatch(/s\.status\s*=\s*'published'/);
    expect(body).toMatch(/s\.deleted_at IS NULL/);
    // 学生只能看到自己的成果
    expect(body).toMatch(/s\.author_id\s*=\s*\$\{actor\.id\}/);
  });

  it("参赛分支只取非删除，学生另按本人裁剪；联系方式不下发", () => {
    const body = globalSearchBody();
    expect(body).toMatch(/FROM activity_submissions a/);
    expect(body).toMatch(/a\.deleted_at IS NULL/);
    expect(body).toMatch(/a\.student_id\s*=\s*\$\{actor\.id\}/);
    // contact 是敏感联系方式，不得出现在搜索投影里
    expect(body).not.toMatch(/a\.contact/);
  });

  it("用户分支仅教师/管理员可见，且不投影手机/邮箱", () => {
    const body = globalSearchBody();
    expect(body).toMatch(/actor\.role\s*===\s*"student"/);
    expect(body).toMatch(/isStudent\s*\?\s*Prisma\.sql` AND false`/);
    expect(body).toMatch(/FROM users u/);
    expect(body).not.toMatch(/u\.phone/);
    expect(body).not.toMatch(/u\.email/);
  });

  it("SQL 引用的 showcases / activity_submissions / users 列都真实存在", () => {
    const refs: Array<[string, string[]]> = [
      ["Showcase", ["id", "title", "summary", "status", "author_id", "deleted_at", "created_at"]],
      ["ActivitySubmission", ["id", "work_title", "direction", "description", "student_id", "deleted_at"]],
      ["User", ["id", "name", "class_name", "grade", "deleted_at"]],
    ];
    for (const [model, cols] of refs) {
      const real = columnsFromSchema(model);
      for (const c of cols) {
        // ${model}.${c} 应在 schema 中存在
        expect(real.has(c)).toBe(true);
      }
    }
  });
});
