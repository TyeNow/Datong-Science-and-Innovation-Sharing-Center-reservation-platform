/**
 * 开放课报名 · 软删除可见性回归
 *
 * 背景：报名支持回收站软删除，但 enrollments.service 的报名名单、取消、
 * 候补转正三处查询均未过滤 deletedAt，导致：
 *  - 已删除报名仍在名单里显示；
 *  - 可对已删除报名执行取消，篡改回收站快照里的 status；
 *  - 候补转正可能把已软删除的候补"复活"。
 *
 * 本测试锁住三处过滤。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'enrollments', 'enrollments.service.ts');
const src = readFileSync(SERVICE, 'utf8');

describe('开放课报名 · 软删除记录不参与业务查询', () => {
  it('list 报名名单排除软删除', () => {
    const m = src.match(/async list[\s\S]*?const where: Prisma\.EnrollmentWhereInput = \{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('deletedAt: null');
  });

  it('cancel 按 id 查报名只命中未删除记录', () => {
    const m = src.match(/const row = await tx\.enrollment\.findFirst\(\{[\s\S]*?\}\);/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('候补转正只挑未删除的 waitlisted 记录', () => {
    const m = src.match(/const wait = await tx\.enrollment\.findFirst\(\{[\s\S]*?\}\);/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });
});
