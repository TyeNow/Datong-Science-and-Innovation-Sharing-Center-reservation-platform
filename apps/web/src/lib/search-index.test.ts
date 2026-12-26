import { describe, expect, it } from 'vitest';
import {
  FEATURE_DEFS,
  hasForbiddenFeature,
  resultPath,
  searchFeatures,
} from './search-index';

/**
 * 全局搜索功能索引与跳转映射的守卫测试。
 * 覆盖用户反馈的两个核心诉求：
 *  1) 搜功能名/别名（候补、排队、推荐、导出）能命中入口；
 *  2) 每条结果都能映射到平台既有路由，点击可跳转。
 * 并守住长期铁律：索引里绝不出现签到 / 核销类功能。
 */

describe('功能索引检索', () => {
  it('搜"候补/排队"命中教师预约页入口', () => {
    const hits = searchFeatures('候补', 'teacher');
    expect(hits.some((h) => h.id === 'feature:teacher-waitlist' && h.path === '/teacher/reservations/new')).toBe(true);
    const q = searchFeatures('排队', 'teacher');
    expect(q.some((h) => h.id === 'feature:teacher-waitlist')).toBe(true);
  });

  it('搜"推荐/智能时段"命中教师推荐入口', () => {
    for (const kw of ['推荐', '智能推荐', '时段推荐']) {
      const hits = searchFeatures(kw, 'teacher');
      expect(hits.some((h) => h.id === 'feature:teacher-slot-recommend')).toBe(true);
    }
  });

  it('搜"导出/excel"命中成长档案导出', () => {
    expect(searchFeatures('导出', 'admin').some((h) => h.id === 'feature:admin-export')).toBe(true);
    expect(searchFeatures('excel', 'teacher').some((h) => h.title.includes('导出'))).toBe(true);
  });

  it('按角色过滤：学生看不到教师/管理员专属功能', () => {
    const s = searchFeatures('候补', 'student');
    expect(s.some((h) => String(h.id).includes('teacher'))).toBe(false);
    const a = searchFeatures('账号权限', 'student');
    expect(a.some((h) => String(h.id).includes('admin'))).toBe(false);
  });

  it('完全匹配优先于包含匹配', () => {
    const hits = searchFeatures('设置', 'teacher');
    expect(hits[0].title).toBe('设置');
  });

  it('空关键词返回空', () => {
    expect(searchFeatures('  ', 'teacher')).toEqual([]);
  });
});

describe('结果跳转映射', () => {
  it('功能条目直接用索引里的 path', () => {
    expect(resultPath({ kind: 'feature', path: '/teacher/reservations/new' }, 'teacher')).toBe('/teacher/reservations/new');
  });

  it('课题跳到详情页', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(resultPath({ kind: 'project', id }, 'teacher')).toBe(`/teacher/v2/projects/${id}`);
  });

  it('随手记/共建跳到工作台对应 tab', () => {
    expect(resultPath({ kind: 'quick', id: 'x' }, 'student')).toBe('/student/v2/hub?tab=quick');
    expect(resultPath({ kind: 'cobuild', id: 'x' }, 'admin')).toBe('/admin/v2/hub?tab=cobuild');
  });

  it('成果跳到公开成果页；参赛学生/教师跳详情，管理员跳列表', () => {
    expect(resultPath({ kind: 'showcase', id: 's1' }, 'teacher')).toBe('/showcase/s1');
    expect(resultPath({ kind: 'activity', id: 'a1' }, 'student')).toBe('/student/activities/a1');
    expect(resultPath({ kind: 'activity', id: 'a1' }, 'admin')).toBe('/admin/activities');
  });

  it('人员：管理员到账号管理、教师到我教的班、学生不可跳', () => {
    expect(resultPath({ kind: 'user', id: 'u1' }, 'admin')).toBe('/admin/users');
    expect(resultPath({ kind: 'user', id: 'u1' }, 'teacher')).toBe('/teacher/my-classes');
    expect(resultPath({ kind: 'user', id: 'u1' }, 'student')).toBeNull();
  });

  it('无 id 或未知 kind 返回 null，不产生死链', () => {
    expect(resultPath({ kind: 'project', id: '' }, 'teacher')).toBeNull();
    expect(resultPath({ kind: 'mystery', id: 'x' }, 'teacher')).toBeNull();
  });
});

describe('安全约束', () => {
  it('功能索引不含任何签到 / 核销入口', () => {
    expect(hasForbiddenFeature()).toBe(false);
  });

  it('每个功能条目的 path 都是站内路由且带角色前缀或 {role} 模板', () => {
    for (const d of FEATURE_DEFS) {
      expect(
        d.path.startsWith('/{role}/') ||
        d.path.startsWith('/admin/') ||
        d.path.startsWith('/teacher/') ||
        d.path.startsWith('/student/'),
      ).toBe(true);
    }
  });

  it('无重复 id', () => {
    const ids = FEATURE_DEFS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
