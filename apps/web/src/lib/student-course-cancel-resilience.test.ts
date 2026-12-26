import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(__dirname, '..', 'pages', 'student', 'StudentCoursesPage.tsx'),
  'utf8',
);

describe('学生取消实验课报名', () => {
  const cancelFn = src.slice(
    src.indexOf('async function cancel('),
    src.indexOf('\n  }', src.indexOf('async function cancel(')),
  );

  it('有同步 in-flight 锁，防止双击重复取消', () => {
    expect(src).toContain('const cancellingRef = useRef(false)');
    expect(cancelFn).toContain('cancellingRef.current) return');
    expect(cancelFn).toContain('cancellingRef.current = true');
  });

  it('失败有反馈，finally 释放锁和按钮状态', () => {
    expect(cancelFn).toContain('try {');
    expect(cancelFn).toContain('message.error');
    expect(cancelFn).toContain('finally {');
    expect(cancelFn).toContain('cancellingRef.current = false');
    expect(cancelFn).toContain('setCancelling(false)');
  });

  it('按钮显示 loading 并在取消期间禁用', () => {
    expect(src).toContain('loading={cancelling}');
    expect(src).toContain('disabled={!canSelfCancel(c.starts_at) || cancelling}');
    expect(src).toContain('onClick={() => void cancel()}');
  });
});
