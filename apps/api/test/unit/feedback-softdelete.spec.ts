/**
 * 意见反馈 · 软删除可见性回归
 *
 * 背景：回收站把反馈 deleted_at 置为 now() 后，feedback.service 的列表、
 * 详情、统计、回复、改状态查询均未过滤 deletedAt，导致「已删除」的反馈
 * 仍在提交人「我的反馈」、管理员列表/详情中可见，并计入统计角标——
 * 删除形同虚设，与项目其余模块「查询一律带 deletedAt: null」的约定不符。
 *
 * 本测试锁住修复：6 处读取路径都必须排除软删除记录。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'feedback', 'feedback.service.ts');
const src = readFileSync(SERVICE, 'utf8');

describe('意见反馈 · 软删除记录不再出现在业务查询', () => {
  it('listMine 排除软删除（提交人「我的反馈」）', () => {
    const m = src.match(/async listMine[\s\S]*?const where: Prisma\.FeedbackWhereInput = \{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('deletedAt: null');
  });

  it('listAll 排除软删除（管理员列表）', () => {
    const m = src.match(/async listAll[\s\S]*?const where: Prisma\.FeedbackWhereInput = \{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('deletedAt: null');
  });

  it('stats 的 groupBy 带 deletedAt: null（统计角标不含已删除）', () => {
    const m = src.match(/feedback\.groupBy\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('detail 把软删除记录视为不存在（404）', () => {
    const m = src.match(/async detail[\s\S]*?throw Errors\.notFound/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('row.deletedAt');
  });

  it('reply 只命中未删除记录', () => {
    const m = src.match(/async reply[\s\S]*?findFirst\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('setStatus 只命中未删除记录', () => {
    const m = src.match(/async setStatus[\s\S]*?findFirst\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });
});
