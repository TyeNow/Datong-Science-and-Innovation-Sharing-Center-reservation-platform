/**
 * V2.3 · 器材类别枚举契约测试
 *
 * 背景：category 此前是自由文本——单条创建时 `str(body.category,32) || "general"`
 * 什么都能进，Excel 批量导入又硬编码成 'general'，结果库里同时躺着
 * 'general' 与 '测量仪器' 两种写法，按类别筛选根本无从下手。
 *
 * 本测试锁住三件事：
 *  1. 枚举 key 集合固定，且迁移里的 CHECK 约束与代码枚举完全一致；
 *  2. 中文标签归一到 key 的映射在代码里存在（导入时可接受中文表头写法）；
 *  3. Excel 模板列定义里必须有「类别」列，且导出也带这一列（导入导出闭环）。
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'equipment', 'equipment.service.ts');
const MIGRATION = join(
  API_ROOT,
  'prisma',
  'migrations',
  '0029_equipment_category_enum',
  'migration.sql',
);

const EXPECTED = [
  'general',
  'instrument',
  'glassware',
  'reagent',
  'machine',
  'safety',
  'other',
];

function readService(): string {
  return readFileSync(SERVICE, 'utf8');
}

describe('器材类别受控枚举', () => {
  const src = readService();

  it('枚举 key 集合与预期一致', () => {
    const m = src.match(/EQUIPMENT_CATEGORIES\s*=\s*\[([\s\S]*?)\][\s\S]{0,20}as const/);
    expect(m).toBeTruthy();
    const keys = (m![1].match(/["']([^"']+)["']/g) ?? []).map((x) => x.replace(/["']/g, ''));
    expect(keys).toEqual(EXPECTED);
  });

  it('每个枚举 key 都有中文标签', () => {
    const m = src.match(/CATEGORY_LABELS:\s*Record<EquipmentCategory,\s*string>\s*=\s*\{([\s\S]*?)\n\};/);
    expect(m).toBeTruthy();
    const body = m![1];
    for (const key of EXPECTED) {
      expect(body).toContain(`${key}:`);
    }
    // 标签不能为空
    const labels = (body.match(/:\s*"([^"]*)"/g) ?? []).map((x) => x.split('"')[1]);
    expect(labels.length).toBe(EXPECTED.length);
    for (const l of labels) expect(l.length).toBeGreaterThan(0);
  });

  it('迁移里的 CHECK 约束与代码枚举一致', () => {
    expect(existsSync(MIGRATION)).toBe(true);
    const sql = readFileSync(MIGRATION, 'utf8');
    const m = sql.match(/ADD\s+CONSTRAINT\s+v2_equipment_category_check\s+CHECK\s*\(([^)]*)\)/i);
    expect(m).toBeTruthy();
    const allowed = (m![1].match(/'([^']+)'/g) ?? []).map((x) => x.replace(/'/g, ''));
    expect(allowed.sort()).toEqual([...EXPECTED].sort());
  });

  it('迁移把中文标签归一到 key', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    expect(sql).toContain("'测量仪器', 'instrument'");
    expect(sql).toContain("'玻璃器皿', 'glassware'");
    expect(sql).toContain("'试剂耗材', 'reagent'");
  });

  it('Excel 模板列含「类别」，导入导出闭环', () => {
    expect(src).toContain('{ header: "类别", key: "category"');
    // 导入必须透传类别，不能再硬编码 general
    expect(src).not.toMatch(/INSERT INTO v2_equipment \(code, name, category[\s\S]{0,200}'general'/);
    // 导出要带 category 字段
    expect(src).toMatch(/AS category/);
  });

  it('单条创建与更新都走同一套类别校验', () => {
    // create / update 两条路径都要用归一后的 category，而不是各写一份 str()
    const uses = src.match(/category=\$\{category\}/g) ?? [];
    expect(uses.length).toBeGreaterThanOrEqual(2);
    // 非法类别要报错而不是静默落库
    expect(src).toContain('器材类别不合法');
  });
});

describe('器材危险标签空数组兜底（回归守卫）', () => {
  const src = readFileSync(
    join(__dirname, '..', '..', 'src', 'modules', 'equipment', 'equipment.service.ts'),
    'utf8',
  );

  it('Prisma.join([]) 会抛错，所有 ARRAY 拼接都必须显式兜底', () => {
    // Prisma 7 对空数组调用 join 会抛
    // "Expected `join([])` to be called with an array of multiple elements"
    const joins = [...src.matchAll(/Prisma\.sql`ARRAY\[\$\{Prisma\.join\([^)]*\)\}\]::TEXT\[\]`/g)];
    expect(joins.length).toBeGreaterThan(0);
    for (const m of joins) {
      // 每个 ARRAY 拼接前都必须有 tags.length / p.images.length 之类的判空
      const idx = m.index ?? 0;
      const before = src.slice(Math.max(0, idx - 200), idx);
      expect(before).toMatch(/\.length\s*\?/);
    }
  });

  it('没有危险标签的器材必须能正常保存（不能 500）', () => {
    expect(src).toMatch(/Prisma\.sql`'\{\}'::TEXT\[\]`/);
  });
});
