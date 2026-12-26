/**
 * V2.3 · 学生端「发布免审」契约测试（补齐 F1）
 *
 * 背景：V2.2 的交付口径写明「保留学生端成果入口，发布免审；仅删除成果需提交申请走审核」，
 * 但代码里 POST /showcases 一直挂着 @Roles("admin")，学生既发不了、成果也没有作者归属——
 * 口径写了、代码没落地。三角色走查（#116）就是在这里撞到 403 的。
 *
 * 本测试锁住五件事：
 *  1. 学生自助发布走独立前缀 /student-showcases，且只对 student 开放；
 *  2. 发布免审：状态直接 published，不再落 pending_review；
 *  3. 可见性强制 school_only —— 学生不能把成果直接挂到外网；
 *  4. 授权状态不信任客户端：consent_status 固定 unverified，不接受前端传 verified；
 *  5. 删除仍然只能走 showcase-deletion-requests 审核流，学生侧不提供直删接口。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.service.ts');
const STUDENT_CTRL = join(
  API_ROOT,
  'src',
  'modules',
  'showcases',
  'student-showcases.controller.ts',
);
const MODULE = join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.module.ts');
const SCHEMA = join(API_ROOT, 'prisma', 'schema.prisma');
const MIGRATION = join(
  API_ROOT,
  'prisma',
  'migrations',
  '0030_showcase_author',
  'migration.sql',
);

const service = readFileSync(SERVICE, 'utf8');
const ctrl = readFileSync(STUDENT_CTRL, 'utf8');
const mod = readFileSync(MODULE, 'utf8');
const schema = readFileSync(SCHEMA, 'utf8');
const migration = readFileSync(MIGRATION, 'utf8');

describe('学生端发布免审（F1 补齐）', () => {
  it('学生自助发布走独立控制器前缀，且只对 student 开放', () => {
    expect(ctrl).toMatch(/@Controller\(\s*["']student-showcases["']\s*\)/);
    expect(ctrl).toMatch(/@Roles\(\s*["']student["']\s*\)/);
    // 模块里必须注册了，否则路由不会生效
    expect(mod).toMatch(/StudentShowcasesController/);
  });

  it('发布免审：学生创建即 published', () => {
    const m = service.match(/async createByStudent\([\s\S]{0,2000}?\n {2}\}/);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/status:\s*["']published["']/);
  });

  it('可见性强制校内，学生无法自行外网公开', () => {
    const m = service.match(/async createByStudent\([\s\S]{0,2000}?\n {2}\}/);
    expect(m![0]).toMatch(/visibility:\s*["']school_only["']/);
  });

  it('授权状态不信任客户端，固定未核验', () => {
    const m = service.match(/async createByStudent\([\s\S]{0,2000}?\n {2}\}/);
    expect(m![0]).toMatch(/consentStatus:\s*["']unverified["']/);
    // 不能出现把 dto.consent_status 直接写库的写法
    expect(m![0]).not.toMatch(/consentStatus:\s*dto\.consent_status/);
  });

  it('成果记录归属人，便于区分「我发布的」', () => {
    expect(schema).toMatch(/authorId\s+String\?\s+@map\("author_id"\)\s+@db\.Uuid/);
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS author_id/);
    const m = service.match(/async createByStudent\([\s\S]{0,2000}?\n {2}\}/);
    expect(m![0]).toMatch(/authorId:\s*actor\.id/);
  });

  it('学生侧不提供直删接口，删除仍走审核流', () => {
    // 学生控制器里不能出现 Delete 装饰器
    expect(ctrl).not.toMatch(/@Delete\(/);
    // 管理员的删除接口仍然只在 admin 侧
    const adminCtrl = readFileSync(
      join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.controller.ts'),
      'utf8',
    );
    expect(adminCtrl).toMatch(/@Delete\(":id"\)\s*\n\s*@Roles\("admin"\)/);
  });
});
