import { describe, expect, it } from 'vitest';
import { SEARCH_KIND_TEXT, searchKindLabel } from './search-kinds';

/**
 * 全局搜索的 kind 展示映射必须与后端 globalSearch 的 UNION 分支一一对应。
 * 后端 V2.9.5 新增 showcase / activity / user 三类，
 * 若前端漏配，结果列表会把原始 code 暴露给用户（如 "showcase"），体验倒退。
 */
describe('全局搜索 kind 展示', () => {
  it('覆盖后端全部六类 kind', () => {
    for (const kind of ['project', 'quick', 'cobuild', 'showcase', 'activity', 'user']) {
      expect(SEARCH_KIND_TEXT[kind]).toBeTruthy();
    }
  });

  it('未知 kind 回退为原值，不抛错', () => {
    expect(searchKindLabel('mystery')).toBe('mystery');
    expect(searchKindLabel(undefined)).toBe('');
  });

  it('已知 kind 返回中文标签', () => {
    expect(searchKindLabel('project')).toBe('课题档案');
    expect(searchKindLabel('user')).toBe('人员');
  });
});
