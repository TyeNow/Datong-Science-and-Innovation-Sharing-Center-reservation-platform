/**
 * V2.4.35 · 基础视图收敛与口径统一（前端侧契约）
 *
 * 收敛前：BASIC_TABS 手写 9 个，教程页按 PANEL_GUIDES[].level 只认 7 个 basic，
 * 工作台显示与教程说明对不上，而且「基础」只比全量少 1 个 tab，等于没简化。
 *
 * 收敛后：BASIC_TABS 从 PANEL_GUIDES 派生，只剩 5 个核心（主线）面板；
 * 但只精简默认视图，不删功能 —— V2HubPage 遇到非基础 tab 会自动切进阶，
 * 保证 ?tab=failure/family/lifecycle/funnel/consent 这些旧链接与验收脚本仍可达。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const guide = read('../pages/v2/guide.ts');
const hub = read('../pages/v2/V2HubPage.tsx');
const guidePage = read('../pages/v2/V2GuidePage.tsx');

describe('基础视图单一来源', () => {
  it('BASIC_TABS 从 PANEL_GUIDES 的 level 派生，不再手写清单', () => {
    expect(guide).toContain("Object.values(PANEL_GUIDES)");
    expect(guide).toContain(".filter((p) => p.level === 'basic')");
    expect(guide).toContain(".map((p) => p.tab)");
    expect(guide).not.toMatch(/export const BASIC_TABS[^\n]*=\s*\[/);
  });

  it('恰好 5 个核心面板标为 basic：总览/会话/课题/时间线/报告', () => {
    const basic = [...guide.matchAll(/tab: '([^']+)', title: '[^']+', level: 'basic'/g)].map((m) => m[1]);
    expect(basic).toEqual(['overview', 'session', 'projects', 'timeline', 'report']);
  });

  it('随手记与失败档案移到进阶（功能仍在，只是不占默认视图）', () => {
    expect(guide).toMatch(/quick: \{[\s\S]*?level: 'advanced'/);
    expect(guide).toMatch(/failure: \{[\s\S]*?level: 'advanced'/);
  });

  it('tab 分组常量上移到 guide.ts，工作台与教程页都从那里取', () => {
    expect(guide).toContain('export const RECORD_TABS');
    expect(guide).toContain('export const SUPPORT_TABS');
    expect(guide).toContain('export const ALL_TABS');
    expect(hub).toContain("} from './guide';");
    expect(hub).toContain('ALL_TABS,');
    expect(hub).not.toContain('const RECORD_TABS =');
    expect(guidePage).not.toContain("from './V2HubPage'");
  });

  it('教程页不再用 BASIC_TABS.length + 1 这种碰巧相等的硬编码', () => {
    expect(guidePage).not.toContain('BASIC_TABS.length + 1');
    expect(guidePage).toContain('RECORD_TABS.length : ALL_TABS.length');
  });
});

describe('非基础 tab 自动切进阶，保证旧链接与验收脚本可达', () => {
  it('forcedAdvanced 判定「合法且不在基础视图」就切进阶', () => {
    expect(hub).toContain('const forcedAdvanced');
    expect(hub).toContain('!BASIC_TABS.includes(tabParam)');
    expect(hub).toContain("forcedAdvanced ? 'advanced' : getViewMode(role, userId)");
  });

  it('学生仍按角色把支撑线面板挡回总览（权限不变）', () => {
    expect(hub).toContain("if (SUPPORT_TABS.includes(t) && role === 'student') return 'overview'");
  });

  it('旧链接 ?tab=floorplan 仍跳独立页面；?tab=classportrait 改为在工作台进阶视图内直达（教师/管理员）', () => {
    expect(hub).toContain("/lab-floor-plan");
    // 班级画像留在成长工作台的「支撑线」里直接渲染（与独立页共用同一组件），
    // 不再把老链接甩去独立页；学生由 normalizeTab 挡回总览。
    expect(hub).toContain("label: '班级画像', value: 'classportrait'");
    expect(hub).toContain("<ClassPortraitPanel mode=\"staff\" />");
  });
});
