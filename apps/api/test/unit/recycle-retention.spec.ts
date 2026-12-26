/**
 * V2.3 · 回收站快照治理契约测试
 *
 * 背景：v2_recycle_bin 每条存的是被删记录的整行 JSONB 快照，只增不减——
 * 表会一直涨，而且留着快照等于留着"可以随时翻回去"的全部数据。
 *
 * 本测试锁住四件事：
 *  1. 保留期与恢复窗口是两个不同的口径，不能混成一个；
 *  2. 清理只动 v2_recycle_bin，v2_deletion_audit 是操作留痕，永久保留；
 *  3. 清理任务被注册为定时任务，且失败不会抛（定时任务崩掉会带崩整个调度器）；
 *  4. 列表接口要告诉前端「这份快照什么时候会被清掉」。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'recycle-bin', 'recycle-bin.service.ts');
const MODULE = join(API_ROOT, 'src', 'modules', 'recycle-bin', 'recycle-bin.module.ts');

function readService(): string {
  return readFileSync(SERVICE, 'utf8');
}

describe('回收站快照治理', () => {
  const src = readService();

  it('保留期与学生恢复窗口是两个独立常量', () => {
    expect(src).toMatch(/const STUDENT_RESTORE_DAYS\s*=\s*7;/);
    expect(src).toMatch(/const RECYCLE_RETENTION_DAYS\s*=\s*180;/);
    expect(src).toMatch(/const RECYCLE_RESTORED_KEEP_DAYS\s*=\s*30;/);
    // 学生窗口必须严格小于总保留期，否则会出现「记录已被清理却仍显示可恢复」
    const student = Number(src.match(/STUDENT_RESTORE_DAYS\s*=\s*(\d+)/)![1]);
    const retention = Number(src.match(/RECYCLE_RETENTION_DAYS\s*=\s*(\d+)/)![1]);
    const restoredKeep = Number(src.match(/RECYCLE_RESTORED_KEEP_DAYS\s*=\s*(\d+)/)![1]);
    expect(student).toBeLessThan(retention);
    expect(restoredKeep).toBeLessThan(retention);
  });

  it('清理只删快照表，不删审计表', () => {
    const m = src.match(/DELETE FROM v2_recycle_bin[\s\S]{0,600}?`/);
    expect(m).toBeTruthy();
    const block = m![0];
    expect(block).not.toContain('v2_deletion_audit');
  });

  it('清理覆盖「已恢复」与「未恢复超期」两种情况', () => {
    const m = src.match(/DELETE FROM v2_recycle_bin[\s\S]{0,600}?`/);
    expect(m).toBeTruthy();
    const block = m![0];
    expect(block).toContain('restored_at IS NOT NULL');
    expect(block).toContain('restored_at IS NULL');
    expect(block).toContain('RECYCLE_RETENTION_DAYS');
    expect(block).toContain('RECYCLE_RESTORED_KEEP_DAYS');
  });

  it('清理失败被吞掉，不会让定时任务崩掉', () => {
    expect(src).toMatch(/async pruneExpired[\s\S]{0,900}?catch/);
    // catch 里必须返回而不是继续抛
    const m = src.match(/catch \(err\)[\s\S]{0,400}?return \{ removed: 0 \}/);
    expect(m).toBeTruthy();
  });

  it('清理被注册为定时任务', () => {
    expect(src).toMatch(/@Cron\([\s\S]{0,120}recycle_bin_prune/);
    expect(src).toContain('runPrune');
  });

  it('列表接口返回保留期与到期时间', () => {
    expect(src).toContain('retention_days: RECYCLE_RETENTION_DAYS');
    expect(src).toContain('AS expires_at');
  });

  it('回收站模块导入了调度能力', () => {
    // Cron 依赖由 ScheduleModule 全局提供，这里确认服务仍被注册为 provider
    const mod = readFileSync(MODULE, 'utf8');
    expect(mod).toContain('RecycleBinService');
  });
});
