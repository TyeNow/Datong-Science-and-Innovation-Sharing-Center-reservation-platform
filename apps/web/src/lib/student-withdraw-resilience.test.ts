import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(__dirname, '..', 'pages', 'student', 'StudentRequestNewPage.tsx'),
  'utf8',
);

describe('学生申请撤回', () => {
  const withdrawFn = src.slice(
    src.indexOf('async function withdraw('),
    src.indexOf('\n  }', src.indexOf('async function withdraw(')),
  );

  it('有同步 in-flight 锁，防止双击重复撤回', () => {
    expect(src).toContain('const withdrawingRef = useRef<string | null>(null)');
    expect(withdrawFn).toContain('if (withdrawingRef.current) return');
    expect(withdrawFn).toContain('withdrawingRef.current = id');
  });

  it('撤回失败给用户反馈，finally 释放锁和按钮状态', () => {
    expect(withdrawFn).toContain('try {');
    expect(withdrawFn).toContain('message.error');
    expect(withdrawFn).toContain('finally {');
    expect(withdrawFn).toContain('withdrawingRef.current = null');
  });

  it('按钮按当前行显示 loading，撤回期间禁用', () => {
    expect(src).toContain('loading={withdrawingId === r.id}');
    expect(src).toContain('disabled={withdrawingId !== null}');
    expect(src).not.toContain('await requestsApi.withdraw(r.id);');
  });
});
