/**
 * V2.7.13 · reopen 清除驳回原因
 *
 * 业务规则：管理员把已驳回预约恢复为待审后，前端不应再显示旧的驳回理由。
 * 列表优先级：meta.reject_reason_code ?? row.rejectReason，
 * 所以 reopen 必须同时清主表 rejectReason 和 meta 里的 code/detail/reviewed。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(
  join(__dirname, '..', '..', 'src', 'modules', 'reservations', 'reservations.service.ts'),
  'utf8',
);

describe('V2.7.13 · reopen 清除驳回痕迹', () => {
  it('reopen 的 transition 同时清主表与 meta 的驳回字段', () => {
    const m = src.match(/async reopen\([\s\S]{0,700}?\n {2}\}/);
    expect(m).not.toBeNull();
    const block = m![0];
    // 主表字段
    expect(block).toMatch(/data:\s*\{\s*rejectReason:\s*null\s*\}/);
    // meta 字段：必须清 reject_reason_code 与 detail，否则列表仍优先读 meta 显示旧理由
    expect(block).toMatch(/reject_reason_code\s*=\s*\$\{null\}/);
    expect(block).toMatch(/reject_reason_detail\s*=\s*\$\{null\}/);
    expect(block).toMatch(/reviewed_by\s*=\s*\$\{null\}/);
  });
});
