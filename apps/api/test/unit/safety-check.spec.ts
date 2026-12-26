/**
 * V2.4 · 实验前安全检查表契约测试
 *
 * 背景：此前系统里只有「已知悉安全要求」（v2_safety_acks）——学生勾一个框表示知道有危险。
 * 真实实验室里通风、护目镜、灭火器位置、危化品柜这几项是要动手确认的，勾框不构成检查。
 *
 * 本测试锁住五件事：
 *  1. 检查项按实验室危险标签自动生成，通用底线项始终存在；
 *  2. item_key 是稳定标识，改展示文案不影响历史确认记录；
 *  3. 阻断项未全部确认时，会话不允许推进到「已归档」——这是整套功能存在的意义；
 *  4. 归档阻断判定用的是真实服务方法，而不是另写一套 SQL；
 *  5. 学生只能确认自己会话的检查项，不能确认别人的。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const PRESETS = join(API_ROOT, 'src', 'modules', 'v2', 'safety-check-presets.ts');
const SERVICE = join(API_ROOT, 'src', 'modules', 'v2', 'safety-check.service.ts');
const SUITE = join(API_ROOT, 'src', 'modules', 'v2', 'growth-suite.service.ts');
const MIGRATION = join(API_ROOT, 'prisma', 'migrations', '0031_safety_checks', 'migration.sql');

const presets = readFileSync(PRESETS, 'utf8');
const service = readFileSync(SERVICE, 'utf8');
const suite = readFileSync(SUITE, 'utf8');
const migration = readFileSync(MIGRATION, 'utf8');

describe('实验前安全检查表', () => {
  it('检查项按危险标签生成，通用底线项始终存在', () => {
    expect(presets).toMatch(/export const SAFETY_BASELINE_ITEMS/);
    expect(presets).toMatch(/export function buildChecklist/);
    const m = presets.match(/export function buildChecklist[\s\S]{0,800}?\n\}/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('SAFETY_BASELINE_ITEMS');
    expect(m![0]).toContain('SAFETY_HAZARD_ITEMS');
    // 通用项的 hazard 一律是 baseline，不绑定具体危险
    const baseline = presets.match(/export const SAFETY_BASELINE_ITEMS[\s\S]*?\n\];/);
    expect(baseline).not.toBeNull();
    const hazards = [...baseline![0].matchAll(/hazard:\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(hazards)).toEqual(new Set(['baseline']));
  });

  it('通用底线项无条件全给，不按危险标签过滤', () => {
    // 回归守卫：曾经把 baseline 项也放进 keys.has(item.hazard) 里过滤，
    // 而实验室的 hazards 里永远没有 "baseline" 这个值，
    // 结果通用项一项都不生成——安全出口、灭火器、护目镜全没了。
    const m = presets.match(/export function buildChecklist[\s\S]{0,800}?\n\}/);
    expect(m![0]).not.toMatch(/SAFETY_BASELINE_ITEMS\.filter/);
    // baseline 直接展开
    expect(m![0]).toMatch(/\[\.\.\.SAFETY_BASELINE_ITEMS,/);
    // 只有危险专属项走过滤
    expect(m![0]).toMatch(/SAFETY_HAZARD_ITEMS\.filter/);
  });

  it('item_key 是稳定标识，检查项定义与确认记录分离', () => {
    // 定义表
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_safety_check_items/);
    expect(migration).toMatch(/item_key\s+varchar\(64\)/);
    // 确认记录表要存文案快照，改文案不影响历史
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_safety_checks/);
    expect(migration).toMatch(/label_snapshot\s+varchar\(160\)/);
  });

  it('阻断项未确认时不允许归档，且判定走真实服务方法', () => {
    const m = suite.match(/async completeSession[\s\S]{0,2500}?const conclusion = str\(body\.conclusion/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('this.safety.blockingPending');
    expect(m![0]).toMatch(/if \(pending > 0\)/);
    // 阻断判定在 service 里实现，不在别处另写一套
    expect(service).toMatch(/async blockingPending\(sessionId: string\): Promise<number>/);
  });

  it('学生只能确认自己会话的检查项', () => {
    const m = service.match(/async confirm\([\s\S]{0,2000}?\n {2}\}/);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/actor\.role === 'student' && session\.studentId !== actor\.id/);
    expect(m![0]).toMatch(/只能确认自己会话的安全检查/);
  });

  it('清单外的 key 被忽略而不是报错（现场清单可能已变更）', () => {
    const m = service.match(/async confirm\([\s\S]{0,2000}?\n {2}\}/);
    expect(m![0]).toMatch(/if \(!preset\)/);
    // 忽略而不是抛错
    expect(m![0]).not.toMatch(/if \(!preset\)[\s\S]{0,200}?throw/);
  });

  it('待办查询不得引用 v2_sessions 上不存在的列', () => {
    // 回归守卫：v2_sessions 没有 deleted_at 列，
    // 当年顺手写了 s.deleted_at IS NULL，直接把接口打成 500。
    const m = service.match(/async pendingSessions[\s\S]{0,1500}?LIMIT/);
    expect(m).not.toBeNull();
    expect(m![0]).not.toMatch(/s\.deleted_at/);
  });

  it('管理员停用检查项时保留历史确认记录（软停用不删行）', () => {
    expect(service).toMatch(/toDeactivate/);
    expect(service).toMatch(/data: \{ active: false \}/);
    // 不是物理删除
    expect(service).not.toMatch(/v2SafetyCheckItem\.delete/);
  });

  it('仍适用的检查项停用后必须能自动恢复（回归守卫）', () => {
    // 背景：验收脚本停用了一间明火实验室的危险专属项，之后再也回不来——
    // createMany 撞 (lab_id, item_key) 唯一索引被静默跳过，
    // 而 stop 掉的项前端根本列不出来，管理员想恢复也恢复不了。
    // 结果是「隔热垫与灭火毯到位」被悄悄摘掉了。
    const m = service.match(/async checklistForLab[\s\S]{0,4000}?\n {2}\}/);
    expect(m).not.toBeNull();
    // 恢复逻辑：找出被停用但仍在适用范围内的项
    expect(m![0]).toMatch(/active: false, itemKey: \{ in: wantedKeys \}/);
    expect(m![0]).toMatch(/data: \{ active: true \}/);
    // 恢复必须在读取清单之前，否则恢复的项落在返回结果之外
    const restoreAt = m![0].indexOf('active: true');
    const readAt = m![0].indexOf('where: { labId, active: true }');
    expect(restoreAt).toBeGreaterThan(-1);
    expect(readAt).toBeGreaterThan(-1);
    expect(restoreAt).toBeLessThan(readAt);
  });

  it('保存时不允许停用仍然适用的检查项', () => {
    const m = service.match(/async saveItems[\s\S]{0,3000}?\n {2}\}/);
    expect(m).not.toBeNull();
    // 适用范围 = 通用底线 ∪ 当前危险标签下的专属项
    expect(m![0]).toMatch(/applicableKeys = new Set\(buildChecklist\(lab\.hazards\)/);
    expect(m![0]).toMatch(/mustStay = baselineKeys\.has\(item\.key\) \|\| applicableKeys\.has\(item\.key\)/);
    // 强制 active=true，忽略前端传来的 false
    expect(m![0]).toMatch(/active: mustStay \? true/);
  });

  it('前端把不可停用的项置灰并说明原因', () => {
    const modal = readFileSync(
      join(API_ROOT, '..', 'web', 'src', 'components', 'LabEditModal.tsx'),
      'utf8',
    );
    expect(modal).toMatch(/mandatory\?: boolean/);
    expect(modal).toMatch(/disabled=\{r\.mandatory === true\}/);
    expect(modal).toMatch(/要减少检查项，请先调整实验室的危险标签/);
  });
});
