import { describe, expect, it } from 'vitest';
import {
  showcaseDetailBackPath,
  showcaseNotFoundText,
  showcasePrimaryEntry,
  showcaseScopeHint,
  showcaseScopeLabel,
  showcaseStatusText,
  visibilityText,
} from './showcase-scope';

describe('成果模块 · 按角色可见范围', () => {
  it('三角色各自的可见范围文案不同', () => {
    expect(showcaseScopeLabel('student')).toBe('我的成果');
    expect(showcaseScopeLabel('teacher')).toBe('我负责学生的成果');
    expect(showcaseScopeLabel('admin')).toBe('全校成果（含未公开）');
    expect(showcaseScopeLabel('guest')).toBe('公开成果');
  });

  it('说明文案点明数据范围，学生不被暗示能看他人成果', () => {
    expect(showcaseScopeHint('student')).toContain('只显示你名下的成果');
    expect(showcaseScopeHint('teacher')).toContain('只显示你所带班级学生');
    expect(showcaseScopeHint('admin')).toContain('全校成果');
  });

  it('主入口：学生看我的成果，教师/管理员看学生成果列表', () => {
    expect(showcasePrimaryEntry('student')).toBe('my-showcases');
    expect(showcasePrimaryEntry('teacher')).toBe('staff-list');
    expect(showcasePrimaryEntry('admin')).toBe('staff-list');
  });

  it('详情返回落点回自己的成果入口，形成浏览闭环', () => {
    expect(showcaseDetailBackPath('student')).toBe('/student/my-showcases');
    expect(showcaseDetailBackPath('teacher')).toBe('/teacher/showcases');
    expect(showcaseDetailBackPath('admin')).toBe('/admin/showcases');
    expect(showcaseDetailBackPath('guest')).toBe('/');
  });

  it('404 文案不泄露条目是否存在：一律「不存在或无权查看」', () => {
    expect(showcaseNotFoundText('student')).toContain('不存在');
    expect(showcaseNotFoundText('student')).toContain('不属于你');
    expect(showcaseNotFoundText('teacher')).toContain('不属于你负责的学生');
    expect(showcaseNotFoundText('admin')).toContain('无权查看');
  });

  it('可见性与状态都有中文说法，未知值兜底', () => {
    expect(visibilityText('school_only')).toBe('校内可见');
    expect(visibilityText('internet_public')).toBe('互联网公开');
    expect(visibilityText(undefined)).toBe('—');
    expect(showcaseStatusText('published')).toBe('已发布');
    expect(showcaseStatusText('pending_review')).toBe('待审核');
    expect(showcaseStatusText(null)).toBe('—');
  });
});
