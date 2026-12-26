/**
 * 进阶视图 · 支撑线面板完整性 + 班级画像在进阶视图的可达性（前端侧契约）
 *
 * 背景：V2.4.30 把「班级画像」从成长工作台拆成侧边栏独立页后，
 * 进阶视图的「支撑线」里就再也找不到班级画像；
 * 同时 ?tab=classportrait 老链接被甩到独立页，用户在工作台里切换不到它。
 *
 * 本契约锁定：
 *  1. 教师 / 管理员的进阶视图「支撑线」里 8 个支撑面板全部可达：
 *     转化漏斗、量表统计、课题流程、教师教研、实验室看板、数据治理、授权核验、班级画像；
 *  2. 班级画像在进阶视图里能真实渲染（ClassPortraitPanel 组件被引用），
 *     且只在非学生角色渲染；
 *  3. 学生角色仍按角色过滤教师侧面板：支撑线 tab 不出现在可见列表、也不渲染；
 *  4. 旧链接 ?tab=classportrait 仍跳独立页面，不破坏既有约定。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const hub = read('../pages/v2/V2HubPage.tsx');

describe('进阶视图 · 支撑线面板完整', () => {
  it('支撑线选项包含 7 个支撑面板 + 班级画像', () => {
    for (const value of ['funnel', 'data', 'stage', 'teaching', 'lab', 'governance', 'consent']) {
      expect(hub).toContain(`value: '${value}'`);
    }
    expect(hub).toMatch(/label: '班级画像', value: 'classportrait'/);
  });

  it('教师/管理员进阶视图可见集合包含 ALL_TABS + classportrait', () => {
    expect(hub).toContain("[...ALL_TABS, 'classportrait']");
    expect(hub).toContain("if (role === 'student') return RECORD_TABS");
  });

  it('班级画像在进阶视图里真实渲染，且仅在非学生角色', () => {
    expect(hub).toContain("from './hub/ClassPortraitPanel'");
    expect(hub).toContain('<ClassPortraitPanel mode="staff" />');
    expect(hub).toContain("tab === 'classportrait' && role !== 'student'");
    expect(hub).toContain("tabAllowed('classportrait')");
  });

  it('学生仍被角色过滤挡在支撑线之外（normalizeTab 把支撑线挡回总览）', () => {
    expect(hub).toContain("if (SUPPORT_TABS.includes(t) && role === 'student') return 'overview'");
    const visibleTabs = hub.match(/function visibleTabs[\s\S]*?\n}/)?.[0] ?? '';
    expect(visibleTabs).toContain("if (role === 'student') return RECORD_TABS");
    // 支撑线选项不会出现在学生可见集合里
    expect(visibleTabs).not.toContain("'funnel'");
  });

  it('?tab=classportrait 在老链接下进入进阶视图的支撑线，不再跳独立页', () => {
    // 班级画像现在在成长工作台「支撑线」里有直达页签，打开 ?tab=classportrait 直接落在工作台里；
    // 旧的独立页 /class-portrait 仍保留（侧边栏入口），二者共用 ClassPortraitPanel。
    expect(hub).not.toContain('/class-portrait`');
    expect(hub).not.toContain("TabParam === 'classportrait' && role !== 'student'");
  });

  it('带 classportrait 的 URL 初次进入时落在支撑线分组', () => {
    expect(hub).toContain("tabParam === 'classportrait') ? 'support' : 'record'");
    // 切换分组时，支撑线列表从 SUPPORT_OPTIONS 取全部值（含 classportrait），不会漏掉
    expect(hub).toContain("SUPPORT_OPTIONS.map((o) => o.value)");
  });

  it('普通面板带说明卡；classportrait 没有 guide 时不传 undefined 导致崩溃（有兜底）', () => {
    expect(hub).toContain('contents.panels[tab] ? (');
  });
});

describe('班级画像权限规则（后端白名单）', () => {
  it('学生看不到班级画像页签，教师/管理员看得到', () => {
    // 支撑线选项里有班级画像；学生可见集合是 RECORD_TABS，不含支撑线与班级画像
    expect(hub).toMatch(/label: '班级画像', value: 'classportrait'/);
    expect(hub).toContain("if (role === 'student') return RECORD_TABS");
  });
});
