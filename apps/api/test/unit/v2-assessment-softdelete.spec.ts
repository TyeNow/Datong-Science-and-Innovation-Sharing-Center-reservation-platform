/**
 * V2 实验评估 · 已删除记录可见性回归
 *
 * 背景：v2.service.listAssessments 用 findUnique({ where: { id } }) 加载实验记录
 * 后只判断 !r，未检查 r.deletedAt —— 已软删的实验记录仍可对外提供评估列表。
 * 同模块的 getRecord / updateRecord / createAssessment 均已把删除记录视为不存在，
 * 这里口径不一致。本测试锁住修复：删除记录必须 404。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'v2.service.ts');
const src = readFileSync(SERVICE, 'utf8');

describe('V2 实验评估 · 已删除记录视为不存在', () => {
  it('listAssessments 把软删实验记录视为不存在', () => {
    const m = src.match(/async listAssessments[\s\S]*?实验记录不存在[^\n]*\n/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('r.deletedAt');
  });

  it('createAssessment 也拦截软删记录（口径一致的对照）', () => {
    const m = src.match(/async createAssessment[\s\S]*?if \(!r \|\| r\.deletedAt\)/);
    expect(m).not.toBeNull();
  });
});
