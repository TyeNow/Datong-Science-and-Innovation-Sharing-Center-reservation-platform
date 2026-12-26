import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HTTP 客户端的 AbortSignal 监听器清理。
 * 前端 vitest 跑在 node 环境（无 jsdom），无法直接 new AbortController 做行为断言，
 * 因此锁住源码里的清理配对：注册了 removeEventListener 才算把长生命周期
 * signal 上的监听器摘掉，否则每发一个请求都会留下一个永不移除的回调。
 */
const httpSrc = readFileSync(join(__dirname, 'http.ts'), 'utf8');

describe('请求超时包装器 · 监听器清理', () => {
  const start = httpSrc.indexOf('function withTimeout(');
  const end = httpSrc.indexOf('export async function apiFetch(', start);
  const fn = httpSrc.slice(start, end);

  it('注册 outer abort 监听器后，在 clear 中移除', () => {
    expect(fn).toContain("outer.addEventListener('abort', onOuterAbort");
    expect(fn).toContain("outer.removeEventListener('abort', onOuterAbort)");
  });

  it('移除时复用同一个回调引用（而不是新建匿名函数）', () => {
    expect(fn).toContain('const onOuterAbort = () =>');
    expect((fn.match(/onOuterAbort/g) || []).length).toBeGreaterThanOrEqual(3);
  });

  it('clear 仍然清理超时定时器', () => {
    const clearBlock = fn.slice(fn.indexOf('clear: () =>'));
    expect(clearBlock).toContain('clearTimeout(timer)');
  });
});
