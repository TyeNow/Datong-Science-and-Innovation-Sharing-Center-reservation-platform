/**
 * V2.7.5 · 全局幂等 processing 键心跳
 *
 * STALE_AFTER_SEC=30 只适合认领“进程崩溃留下的僵尸键”。
 * 超过 30 秒的合法请求若没有保活，同键重试会认领成功并重复执行业务。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const service = readFileSync(
  join(__dirname, '..', '..', 'src', 'common', 'idempotency', 'global-idempotency.service.ts'),
  'utf8',
);
const interceptor = readFileSync(
  join(__dirname, '..', '..', 'src', 'common', 'interceptors', 'idempotency.interceptor.ts'),
  'utf8',
);

describe('V2.7.5 · 全局幂等心跳保活', () => {
  it('服务提供只刷新 processing 键的 heartbeat', () => {
    const start = service.indexOf('async heartbeat(');
    expect(start).toBeGreaterThanOrEqual(0);
    const block = service.slice(start, service.indexOf('\n  }', start));
    expect(block).toContain('state: "processing"');
    expect(block).toContain('updatedAt: new Date()');
  });

  it('拦截器在业务执行期间定时心跳，并在流结束或报错时清理', () => {
    expect(interceptor).toContain('const HEARTBEAT_MS = 10_000');
    expect(interceptor).toMatch(/setInterval\([\s\S]{0,200}this\.idem\.heartbeat\(userId, key\)/);
    expect(interceptor).toContain('finalize(() => clearInterval(heartbeat))');
  });
});
