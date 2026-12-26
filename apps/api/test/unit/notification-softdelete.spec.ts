/**
 * 通知 · 软删除可见性回归
 *
 * 背景：回收站把通知 deleted_at 置为 now() 后，NotificationsRepository 的
 * list / count / unreadCount / markRead / markAll / resolvePending 均未过滤
 * deletedAt，导致「已删除」的通知仍出现在通知流、仍计入未读角标，且仍可被
 * 标记已读。删除形同虚设，与项目其余模块「查询一律带 deletedAt: null」的
 * 约定不符（feedback / enrollments 已按此约定修复）。
 *
 * 线上复现（2026-12-04）：管理员经回收站软删通知后，学生端列表 total 仍为 1、
 * 未读数仍为 1、markRead 仍返回成功。本测试锁住 6 处读写路径全部排除软删除。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const REPO = join(__dirname, '..', '..', 'src', 'modules', 'notifications', 'notifications.repository.ts');
const src = readFileSync(REPO, 'utf8');

describe('通知 · 软删除记录不再出现在业务查询', () => {
  function blockStart(sig: string): string {
    const i = src.indexOf(sig);
    expect(i).toBeGreaterThanOrEqual(0);
    return src.slice(i);
  }

  it('list 排除软删除（通知流不带已删通知）', () => {
    const m = blockStart('list(userId').match(/list\([\s\S]*?findMany\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('count 排除软删除（列表总数不含已删通知）', () => {
    const m = blockStart('count(userId').match(/count\([\s\S]*?notification\.count\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('unreadCount 排除软删除（未读角标不含已删通知）', () => {
    const m = blockStart('unreadCount(userId').match(/unreadCount\([\s\S]*?notification\.count\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('markRead 只命中未删除通知（删除后不可标记已读）', () => {
    const m = blockStart('markRead(userId').match(/markRead\([\s\S]*?updateMany\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('markAll 只标记未删除通知', () => {
    const m = blockStart('markAll(userId').match(/markAll\([\s\S]*?updateMany\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });

  it('resolvePending 只闭环未删除通知', () => {
    const m = src.match(/resolvePending\([\s\S]*?updateMany\(\{[\s\S]*?\}\)/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('deletedAt: null');
  });
});
