/**
 * 活动与比赛模块契约
 *
 * 规则：
 *  - 通知可见性三选一：teacher / student / both（师生共建）
 *  - 状态流转：draft → published → off_shelf，下架可重发
 *  - 提交：仅学生、单次、软删除；仅管理员可下载附件
 *  - 数据隔离：老师只见 teacher/both，学生只见 student/both，管理员全见
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("活动与比赛 · 数据模型契约", () => {
  it("schema 定义活动通知与参赛提交两张表", () => {
    const schema = read("prisma/schema.prisma");
    expect(schema).toMatch(/model ActivityNotice\s*\{/);
    expect(schema).toMatch(/model ActivitySubmission\s*\{/);
    expect(schema).toMatch(/enum ActivityVisibility/);
    expect(schema).toMatch(/enum ActivityStatus/);
  });

  it("可见性包含老师/学生/师生共建三值", () => {
    const schema = read("prisma/schema.prisma");
    const block = schema.slice(
      schema.indexOf("enum ActivityVisibility"),
      schema.indexOf("}", schema.indexOf("enum ActivityVisibility")),
    );
    expect(block).toMatch(/teacher/);
    expect(block).toMatch(/student/);
    expect(block).toMatch(/both/);
  });

  it("状态包含草稿/已发布/已下架三值", () => {
    const schema = read("prisma/schema.prisma");
    const block = schema.slice(
      schema.indexOf("enum ActivityStatus"),
      schema.indexOf("}", schema.indexOf("enum ActivityStatus")),
    );
    expect(block).toMatch(/draft/);
    expect(block).toMatch(/published/);
    expect(block).toMatch(/off_shelf/);
  });

  it("存在对应迁移 SQL", () => {
    const mig = read("prisma/migrations/0047_activity_notice/migration.sql");
    expect(mig).toContain("activity_notices");
    expect(mig).toContain("activity_submissions");
  });

  it("Prisma 枚举映射到迁移中的小写数据库类型", () => {
    const schema = read("prisma/schema.prisma");
    const mig = read("prisma/migrations/0047_activity_notice/migration.sql");
    expect(schema).toContain('@@map("activity_visibility")');
    expect(schema).toContain('@@map("activity_status")');
    expect(mig).toContain("CREATE TYPE activity_visibility");
    expect(mig).toContain("CREATE TYPE activity_status");
  });
});

describe("活动与比赛 · 可见性与状态规则", () => {
  const rules = read("src/modules/activities/activity-visibility.ts");

  it("可见性过滤：老师只见 teacher/both，学生只见 student/both，管理员全见", () => {
    expect(rules).toMatch(/function visibleStatuses/);
    expect(rules).toContain('"teacher"');
    expect(rules).toContain('"student"');
    expect(rules).toContain('"both"');
    expect(rules).toContain("visibleVisibility");
  });

  it("状态流转校验：草稿可发布、已发布可下架、已下架可重发", () => {
    expect(rules).toMatch(/function canTransition/);
    expect(rules).toContain("draft");
    expect(rules).toContain("published");
    expect(rules).toContain("off_shelf");
  });
});

describe("活动与比赛 · 控制器权限", () => {
  const ctrl = read("src/modules/activities/activities.controller.ts");

  it("管理接口仅管理员，列表按登录态隔离，提交仅学生", () => {
    expect(ctrl).toMatch(/@Roles\("admin"\)/);
    expect(ctrl).toMatch(/@Roles\("student"\)/);
    expect(ctrl).toContain("listVisible");
    expect(ctrl).toContain("submit");
  });

  it("附件下载入口仅管理员", () => {
    expect(ctrl).toContain("downloadAttachment");
    const downloadMethod = ctrl.slice(ctrl.indexOf("downloadAttachment"));
    expect(downloadMethod).toMatch(/@Roles\("admin"\)/);
  });
});

describe("活动与比赛 · 上传白名单扩展", () => {
  const magic = read("src/modules/uploads/magic.ts");

  it("放行 word / excel，且魔数校验一致", () => {
    expect(magic).toMatch(/docx:/);
    expect(magic).toMatch(/xlsx:/);
    expect(magic).toMatch(/PK/);
  });

  it("上传接口允许学生提交附件", () => {
    const uploadCtrl = read("src/modules/uploads/uploads.controller.ts");
    expect(uploadCtrl).toMatch(/@Roles\([^)]*"student"[^)]*\)/);
  });
});
