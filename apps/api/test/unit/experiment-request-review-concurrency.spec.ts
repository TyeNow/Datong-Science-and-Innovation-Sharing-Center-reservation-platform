/**
 * V2.7.4 · 自主实验审核并发安全
 *
 * approve/reject/withdraw 此前都是先 findFirst 判 pending，再按 id update。
 * 两个管理员同时点通过/驳回时，两边都能读到 pending 并各自写成功，
 * 造成重复通知、重复时间线与重复成长档案。这里锁定 CAS 守卫。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(
  join(__dirname, '..', '..', 'src', 'modules', 'experiment-requests', 'experiment-requests.service.ts'),
  'utf8',
);

describe('V2.7.4 · 自主实验审核并发安全', () => {
  function method(name: string) {
    const start = src.indexOf(`async ${name}(`);
    const next = src.indexOf('\n  async ', start + 1);
    return src.slice(start, next === -1 ? src.length : next);
  }

  for (const name of ['approve', 'reject', 'withdraw']) {
    it(`${name} 用 pending 状态 CAS，重复提交直接冲突`, () => {
      const block = method(name);
      expect(block).toMatch(/updateMany\(\{/);
      expect(block).toMatch(/status:\s*"pending"/);
      expect(block).toMatch(/claimed\.count\s*!==\s*1/);
      expect(block).not.toMatch(/experimentRequest\.update\(\{/);
    });
  }
});
