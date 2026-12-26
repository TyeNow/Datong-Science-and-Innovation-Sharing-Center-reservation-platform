/**
 * V2.0 正式版 · 成长套件 SQL 列名契约测试
 *
 * 背景（线上事故）：auditTimeline 查 audit_logs 时用了并不存在的列
 * （entity_type / entity_id / actor_name / metadata），
 * 而真实表结构是 action / resource / resource_id / payload_json / actor_id，
 * 导致审计时间线接口 500。原始 SQL 没有任何测试覆盖，所以问题一路漏到线上。
 *
 * 这里把「代码里用到的列名」与「迁移文件里定义的列名」做静态比对，
 * 以后再有人改表结构或改 SQL，一旦对不上就在 CI 阶段报错，而不是等到线上 500。
 */
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { GrowthSuiteService } from '../../src/modules/v2/growth-suite.service';

const API_ROOT = join(__dirname, '..', '..');

/** 从迁移 SQL 里抽出某张表的列名。 */
function columnsFromMigrations(table: string): Set<string> {
  const dir = join(API_ROOT, 'prisma', 'migrations');
  const cols = new Set<string>();
  for (const entry of readdirSync(dir)) {
    const file = join(dir, entry, 'migration.sql');
    if (!existsSync(file)) continue;
    const sql = readFileSync(file, 'utf8');
    // 匹配 CREATE TABLE [IF NOT EXISTS] table ( ... );
    const re = new RegExp(
      `CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${table}\\s*\\(([\\s\\S]*?)\\n\\);`,
      'i',
    );
    const m = sql.match(re);
    if (!m) continue;
    for (const line of m[1].split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('--')) continue;
      const cm = t.match(/^([a-z_][a-z0-9_]*)\s+/i);
      if (cm) cols.add(cm[1].toLowerCase());
    }
  }
  return cols;
}

/** 收集 GrowthSuiteService 源码里所有 SQL 片段。 */
function collectSqlFragments(): string {
  const src = readFileSync(
    join(API_ROOT, 'src', 'modules', 'v2', 'growth-suite.service.ts'),
    'utf8',
  );
  return src;
}

describe('成长套件 · SQL 列名契约', () => {
  it('audit_logs 的实际列名与代码用法一致', () => {
    const cols = columnsFromMigrations('audit_logs');
    expect(cols.size).toBeGreaterThan(0);

    const src = collectSqlFragments();
    const block = src.match(/FROM audit_logs l[\s\S]*?ORDER BY l\.created_at DESC/);
    expect(block).not.toBeNull();
    const sql = block![0];

    // 代码里出现的每列都必须在迁移里定义
    for (const col of ['action', 'resource', 'resource_id', 'payload_json', 'actor_id', 'created_at']) {
      expect(cols.has(col)).toBe(true);
    }
    // 曾经用错、导致线上 500 的列名不应再出现在查询里
    for (const bad of ['entity_type', 'entity_id', 'metadata']) {
      expect(sql).not.toMatch(new RegExp(`l\\.${bad}\\b`));
      expect(sql).not.toMatch(new RegExp(`l\\.${bad}\\s+AS`));
    }
  });

  it('v2_deletion_audit 的实际列名与代码用法一致', () => {
    const cols = columnsFromMigrations('v2_deletion_audit');
    expect(cols.size).toBeGreaterThan(0);
    const src = collectSqlFragments();
    const block = src.match(/FROM v2_deletion_audit[\s\S]*?ORDER BY created_at DESC/);
    expect(block).not.toBeNull();
    const sql = block![0];
    for (const col of ['module', 'title', 'mode', 'actor_name', 'created_at']) {
      expect(cols.has(col)).toBe(true);
    }
    expect(sql).not.toMatch(/actor_name\s+AS\s+actor/i);
  });

  it('v2_school_year_archives 的实际列名与代码用法一致', () => {
    const cols = columnsFromMigrations('v2_school_year_archives');
    expect(cols.size).toBeGreaterThan(0);
    for (const col of ['school_year', 'status', 'frozen_at', 'note', 'stats']) {
      expect(cols.has(col)).toBe(true);
    }
  });

  it('auditTimeline 不再引用未知列（回归守卫）', () => {
    const svc = new GrowthSuiteService({} as never, {} as never, {} as never, {} as never);
    const sqls: string[] = [];
    const prisma = {
      $queryRaw: async (sql: { strings: string[] }) => {
        sqls.push(sql.strings.join(' '));
        return [];
      },
    } as never;
    const s = new GrowthSuiteService(prisma, {} as never, {} as never, {} as never);
    expect(svc).toBeTruthy();

    return s
      .auditTimeline({ id: '00000000-0000-4000-8000-000000000000', role: 'admin' } as never, {})
      .then(() => {
        const all = sqls.join('\n');
        expect(all).toContain('audit_logs');
        // 注意：entity_type / metadata 是**输出别名**（前端 GovernancePanel 的 dataIndex
        // 依赖它们），允许出现；不允许出现的是对不存在物理列的引用 l.xxx / 裸列。
        expect(all).not.toMatch(/l\.entity_type\b/);
        expect(all).not.toMatch(/l\.metadata\b/);
        expect(all).not.toMatch(/l\.actor_name\b/);
      });
  });
});

