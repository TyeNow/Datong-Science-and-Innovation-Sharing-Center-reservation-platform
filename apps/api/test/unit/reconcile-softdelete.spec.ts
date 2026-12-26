/**
 * 定时任务 · 软删除记录不参与对账流转
 *
 * 背景：reconcile.service 的 5 个 job 查询都未过滤 deletedAt：
 *  - sla_scan 会把「已软删但仍 pending + 逾期」的申请标记 slaOverdue，
 *    并给全体管理员发「自主实验逾期」幽灵通知（用户可见）；
 *  - reservation_expire / occupancy_complete 会改动已软删预约的状态，
 *    破坏回收站里「删除时的原状态」；
 *  - course_close / course_complete 会处理已软删课程并联动预约。
 *
 * 线上复现（2026-12-04）：注入一条已删除 + pending + 逾期申请，触发对账后
 * sla_overdue 被置 true、管理员收到 1 条 sla_overdue 通知。本测试锁住 5 处
 * 查询全部排除软删除记录。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'reconcile', 'reconcile.service.ts');
const src = readFileSync(SERVICE, 'utf8');

describe('定时任务 · 已删除记录不参与对账', () => {
  it('sla_scan 只扫描未删除的 pending 申请', () => {
    const m = src.match(/experimentRequest\.findMany\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('reservation_expire 只流转未删除的预约', () => {
    const m = src.match(/reservation\.updateMany\(\{\s*where: \{ status: "pending"[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('occupancy_complete 只流转未删除的预约', () => {
    const m = src.match(/reservation\.updateMany\(\{\s*where: \{ status: "approved"[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('course_close 只流转未删除的课程', () => {
    const m = src.match(/course\.updateMany\(\{[\s\S]*?signupCloseAt[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('course_complete 只处理未删除的课程', () => {
    const m = src.match(/course\.findMany\(\{[\s\S]*?status: \{ in: \["published", "signup_closed"\] \}[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });
});
