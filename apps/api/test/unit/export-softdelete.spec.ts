/**
 * 导出 · 软删除记录不进 Excel
 *
 * 背景：exports.service 的 build() 中 users 分支带 deletedAt: null，
 * 但 reservations / experiment-requests / enrollments 三个分支
 * 直接 findMany({ take })，把回收站里已软删除的记录也导进了 Excel——
 * 与「回收站数据不参与业务查询」的约定不符，可能导出本应隐藏的数据。
 *
 * 本测试锁住四个分支都必须排除软删除记录。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'exports', 'exports.service.ts');
const src = readFileSync(SERVICE, 'utf8');

function branch(resource: string): string {
  const i = src.indexOf(`resource === "${resource}"`);
  expect(i).toBeGreaterThan(-1);
  const start = i;
  // 取该分支到下一个 } else 之间的片段
  const rest = src.slice(start);
  const endIdx = rest.search(/\n\s*\} else/);
  return endIdx > -1 ? rest.slice(0, endIdx) : rest;
}

describe('导出 · 已软删除记录不进 Excel', () => {
  it('users 分支排除软删除', () => {
    const m = src.match(/user\.findMany\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('reservations 分支排除软删除', () => {
    expect(branch('reservations')).toContain('deletedAt: null');
  });

  it('experiment-requests 分支排除软删除', () => {
    expect(branch('experiment-requests')).toContain('deletedAt: null');
  });

  it('enrollments 分支（else 兜底）排除软删除', () => {
    // else 分支是 enrollments
    const i = src.indexOf('} else {');
    const seg = src.slice(i, i + 200);
    expect(seg).toContain('enrollment.findMany');
    expect(seg).toContain('deletedAt: null');
  });

  it('四个导出分支的 findMany 都带 deletedAt: null（防止漏改）', () => {
    const finds = src.match(/(user|reservation|experimentRequest|enrollment)\.findMany\(\{[\s\S]*?\}\)/g) || [];
    expect(finds.length).toBeGreaterThanOrEqual(4);
    for (const f of finds) expect(f).toContain('deletedAt: null');
  });
});
