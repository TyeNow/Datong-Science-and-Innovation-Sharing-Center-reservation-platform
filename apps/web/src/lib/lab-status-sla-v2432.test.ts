/**
 * V2.4.32 · 平面图状态设置 + 节假日 SLA 跳过（前端侧契约）
 *
 * 这些守卫只回答「入口是不是真的接上了」：
 * 平面图有没有管理员专属的设置区、四种状态有没有都给到、
 * 假期面板是不是从只读 <ul> 换成了可增删改的管理界面。
 * 后端行为测试在 apps/api/test/unit/lab-status-override.spec.ts 与 holiday-sla.spec.ts。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const panel = read('../pages/v2/hub/LabFloorPlanPanel.tsx');
const planPage = read('../pages/v2/LabFloorPlanPage.tsx');
const suite = read('../services/suite.ts');
const resources = read('../services/resources.ts');
const adminLabs = read('../pages/admin/AdminLabsPage.tsx');
const holidayPanel = read('../pages/admin/HolidaySlaPanel.tsx');
const migration = read('../../../api/prisma/migrations/0041_lab_status_override/migration.sql');

describe('平面图上直接设置实验室状态', () => {
  it('管理员才有设置区，学生/教师只读', () => {
    expect(panel).toContain("getUser()?.role === 'admin'");
    expect(panel).toContain('{canManage ? (');
    expect(planPage).toContain("role === 'admin'");
    expect(planPage).toContain('直接设置状态');
  });

  it('四种可设置状态都在选项里，派生状态不提供写入口', () => {
    for (const s of ['open', 'closed', 'maintenance', 'upcoming']) {
      expect(panel).toContain(`value: '${s}'`);
      expect(panel).toContain(`${s}:`);
    }
    expect(panel).toContain('使用中、待审核、空闲由当天预约自动算出');
  });

  it('设置与清除都走真实 API，保存后会重新拉平面图', () => {
    expect(panel).toContain('labFloorPlanApi.setLabStatus');
    expect(panel).toContain('labFloorPlanApi.clearLabStatus');
    expect(panel).toContain('await overview.reload()');
    expect(suite).toContain('/labs/${labId}/status');
    expect(suite).toContain("method: 'DELETE'");
  });

  it('「即将使用」带备注与生效期，其余三态是长期场地属性', () => {
    expect(panel).toContain("state === 'upcoming'");
    expect(panel).toContain('预留说明');
    expect(panel).toContain('生效至');
    expect(panel).toContain("body.valid_until = until");
  });

  it('未开放 / 维护中的场地会提示预留不会覆盖硬状态，避免「点了没反应」', () => {
    expect(panel).toContain("state === 'upcoming' && cell.open_status !== 'open'");
    expect(panel).toContain('属于场地硬状态');
    expect(panel).toContain('请先把状态设为「开放预约」');
  });

  it('迁移表带生效期与「一间实验室一条有效标记」的唯一索引', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS v2_lab_status_overrides');
    expect(migration).toContain('v2_lab_status_overrides_live_key');
    expect(migration).toContain('valid_until');
  });
});

describe('维护中 / 即将使用的设置入口补齐', () => {
  it('实验室与节次页开放列是三态下拉，不再只有开放/关闭两态按钮', () => {
    expect(adminLabs).toContain("{ value: 'maintenance', label: '维护中' }");
    expect(adminLabs).toContain("{ value: 'closed', label: '未开放' }");
    expect(adminLabs).not.toContain("'关闭开放'");
  });

  it('批量操作补了「批量维护」', () => {
    expect(adminLabs).toContain("{ key: 'maintenance', label: '批量维护' }");
    expect(adminLabs).toContain("'open' | 'close' | 'maintenance' | 'delete'");
  });

  it('页面说明了「即将使用」要去平面图设临时预留', () => {
    expect(adminLabs).toContain('「即将使用」是带生效期的临时预留标记');
  });
});

describe('节假日 SLA 跳过做成了完整功能', () => {
  it('假期区从只读列表换成独立管理面板', () => {
    expect(adminLabs).toContain('<HolidaySlaPanel />');
    expect(adminLabs).not.toContain('holidays.map((h)');
  });

  it('假期 API 补齐改、删、批量、预览、重算', () => {
    for (const fn of ['patch:', 'remove:', 'bulk:', 'slaPreview:', 'resyncSla:']) {
      expect(resources).toContain(fn);
    }
    expect(resources).toContain("'/holidays/bulk'");
    expect(resources).toContain("'/holidays/resync-sla'");
  });

  it('管理面板具备增删改、批量录入、跳过效果预览、手动重算', () => {
    for (const fn of [
      'holidaysApi.create', 'holidaysApi.patch', 'holidaysApi.remove',
      'holidaysApi.bulk', 'holidaysApi.slaPreview', 'holidaysApi.resyncSla',
    ]) {
      expect(holidayPanel).toContain(fn);
    }
    expect(holidayPanel).toContain('跳过效果预览');
    expect(holidayPanel).toContain('批量录入');
    expect(holidayPanel).toContain('重算在途申请');
  });

  it('面板把「2 个工作日 + 跳过周末与假期」的规则讲清楚', () => {
    expect(holidayPanel).toContain('2 个工作日');
    expect(holidayPanel).toContain('周末与下面登记的假期都不计入');
  });
});
