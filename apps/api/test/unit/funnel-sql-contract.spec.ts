import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { FunnelService } from '../../src/modules/v2/funnel.service';

const API_ROOT = join(__dirname, '..', '..');

/**
 * V2.1 · 漏斗 SQL 的表/列契约测试
 *
 * 背景（V2.1 实测）：漏斗接口线上 500，报
 *   `column rs.deleted_at does not exist`
 * 原因很朴素 —— `v2_report_sections` 这张表根本没有 `deleted_at` 列
 * （它建表时就没有软删除字段），而 SQL 里写了。
 * 同一段 SQL 里还有 `r.reviewed_at`（reservations 主表也没有，审核时间在
 * `ops_reservation_meta` 里），以及一个复制粘贴导致的重复耗时列。
 *
 * 这类错误编译期无感、运行时才炸。裸 SQL 没有 ORM 兜底，
 * 只能靠「把 SQL 里引用的每个表.列」与「迁移里真实的表结构」静态比对。
 */
describe('转化漏斗 · 表列契约', () => {
  /**
   * 回归守卫：留存率曾算出 108.3%——「开出实验会话」比「提交预约」还多。
   *
   * 根因：scope_sess 只按 v2_sessions 统计，而 scope_res 过滤了预约软删。
   * 预约被软删后会话还在，于是后一环的人数超过了前一环。
   * 漏斗是链式的，后一环不可能超过前一环。
   */
  it('会话口径必须与预约口径对齐（留存率不能超过 100%）', () => {
    const src = readFileSync(
      join(API_ROOT, 'src', 'modules', 'v2', 'funnel.service.ts'),
      'utf8',
    );
    const m = src.match(/scope_sess AS \([\s\S]{0,600}?\n {6}\)/);
    expect(m).not.toBeNull();
    // 会话必须 JOIN reservations 并过滤预约软删
    expect(m![0]).toMatch(/JOIN reservations r ON r\.id = s\.reservation_id/);
    expect(m![0]).toMatch(/r\.deleted_at IS NULL/);
    // 留存率封顶 100
    expect(src).toMatch(/rateFromTop: top > 0 \? Math\.min\(100,/);
    expect(src).toMatch(/rateFromPrev: prev > 0 \? Math\.min\(100,/);
  });

  /** 解析所有迁移，建出 表 → 列集合 的映射。 */
  function schemaFromMigrations(): Map<string, Set<string>> {
    const dir = join(API_ROOT, 'prisma', 'migrations');
    const schema = new Map<string, Set<string>>();
    for (const entry of readdirSync(dir)) {
      const file = join(dir, entry, 'migration.sql');
      if (!existsSync(file)) continue;
      const sql = readFileSync(file, 'utf8');
      const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s*\(([\s\S]*?)\n\);/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(sql))) {
        const table = m[1]!.toLowerCase();
        const cols = schema.get(table) ?? new Set<string>();
        for (const line of m[2]!.split('\n')) {
          const t = line.trim();
          if (!t || t.startsWith('--')) continue;
          const cm = t.match(/^([a-z_][a-z0-9_]*)\s+/i);
          if (cm) cols.add(cm[1]!.toLowerCase());
        }
        schema.set(table, cols);
      }
    }
    return schema;
  }

  it('漏斗引用的每个表都真实存在', async () => {
    const schema = schemaFromMigrations();
    const src = readFileSync(join(API_ROOT, 'src', 'modules', 'v2', 'funnel.service.ts'), 'utf8');
    const used = new Set<string>();
    // 先把函数调用抹掉：`EXTRACT(DAY FROM now() - x)` 里的 now() 不是表名。
    // 直接用负向前瞻会被正则回溯绕过（\w+ 少吃一个字符就绕过了），
    // 所以先把「标识符(」统一替换成「(」，FROM/JOIN 后面就只剩真表名与 CTE 名。
    const cleaned = src.replace(/\b\w+\s*\(/g, '(');
    for (const m of cleaned.matchAll(/\b(?:FROM|JOIN)\s+(\w+)/gi)) used.add(m[1]!.toLowerCase());
    // CTE（WITH xxx AS (SELECT ...)）是查询里的临时名字，不是物理表，要排除。
    const ctes = new Set<string>();
    // CTE 名有两种写法：`xxx AS (SELECT ...` 与 `xxx AS (` 换行后才是 SELECT。
    for (const m of src.matchAll(/\b(\w+)\s+AS\s*\(/gi)) ctes.add(m[1]!.toLowerCase());
    for (const t of used) {
      if (ctes.has(t)) continue;
      expect({ table: t, exists: schema.has(t) }).toEqual({ table: t, exists: true });
    }
  });

  it('漏斗没有引用任何不存在的列', async () => {
    const schema = schemaFromMigrations();
    const src = readFileSync(join(API_ROOT, 'src', 'modules', 'v2', 'funnel.service.ts'), 'utf8');

    // 逐段 SQL 抽取「别名 → 表名」的映射，再校验 alias.col 真实存在。
    const blocks = src.split(/Prisma\.sql`/);
    const problems: string[] = [];
    for (const block of blocks) {
      // FROM x AS a / JOIN x a
      const aliases: Array<{ alias: string; table: string }> = [];
      const aliasRe = /\b(?:FROM|JOIN)\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?/gi;
      let am: RegExpExecArray | null;
      const RESERVED = new Set(['where', 'on', 'and', 'or', 'group', 'order', 'select', 'limit', 'left', 'inner', 'join']);
      while ((am = aliasRe.exec(block))) {
        const table = am[1]!.toLowerCase();
        let alias = (am[2] ?? '').toLowerCase();
        if (!alias || RESERVED.has(alias)) alias = table;
        aliases.push({ alias, table });
      }
      for (const { alias, table } of aliases) {
        const cols = schema.get(table);
        if (!cols) continue;
        const colRe = new RegExp(`\\b${alias}\\.([a-z_][a-z0-9_]*)`, 'gi');
        let cm: RegExpExecArray | null;
        while ((cm = colRe.exec(block))) {
          const col = cm[1]!.toLowerCase();
          if (!cols.has(col)) problems.push(`${table}.${col}（别名 ${alias}）不存在`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('「提交 → 审核」耗时读的是 meta 表的 reviewed_at（主表没有这列）', async () => {
    const src = readFileSync(join(API_ROOT, 'src', 'modules', 'v2', 'funnel.service.ts'), 'utf8');
    // SQL 在别名之前，所以取别名前面的那一段
    const idx = src.indexOf('AS review_gap');
    const block = idx >= 0 ? src.slice(Math.max(0, idx - 500), idx) : '';
    expect(block).toMatch(/ops_reservation_meta/);
    expect(block).toMatch(/m\.reviewed_at/);
  });

  it('「预约当天 → 签到」与「开卡 → 签到」不是同一个口径（防复制粘贴）', async () => {
    const src = readFileSync(join(API_ROOT, 'src', 'modules', 'v2', 'funnel.service.ts'), 'utf8');
    const before = (alias: string) => {
      const idx = src.indexOf(alias);
      return idx >= 0 ? src.slice(Math.max(0, idx - 500), idx) : '';
    };
    const toCheckin = before('AS approve_to_checkin');
    const gap = before('AS checkin_gap');
    expect(toCheckin).toMatch(/s\.created_at/);
    expect(gap).toMatch(/s\.session_date/);
  });

  it('FunnelService 的 SQL 可以被完整组装（不抛异常）', async () => {
    const prisma = { $queryRaw: async () => [] } as never;
    const svc = new FunnelService(prisma);
    const out = await svc.funnel(
      { id: '00000000-0000-4000-8000-000000000000', role: 'admin', name: '管理员' } as never,
      {},
    );
    expect(out.stages).toHaveLength(6);
    expect(out.durations.length).toBeGreaterThanOrEqual(2);
  });
});
