/**
 * 会话提醒 · 已删除用户/实验室可见性回归
 *
 * 背景：mail-reminder.run 每天 07:00 扫描当天实验会话，给用户与实验室补名字。
 * 原实现查 user / lab 时未带 deletedAt: null —— 已软删学生/实验室的真名仍会
 * 进入提醒文案（收件人解析虽有兜底，但名字映射与计数口径不一致）。
 *
 * 本测试锁住修复：两处查询都必须带 deletedAt: null。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SERVICE = join(__dirname, '..', '..', 'src', 'modules', 'mail', 'mail-reminder.service.ts');
const src = readFileSync(SERVICE, 'utf8');

describe('会话提醒 · 已删除用户/实验室视为不存在', () => {
  it('学生查询带 deletedAt: null', () => {
    expect(src).toMatch(/in: studentIds \}, deletedAt: null/);
  });

  it('实验室查询带 deletedAt: null', () => {
    expect(src).toMatch(/in: labIds \}, deletedAt: null/);
  });
});
