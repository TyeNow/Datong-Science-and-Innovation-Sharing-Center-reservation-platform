import { describe, expect, it } from 'vitest';
import { studentOptionLabel, studentSearchKeyword, studentSearchRequest, toStudentOptions } from './student-search';

/**
 * 查找学生下拉的初始加载与显示规则。
 *
 * 下拉打开时就应该有一份默认名单（由服务端返回），所以关键词为空
 * 不再意味着「没有结果」，只意味着「不筛选」；候选要能分辨同名学生，
 * 因此标签里带上班级或学号。
 */
describe('查找学生候选', () => {
  it('空关键词表示不筛选，而不是「没有数据」', () => {
    expect(studentSearchKeyword('')).toBe('');
    expect(studentSearchKeyword('   ')).toBe('');
  });

  it('关键词只做去空白，不做长度限制', () => {
    expect(studentSearchKeyword(' 张 ')).toBe('张');
    expect(studentSearchKeyword('张')).toBe('张');
  });

  it('标签带上班级，方便分辨同名学生', () => {
    expect(
      studentOptionLabel({ id: '1', principal: '高一(1)班 张三', name: '张三', class_name: '高一(1)班' }),
    ).toBe('张三（高一(1)班）');
    // 账号与班级无关（纯学号）时，班级和学号都显示出来
    expect(
      studentOptionLabel({ id: '1', principal: '20260301', name: '李四', class_name: '高一(2)班' }),
    ).toBe('李四（高一(2)班 / 20260301）');
  });

  it('班级未知时退回显示学号', () => {
    expect(studentOptionLabel({ id: '1', principal: '20260301', name: '李四', class_name: null })).toBe(
      '李四（20260301）',
    );
    expect(studentOptionLabel({ id: '1', principal: '20260301', name: '李四' })).toBe('李四（20260301）');
  });

  it('班级已包含在账号里时不重复显示', () => {
    expect(
      studentOptionLabel({ id: '1', principal: '高一(1)班 张三', name: '张三', class_name: '高一(1)班' }),
    ).not.toContain('高一(1)班（');
  });

  it('转换成 Select 需要的 value / label', () => {
    expect(
      toStudentOptions([
        { id: '1', principal: '高一(1)班 张三', name: '张三', class_name: '高一(1)班' },
        { id: '2', principal: '20260302', name: '李四', class_name: null },
      ]),
    ).toEqual([
      { value: '1', label: '张三（高一(1)班）' },
      { value: '2', label: '李四（20260302）' },
    ]);
  });
  it('空列表也返回空数组，不报错', () => {
    expect(toStudentOptions([])).toEqual([]);
  });

  it('挂载时的初始请求走默认名单，不做关键词筛选', () => {
    expect(studentSearchRequest('')).toEqual({ q: '', isDefault: true });
    expect(studentSearchRequest('  ')).toEqual({ q: '', isDefault: true });
  });

  it('用户输入后改为按关键词搜', () => {
    expect(studentSearchRequest('张')).toEqual({ q: '张', isDefault: false });
  });
});
