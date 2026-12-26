/**
 * V2.6.7 · 管理员内部备注的写入权限
 *
 * admin_note 在 DTO 注释里写得很清楚：「管理员内部备注，不展示给归属账号，
 * 只进审核时间线」。但 updateRemark 旧实现只校验「教师是不是这条预约的归属人」，
 * 随后无条件把 dto.admin_note 写进 meta —— 教师能借改自己预约事由的机会，
 * 往管理员专用字段里塞内容。这里锁死这条边界。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const src = readFileSync(join(API_ROOT, 'src', 'modules', 'reservations', 'reservations.service.ts'), 'utf8');

function bodyOf(method: string): string {
  const start = src.indexOf(`async ${method}(`);
  const end = src.indexOf('  async ', start + 10);
  return src.slice(start, end < 0 ? src.length : end);
}

describe('预约备注 · admin_note 仅管理员可写', () => {
  const updateRemark = bodyOf('updateRemark');

  it('教师角色写入前收敛 admin_note', () => {
    expect(updateRemark).toContain('actor.role === "admin" ? dto.admin_note : undefined');
  });

  it('meta 使用收敛后的变量，而不是直接用 dto.admin_note', () => {
    expect(updateRemark).toContain('admin_note = ${adminNote}');
    expect(updateRemark).not.toContain('admin_note = ${dto.admin_note}');
  });

  it('教师仍需校验是自己的预约', () => {
    expect(updateRemark).toContain('actor.role === "teacher" && row.userId !== actor.id');
    expect(updateRemark).toContain('Errors.forbidden()');
  });

  it('学生依然完全禁止', () => {
    expect(updateRemark).toContain('actor.role === "student") throw Errors.forbidden()');
  });

  it('普通 remark 不受角色收敛影响', () => {
    expect(updateRemark).toContain('data: dto.remark !== undefined ? { remark: dto.remark } : {}');
  });
});