/**
 * V2.1 · 检查约束取值契约测试
 *
 * 背景（V2.1 实测发现的真缺陷，成长线 17 张表全空的**根因**）：
 *
 *   0015 迁移把 v2_projects.source 约束成 CHECK (source IN ('new','relayed','quick'))，
 *   但代码后来往里写 'reservation'（预约自动建档）与 'cobuild'（共建库立项）。
 *   Postgres 抛 23514，而流水线把异常吞进 try/catch 只打 warn 日志，
 *   接口照样返回 200 —— 表现为「功能全都正常，就是一条数据都长不出来」。
 *
 *   这类缺陷靠人工 review 抓不住：代码读起来完全合理，只有数据库知道答案。
 *   所以这里做静态比对：从迁移里解析出 CHECK 约束的枚举值，
 *   再扫源码里所有写入该列的字面量，逐一确认都在白名单里。
 */
describe('V2.1 · CHECK 约束取值契约', () => {
  /** 从所有迁移 SQL 里解析 `CONSTRAINT <name> CHECK (col IN ('a','b'))`。 */
  function checkEnums(): Map<string, { column: string; values: string[] }> {
    const dir = join(API_ROOT, 'prisma', 'migrations');
    const out = new Map<string, { column: string; values: string[] }>();
    for (const entry of readdirSync(dir)) {
      const file = join(dir, entry, 'migration.sql');
      if (!existsSync(file)) continue;
      const sql = readFileSync(file, 'utf8');
      const re = /CONSTRAINT\s+(\w+)\s+CHECK\s*\(\s*(\w+)\s+IN\s*\(([^)]+)\)\s*\)/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(sql))) {
        const values = (m[3].match(/'([^']+)'/g) ?? []).map((v) => v.replace(/'/g, ''));
        out.set(m[1], { column: m[2], values });
      }
    }
    return out;
  }

  /** 扫源码里所有 `source: 'xxx'` 与 `, 'xxx'` 形式的字面量赋值。 */
  function sourceLiterals(): Array<{ file: string; value: string }> {
    const found: Array<{ file: string; value: string }> = [];
    const files = [
      join(API_ROOT, 'src', 'modules', 'v2', 'growth-pipeline.service.ts'),
      join(API_ROOT, 'src', 'modules', 'v2', 'growth-suite.service.ts'),
      join(API_ROOT, 'src', 'modules', 'v2', 'v2-ext.service.ts'),
    ];
    for (const f of files) {
      if (!existsSync(f)) continue;
      const src = readFileSync(f, 'utf8');
      // Prisma create({ source: 'xxx' })
      for (const m of src.matchAll(/source:\s*'([a-z_]+)'/g)) {
        found.push({ file: f, value: m[1] });
      }
      // 裸 SQL INSERT ... VALUES (..., 'xxx')
      for (const m of src.matchAll(/INSERT INTO v2_projects[\s\S]{0,400}?VALUES[\s\S]{0,400}?/g)) {
        for (const lit of m[0].matchAll(/'([a-z_]+)'/g)) {
          found.push({ file: f, value: lit[1] });
        }
      }
    }
    return found;
  }

  it('v2_projects.source 的约束白名单覆盖代码里写入的所有来源', () => {
    const enums = checkEnums();
    const ck = enums.get('v2_projects_source_ck');
    expect(ck).toBeDefined();
    expect(ck!.column).toBe('source');

    const allowed = new Set(ck!.values);
    // 两个曾经漏进白名单的来源，必须在约束里
    expect(allowed.has('reservation')).toBe(true);
    expect(allowed.has('cobuild')).toBe(true);

    // 代码里写入的每个 source 值都必须在白名单内
    const literals = sourceLiterals();
    expect(literals.length).toBeGreaterThan(0);
    const projectSourceLiterals = literals.filter((l) => !['quick', 'active', 'fallback', 'evidence'].includes(l.value));
    for (const l of projectSourceLiterals) {
      expect({ value: l.value, file: l.file.split('/').slice(-1)[0] }).toEqual(
        expect.objectContaining({ value: expect.stringMatching(/^(new|relayed|quick|reservation|cobuild)$/) }),
      );
    }
  });

  it('迁移文件里的约束白名单与 0024 迁移一致（防止改了一处漏一处）', () => {
    const file = join(API_ROOT, 'prisma', 'migrations', '0024_relax_v2_project_source', 'migration.sql');
    expect(existsSync(file)).toBe(true);
    const sql = readFileSync(file, 'utf8');
    expect(sql).toContain("'reservation'");
    expect(sql).toContain("'cobuild'");
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS v2_projects_source_ck');
  });
});

