/**
 * V2.4 · 器材领用 — 归还 — 损耗闭环 契约测试
 *
 * 背景：器材有「数量 / 状态 / 使用率」，但没有领用单。
 * 学生借了 3 个烧杯、实际烧坏 1 个，系统不知道；实验室的烧杯快用完了也没人知道。
 *
 * 本测试锁住六件事：
 *  1. 领用不得超过当前可用数量——这是闭环存在的关键约束；
 *  2. 可用数量 = 台账数量 − 累计损坏 − 累计缺失 − 未归还借出数；
 *  3. 归还登记只有完好 / 损坏 / 缺失三种，损坏与缺失要累计进台账；
 *  4. 学生只能归还自己借的器材；
 *  5. 库存台账与待办仅管理员与教师可见（器材数量不是学生该看的信息）；
 *  6. 领用单要记器材名称快照，器材改名后历史仍读得懂。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'equipment', 'equipment-loan.service.ts');
const CONTROLLER = join(API_ROOT, 'src', 'modules', 'equipment', 'equipment-loan.controller.ts');
const MIGRATION = join(
  API_ROOT,
  'prisma',
  'migrations',
  '0032_equipment_loans',
  'migration.sql',
);

const service = readFileSync(SERVICE, 'utf8');
const controller = readFileSync(CONTROLLER, 'utf8');
const migration = readFileSync(MIGRATION, 'utf8');

describe('器材领用归还闭环', () => {
  it('领用不得超过当前可用数量', () => {
    const m = service.match(/async borrow\([\s\S]{0,3000}?\n {2}\}/);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/if \(available < quantity\)/);
    expect(m![0]).toMatch(/可用数量不足/);
  });

  it('可用数量口径：数量 − 损坏 − 缺失 − 未归还借出', () => {
    const m = service.match(/async availableQty[\s\S]{0,1200}?\n {2}\}/);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/el\.quantity/);
    expect(m![0]).toMatch(/el\.damaged_count/);
    expect(m![0]).toMatch(/el\.missing_count/);
    // 未归还的借出在借出期间占用
    expect(m![0]).toMatch(/status = 'borrowed'/);
  });

  it('归还只有完好 / 损坏 / 缺失三种，损坏与缺失累计进台账', () => {
    expect(service).toMatch(/const LOAN_CONDITIONS = \['intact', 'damaged', 'missing'\]/);
    const m = service.match(/async returnLoan\([\s\S]{0,6000}?\n {2}\}/);
    expect(m).not.toBeNull();
    // 损坏累计
    expect(m![0]).toMatch(/damagedCount: \{ increment: damaged \}/);
    // 缺失累计
    expect(m![0]).toMatch(/missingCount: \{ increment: lost \}/);
    // 完好不动台账
    expect(m![0]).toMatch(/condition !== 'intact'/);
  });

  it('学生只能归还自己借的器材', () => {
    const m = service.match(/async returnLoan\([\s\S]{0,6000}?\n {2}\}/);
    expect(m![0]).toMatch(/actor\.role === 'student' && loan\.borrowerId !== actor\.id/);
    expect(m![0]).toMatch(/只能归还自己借用的器材/);
  });

  it('库存台账与待办仅管理员与教师可见', () => {
    expect(service).toMatch(/async stock\([\s\S]{0,400}?throw Errors\.forbidden\('库存台账仅管理员与教师可见'\)/);
    expect(service).toMatch(/async pending\([\s\S]{0,400}?throw Errors\.forbidden\('器材待办仅管理员与教师可见'\)/);
    // 控制器层也加了角色限制，双保险
    expect(controller).toMatch(/@Get\('stock'\)\s*\n\s*@Roles\('admin', 'teacher'\)/);
    expect(controller).toMatch(/@Get\('pending'\)\s*\n\s*@Roles\('admin', 'teacher'\)/);
  });

  it('领用单记器材名称快照，器材改名后历史仍读得懂', () => {
    expect(migration).toMatch(/name_snapshot\s+varchar\(120\)/);
    const m = service.match(/async borrow\([\s\S]{0,3000}?\n {2}\}/);
    expect(m![0]).toMatch(/nameSnapshot: equipment\.name/);
  });

  it('迁移建了领用单表与库存台账列', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_equipment_loans/);
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS stock_threshold/);
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS damaged_count/);
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS missing_count/);
    // 状况取值有 CHECK 约束，防止脏数据混进来
    expect(migration).toMatch(/v2_equipment_loans_condition_check/);
    expect(migration).toMatch(/condition IN \('intact','damaged','missing'\)/);
  });
});
