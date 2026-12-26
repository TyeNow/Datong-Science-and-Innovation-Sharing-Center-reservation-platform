/**
 * V2.6.4 · 学生成果「公开申请」相关的迁移契约
 *
 * 背景（走查时真库联调暴露的 P0）：
 *   迁移 0044 曾把 showcases.public_request 落地成 VARCHAR(16) + CHECK 白名单，
 *   而 schema.prisma 声明的是枚举 ShowcasePublicRequest。
 *   两者不一致时 Prisma 生成的 SQL 带 ::"ShowcasePublicRequest" 类型转换，
 *   库里没有这个类型 → 所有 showcases 写入与按该列的筛选都报
 *   42704（type "public.ShowcasePublicRequest" does not exist）。
 *   管理员建成果、学生发布成果这些既有路径同样会挂 —— 与本次功能无关，
 *   是 0044 落地当天就有的漂移。
 *
 *   修复方式：让 0044 直接建枚举类型（该迁移当时尚未上线，
 *   不存在「已执行过需要补救」的约束，就地改掉比追加一个补丁迁移更干净）。
 *
 * 本测试锁住的不变量（与具体落在哪个迁移文件无关）：
 *   1) 迁移链里必须真的建出 ShowcasePublicRequest 枚举类型；
 *   2) public_request 列必须落到这个枚举类型上，而不是 VARCHAR；
 *   3) 枚举取值与 schema 声明一一对应；
 *   4) 建类型要幂等（先查 pg_type），默认值要跟着枚举类型走。
 */
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const MIGRATIONS_DIR = join(API_ROOT, 'prisma', 'migrations');
const SCHEMA = join(API_ROOT, 'prisma', 'schema.prisma');

/** 迁移链里所有 migration.sql 拼起来，用于找「谁建了这个类型」。 */
const allMigrations = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => {
    const file = join(MIGRATIONS_DIR, e.name, 'migration.sql');
    try {
      return { name: e.name, sql: readFileSync(file, 'utf8') };
    } catch {
      return { name: e.name, sql: '' };
    }
  });

const schema = readFileSync(SCHEMA, 'utf8');
const m44 = readFileSync(
  join(MIGRATIONS_DIR, '0044_showcase_public_request_system_settings', 'migration.sql'),
  'utf8',
);

describe('showcases.public_request 的列类型与 schema 对齐', () => {
  it('schema 声明的是枚举 ShowcasePublicRequest', () => {
    expect(schema).toMatch(/enum ShowcasePublicRequest/);
    expect(schema).toMatch(/publicRequest\s+ShowcasePublicRequest\s+@default\(none\)/);
  });

  it('迁移链里建出了 ShowcasePublicRequest 枚举类型', () => {
    const builders = allMigrations.filter((m) =>
      /CREATE TYPE "ShowcasePublicRequest" AS ENUM/.test(m.sql),
    );
    expect(builders.length).toBeGreaterThan(0);
    // 建类型前必须先查 pg_type，保证幂等
    expect(builders[0].sql).toMatch(
      /IF NOT EXISTS \(SELECT 1 FROM pg_type WHERE typname = 'ShowcasePublicRequest'\)/,
    );
  });

  it('public_request 列落在枚举类型上，不是 VARCHAR', () => {
    // 这是 P0 的核心：列类型必须是枚举，否则 Prisma 的 ::"ShowcasePublicRequest" 转换直接报 42704
    expect(m44).toMatch(
      /ADD COLUMN IF NOT EXISTS public_request "ShowcasePublicRequest" NOT NULL DEFAULT 'none'/,
    );
    // 迁移链里不允许再把这一列建成 VARCHAR + CHECK —— 那正是漂移的来源
    const varcharVersions = allMigrations.filter((m) =>
      /ADD COLUMN IF NOT EXISTS public_request VARCHAR/.test(m.sql),
    );
    expect(varcharVersions).toHaveLength(0);
  });

  it('默认值跟着枚举类型走', () => {
    // 迁移里写 DEFAULT 'none' 即可 —— PostgreSQL 会按列类型隐式转成
    // 'none'::"ShowcasePublicRequest"（真库实测确认），不必在 SQL 里显式写转换。
    expect(m44).toMatch(/ADD COLUMN IF NOT EXISTS public_request "ShowcasePublicRequest" NOT NULL DEFAULT 'none'/);
  });

  it('public_request 的取值与枚举一一对应，没有拼错', () => {
    const values =
      allMigrations
        .map((m) => m.sql.match(/AS ENUM \(([^)]*)\)/)?.[1] ?? '')
        .find((v) => v.includes('none')) ?? '';
    for (const v of ['none', 'pending', 'approved', 'rejected']) {
      expect(values).toContain(`'${v}'`);
    }
    // 白名单里不能混进枚举之外的值
    expect(values).not.toMatch(/published|rejected_by/);
  });
});
