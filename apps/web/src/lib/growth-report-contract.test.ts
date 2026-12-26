/**
 * V2.9.8 · 成长工作台雷达 / 报告口径契约（源码级）
 *
 * 锁住本轮修复的六个问题：
 *  1. report/full 雷达未评显示成 L0（「L${0}」）、维度标签写成 key（D1…D6）。
 *  2. fullReport 把非法等级值当 0 混进平均。
 *  3. V2Radar 无数据时仍画三条缩在圆心的多边形，维度名被 8 字硬截断。
 *  4. ReportView 在「无评价」时仍把 6 张维度卡片堆成全页一模一样的锚点文字。
 *  5. growthReport 的 evidence 错位取 assessments[0]（最新一条，未必含本维度）。
 *  6. 管理员发布自建量规会把内置 v0.1 一起 retired，导致后续评分全部「量规尚未发布」。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const api = (rel: string) => read(`../../../api/src/modules/v2/${rel}`);

describe('report/full 雷达口径', () => {
  const ext = api('v2-ext.service.ts');

  it('未评返回 null，不再拼出 L0', () => {
    expect(ext).not.toMatch(/`L\$\{Math\.round\(avg\(byRole/);
    expect(ext).toMatch(/teacher: bak\(dim\[d\.key\], "teacher"\)/);
    expect(ext).toMatch(/return arr\.length \? `L\$\{Math\.max\(1, Math\.round\(avg\(arr\)\)\)\}` : null/);
  });

  it('维度带中文名（取 RUBRIC_DIMENSIONS）', () => {
    expect(ext).toMatch(/RUBRIC_DIMENSIONS/);
    expect(ext).toMatch(/radar = RUBRIC_DIMENSIONS\.map\(\(d\) => \(\{[\s\S]*?label: d\.label/);
  });

  it('非法等级值被跳过，不混进平均', () => {
    expect(ext).toMatch(/const m = \/\^L\?\(\[1-4\]\)\$\/i\.exec\(String\(v \?\? ""\)\.trim\(\)\);[\s\S]*?if \(!m\) continue;/);
  });
});

describe('V2Radar 组件', () => {
  const kit = read('../pages/v2/V2Kit.tsx');

  it('无任何评价时不画多边形（不把 null 当 0）', () => {
    expect(kit).toMatch(/radarSeriesPoints/);
    expect(kit).toMatch(/hasAny\s*\?\s*series\.map/);
    expect(kit).toMatch(/s\.values === null \? null/);
    expect(kit).not.toMatch(/if \(!v\) return 0/);
  });

  it('标签两行换行，不再按 8 字截断', () => {
    expect(kit).toMatch(/wrapLabel\(d\.label/);
    expect(kit).not.toMatch(/d\.label\.slice\(0, 7\)/);
    expect(kit).toMatch(/<tspan/);
  });

  it('有 L1–L4 刻度与无数据说明', () => {
    expect(kit).toMatch(/L\{Math\.round\(ratio \* 4\)\}/);
    expect(kit).toMatch(/v2-radar-empty/);
    expect(kit).toMatch(/已评 \$\{coverage\[s\.key\]\.rated\}/);
  });
});

describe('ReportView 报告视图', () => {
  const view = read('../pages/v2/ReportView.tsx');

  it('无评级时有明确的空态描述，不靠重复卡片凑版面', () => {
    expect(view).toMatch(/!anyRated \?/);
    expect(view).toMatch(/v2-report-empty/);
    expect(view).not.toMatch(/const strongest = d\.teacher \?\? d\.self \?\? d\.peer;/);
  });

  it('维度卡片默认只显示最强锚点，三方锚点可展开', () => {
    expect(view).toMatch(/function DimCard/);
    expect(view).toMatch(/useState\(false\)/);
    expect(view).toMatch(/展开三方锚点/);
  });

  it('头部指标与雷达覆盖率一致（教师已评 X/6）', () => {
    expect(view).toMatch(/雷达Coverage|radarCoverage/);
    expect(view).toMatch(/cov\?\.teacher\.rated/);
  });
});

describe('growthReport 后端', () => {
  const svc = api('v2.service.ts');

  it('evidence 按维度取对应记录，不再误用 assessments[0]', () => {
    expect(svc).toMatch(/const hit = assessments\.find\([\s\S]{0,200}?\(a\.dimensionScores as Record<string, string>\)\[d\.key\],?\s*\);[\s\S]{0,80}?records\.find\(\(r\) => r\.id === hit\.recordId\)\?\.question/);
    expect(svc).not.toMatch(/records\.find\(\(r\) => r\.id === assessments\[0\]\?\.recordId\)/);
  });

  it('teacher_label 格式为「L3 熟练」而非 L3 拼接错位', () => {
    expect(svc).toMatch(/LEVEL_LABELS\[v\] \? `\$\{v\} \$\{LEVEL_LABELS\[v\]\}`/);
    expect(svc).not.toMatch(/`L\$\{v\.slice\(1\)\}/);
  });

  it('内置量规不会因管理员发布自建量规而被 retired', () => {
    expect(svc).toMatch(/status: "published", versionLabel: \{ not: RUBRIC_VERSION \}/);
    expect(svc).toMatch(/启动时若没有任何 published/);
    expect(svc).toMatch(/published = await this\.prisma\.v2Rubric\.findFirst\(\{ where: \{ status: "published" \} \}\)/);
  });
});
