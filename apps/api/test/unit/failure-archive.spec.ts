/**
 * V2.4 · 失败与试错档案契约测试
 *
 * 背景：成长档案里只有「做成了什么」，没有「没做成什么」。
 * 本测试锁住六件事：
 *  1. 结构化字段齐备：没做成什么 / 原因 / 改进 / 分类 / 轮次 / 状态；
 *  2. 分类必须受控：显式分类只能在九个桶里，不在桶里就自动归类，绝不硬猜；
 *  3. 学生只能读写自己的失败档案（隐私底线）；
 *  4. 不排榜、不打分、不推断因果（产品一贯口径）；
 *  5. 迭代过程能回答「我试了几次才成功」；
 *  6. 成长报告里确实呈现了迭代过程。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'v2', 'failure-archive.service.ts');
const CONTROLLER = join(API_ROOT, 'src', 'modules', 'v2', 'failure-archive.controller.ts');
const TAXONOMY = join(API_ROOT, 'src', 'modules', 'v2', 'failure-taxonomy.ts');
const V2SERVICE = join(API_ROOT, 'src', 'modules', 'v2', 'v2.service.ts');
const MIGRATION = join(API_ROOT, 'prisma', 'migrations', '0033_failure_archive', 'migration.sql');

const service = readFileSync(SERVICE, 'utf8');
const controller = readFileSync(CONTROLLER, 'utf8');
const taxonomy = readFileSync(TAXONOMY, 'utf8');
const v2service = readFileSync(V2SERVICE, 'utf8');
const migration = readFileSync(MIGRATION, 'utf8');

describe('失败与试错档案', () => {
  it('结构化字段齐备：现象 / 原因 / 改进 / 分类 / 轮次 / 状态', () => {
    expect(service).toMatch(/symptom/);
    expect(service).toMatch(/cause/);
    expect(service).toMatch(/change/);
    expect(service).toMatch(/category/);
    expect(service).toMatch(/attempt_no/);
    expect(service).toMatch(/status/);
    // 三段正文都必须能写
    expect(service).toMatch(/请写清这次没做成什么/);
    // 迁移里有对应的列与约束
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_failure_cases/);
    expect(migration).toMatch(/symptom\s+varchar\(2000\)/);
    expect(migration).toMatch(/v2_failure_cases_status_check/);
    expect(migration).toMatch(/v2_failure_cases_category_check/);
  });

  it('失败原因分类是受控的九类，命中不了归「其他」', () => {
    expect(taxonomy).toMatch(/FAILURE_CATEGORIES/);
    // 九类
    const keys = [
      'operation', 'reagent', 'equipment', 'timing',
      'variable', 'measurement', 'safety', 'design', 'other',
    ];
    for (const k of keys) expect(taxonomy).toMatch(new RegExp(`"${k}"`));
    // 显式分类必须在枚举里
    expect(service).toMatch(/isCategory\(rawCategory\)/);
    expect(service).toMatch(/失败原因分类不合法/);
    // 自动归类兜底到 other
    expect(taxonomy).toMatch(/category: "other"/);
    expect(taxonomy).toMatch(/attributed: false/);
  });

  it('学生只能读写自己的失败档案', () => {
    expect(service).toMatch(/actor\.role === "student" \? actor\.id/);
    expect(service).toMatch(/只能查看自己的失败档案/);
    expect(service).toMatch(/只能修改自己的失败档案/);
    // 学生无 student_id 参数入口
    expect(service).toMatch(/private resolveStudent/);
  });

  it('不排榜、不打分、不推断因果', () => {
    const orderings = [...service.matchAll(/ORDER BY[^;"']+/g)].map((m) => m[0]);
    for (const o of orderings) {
      expect(o).not.toMatch(/\b(rank|排名|score DESC|total_score)\b/i);
    }
    expect(service).not.toMatch(/total_score/);
    expect(service).not.toMatch(/\brank\b\s*:/);
    expect(service).toMatch(/不给分、不排名、不推断因果/);
  });

  it('迭代过程能回答「我试了几次才成功」', () => {
    expect(service).toMatch(/async iteration/);
    expect(service).toMatch(/total_attempts/);
    expect(service).toMatch(/total_resolved/);
    // 按课题分组，形成时间线
    expect(service).toMatch(/attempt_no ASC/);
    // 汇总里有原因分布与迭代深度
    expect(service).toMatch(/async summary/);
    expect(service).toMatch(/buckets/);
    expect(service).toMatch(/depth/);
    expect(service).toMatch(/open_items/);
  });

  it('成长报告里呈现迭代过程', () => {
    expect(v2service).toMatch(/v2FailureCase\.findMany/);
    expect(v2service).toMatch(/failure_timeline/);
    expect(v2service).toMatch(/failure_count/);
    expect(v2service).toMatch(/attempts_by_project/);
    expect(v2service).toMatch(/过程往往比结果更能说明问题/);
  });

  it('新建必须返回真实 id（回归守卫：executeRaw 只返回行数）', () => {
    // executeRaw 返回受影响行数（恒为 1），当成 id 返回会让后续所有按 id 访问
    // 撞 UUID 参数校验失败。这里必须用 queryRaw + RETURNING id。
    expect(service).toMatch(/INSERT INTO v2_failure_cases/);
    expect(service).toMatch(/RETURNING id::text AS id/);
    const insertBlock = service.slice(
      service.indexOf('INSERT INTO v2_failure_cases'),
      service.indexOf('INSERT INTO v2_failure_cases') + 900,
    );
    expect(insertBlock).not.toMatch(/this\.exec\(/);
    expect(service).toMatch(/const created = inserted\[0\]\?\.id/);
  });

  it('同一课题连续记失败时版本号必须递增（回归守卫）', () => {
    // version_no 原来只取实验档案最大版本号，同一课题连记两条失败会撞
    // (project_id, version_no) 唯一索引，第二条直接存不进去。
    expect(service).toMatch(/maxFailure\._max\.versionNo/);
    expect(service).toMatch(/maxFailure\._max\.attemptNo/);
    expect(service).toMatch(/const versionNo = Math\.max/);
    expect(service).toMatch(/const attemptNo = Math\.max/);
  });

  it('显式传入非法分类必须报错，不能静默改成自动归类', () => {
    expect(service).toMatch(/if \(!isCategory\(rawCategory\)\) throw Errors\.validation\("失败原因分类不合法"\)/);
  });

  it('路由前缀与 CRUD 齐备', () => {
    expect(controller).toMatch(/@Controller\("v2-ext\/failure-archive"\)/);
    expect(controller).toMatch(/@Get\("categories"\)/);
    expect(controller).toMatch(/@Get\(\)/);
    expect(controller).toMatch(/@Post\(\)/);
    expect(controller).toMatch(/@Patch\(":id"\)/);
    expect(controller).toMatch(/@Delete\(":id"\)/);
  });
});
