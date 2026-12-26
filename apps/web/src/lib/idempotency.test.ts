import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  IDEMPOTENCY_HEADER,
  IDEM_STORE_KEY,
  IDEM_WINDOW_MS,
  idemSignature,
  idempotencyKeyFor,
  type IdemStore,
} from './idempotency';

function memStore(): IdemStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
  };
}

let keySeq = 0;
const call = (
  store: IdemStore,
  now: number,
  body: unknown = { a: 1 },
  method = 'POST',
  path = '/v2-ext/suite/sessions/1/checkin',
) => idempotencyKeyFor(method, path, body, {
  store,
  now,
  // 每次生成都不同：命中窗口复用才会拿到相同值，断言才真的验到了「复用」
  random: () => `k-${++keySeq}`,
});

describe('写请求幂等键 · 窗口复用', () => {
  it('相同请求在 10 秒窗口内复用同一个 key（防双击）', () => {
    const s = memStore();
    const a = call(s, 1000);
    const b = call(s, 1000 + IDEM_WINDOW_MS - 1);
    expect(a).toBe(b);
  });

  it('超过窗口换新 key，用户确实想再提交一次时不会被永久挡住', () => {
    const s = memStore();
    const a = call(s, 1000);
    const b = call(s, 1000 + IDEM_WINDOW_MS + 1, { a: 1 }, 'POST',
      '/v2-ext/suite/sessions/1/checkin', );
    expect(a).not.toBe(b);
  });

  it('请求体不同 → 不同签名 → 不同 key', () => {
    const s = memStore();
    const a = call(s, 1000, { checkin_token: 'ABC' });
    const b = call(s, 1000, { checkin_token: 'DEF' });
    expect(a).not.toBe(b);
  });

  it('路由不同 → 不同 key', () => {
    const s = memStore();
    const a = call(s, 1000);
    const b = call(s, 1000, { a: 1 }, 'POST', '/v2-ext/suite/sessions/2/checkin');
    expect(a).not.toBe(b);
  });

  it('方法不同 → 不同 key', () => {
    const s = memStore();
    const a = call(s, 1000);
    const b = call(s, 1000, { a: 1 }, 'PATCH');
    expect(a).not.toBe(b);
  });

  it('过期项会被清掉，本地映射不会无限增长', () => {
    const s = memStore();
    call(s, 1000, { old: 1 });
    call(s, 1000 + IDEM_WINDOW_MS + 1, { fresh: 1 });
    const map = JSON.parse(s.data.get(IDEM_STORE_KEY) || '{}');
    expect(Object.keys(map)).toHaveLength(1);
    expect(JSON.stringify(map)).toContain('fresh');
  });

  it('store 不可用（隐私模式 / node 环境）时退化为每次新 key，不抛异常', () => {
    const a = idempotencyKeyFor('POST', '/p', { a: 1 },
      { store: null, now: 1, random: () => 'k1' });
    const b = idempotencyKeyFor('POST', '/p', { a: 1 },
      { store: null, now: 2, random: () => 'k2' });
    expect(a).toBe('k1');
    expect(b).toBe('k2');
  });

  it('本地映射损坏时自愈，不会让请求失败', () => {
    const s = memStore();
    s.data.set(IDEM_STORE_KEY, '{broken');
    expect(() => call(s, 1000)).not.toThrow();
  });
});

describe('写请求幂等键 · 签名与装配', () => {
  it('签名包含 method / path / body', () => {
    const sig = idemSignature('POST', '/x', { b: 2, a: 1 });
    expect(sig).toContain('POST /x');
    expect(sig).toContain('"a":1');
  });

  it('字符串请求体按原文参与签名', () => {
    expect(idemSignature('POST', '/x', '{"a":1}')).toBe('POST /x\n{"a":1}');
  });

  it('无 body 的 DELETE 也有稳定签名', () => {
    expect(idemSignature('DELETE', '/x/1', undefined))
      .toBe(idemSignature('DELETE', '/x/1', undefined));
  });

  it('http.ts 给写请求注入请求头、FormData 跳过、尊重调用方显式传值', () => {
    const src = readFileSync(join(__dirname, 'http.ts'), 'utf8');
    expect(src).toContain('headers.set(IDEMPOTENCY_HEADER');
    expect(src).toContain('!(init.body instanceof FormData)');
    expect(src).toContain('!headers.has(IDEMPOTENCY_HEADER)');
    expect(src).toContain('isWriteMethod(init.method)');
  });

  it('请求头名称与后端拦截器一致', () => {
    expect(IDEMPOTENCY_HEADER).toBe('Idempotency-Key');
  });
});
