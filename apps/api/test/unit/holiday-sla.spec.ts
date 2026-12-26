/**
 * V2.4.32 · 节假日 SLA 跳过
 *
 * 背景：后端早就有 addWorkdays() 和假期 CRUD，可后台只有一个 <ul> 列表，
 * 管理员连加一天假期的入口都没有；更关键的是补录假期不会回头改在途申请的
 * dueAt，于是「假期里被判逾期」照常发生，功能等于没生效。
 *
 * 本测试锁住：
 *  - 工作日计算跳过周末与登记假期，并给出可解释的跳过明细；
 *  - 反复重算幂等（基准是提交时间 createdAt，不是当前时间）；
 *  - 假期增/改/删/批量录入后都自动顺延在途申请并撤销误报逾期；
 *  - sla_scan 每轮先自愈，后台管理界面四件事齐备。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { addWorkdays, SLA_WORKDAYS, workdayBreakdown } from '../../src/common/utils/workdays';
import { HolidaysService } from '../../src/modules/holidays/holidays.service';

const API_ROOT = join(__dirname, '..', '..');
const WEB_ROOT = join(API_ROOT, '..', 'web');
const read = (p: string) => readFileSync(p, 'utf8');
const apiSrc = (p: string) => read(join(API_ROOT, 'src', p));
const webSrc = (p: string) => read(join(WEB_ROOT, 'src', p));

const holidaysSvc = apiSrc('modules/holidays/holidays.service.ts');
const holidaysCtrl = apiSrc('modules/holidays/holidays.controller.ts');
const reconcileSrc = apiSrc('modules/reconcile/reconcile.service.ts');
const reconcileMod = apiSrc('modules/reconcile/reconcile.module.ts');
const requestSvc = apiSrc('modules/experiment-requests/experiment-requests.service.ts');
const adminLabs = webSrc('pages/admin/AdminLabsPage.tsx');
const holidayPanel = webSrc('pages/admin/HolidaySlaPanel.tsx');
const resources = webSrc('services/resources.ts');

// 2026-11-13 是周五，后面依次是周六、周日、周一(11-16)、周二(11-17)
const FRIDAY = new Date('2026-11-13T02:00:00Z'); // 北京时间周五 10:00

describe('V2.4.32 · 工作日计算', () => {
  it('审批时限统一用 SLA_WORKDAYS 常量，不各写一份数字', () => {
    expect(SLA_WORKDAYS).toBe(2);
    expect(requestSvc).toContain('addWorkdays(new Date(), SLA_WORKDAYS, holidays)');
    expect(holidaysSvc).toContain('addWorkdays(row.createdAt, SLA_WORKDAYS, holidays)');
  });

  it('周五提交 → 跳过周末 → 下周二到期', () => {
    const r = workdayBreakdown(FRIDAY, SLA_WORKDAYS, []);
    expect(r.dueDate).toBe('2026-11-17');
    expect(r.skipped).toEqual([
      { date: '2026-11-14', reason: 'weekend' },
      { date: '2026-11-15', reason: 'weekend' },
    ]);
  });

  it('中间的周一登记成假期 → 顺延到周三，且明细标明是 holiday', () => {
    const r = workdayBreakdown(FRIDAY, SLA_WORKDAYS, ['2026-11-16']);
    expect(r.dueDate).toBe('2026-11-18');
    expect(r.skipped.filter((s) => s.reason === 'holiday')).toEqual([
      { date: '2026-11-16', reason: 'holiday' },
    ]);
    expect(r.skipped.filter((s) => s.reason === 'weekend')).toHaveLength(2);
  });

  it('addWorkdays 与预览共用同一份计算，且反复调用结果不变', () => {
    const a = addWorkdays(FRIDAY, SLA_WORKDAYS, ['2026-11-16']);
    const b = addWorkdays(FRIDAY, SLA_WORKDAYS, ['2026-11-16']);
    expect(a.toISOString()).toBe(b.toISOString());
    expect(a.toISOString()).toBe(
      workdayBreakdown(FRIDAY, SLA_WORKDAYS, ['2026-11-16']).dueAt.toISOString(),
    );
  });

  it('未来全被登记成假期也不会死循环', () => {
    const all = Array.from({ length: 420 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 10, 14 + i));
      return d.toISOString().slice(0, 10);
    });
    const r = workdayBreakdown(FRIDAY, SLA_WORKDAYS, all);
    expect(typeof r.dueDate).toBe('string');
    expect(r.skipped.length).toBeLessThanOrEqual(400);
  });
});

/** 只实现 resyncPendingDue / holidayDates 用到的入口。 */
function fakePrisma(pending: Array<{
  id: string;
  createdAt: Date;
  dueAt: Date;
  slaOverdue: boolean;
}>) {
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  let holidays: { date: Date; name: string }[] = [];
  const prisma = {
    schoolHoliday: {
      findMany: async () => holidays,
      findFirst: async () => null,
      create: async () => ({}),
      update: async () => ({}),
      deleteMany: async () => ({}),
      count: async () => 0,
    },
    experimentRequest: {
      findMany: async () => pending,
      update: async (arg: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push({ id: arg.where.id, data: arg.data });
        return {};
      },
    },
  };
  return {
    prisma,
    updates,
    setHolidays: (h: { date: Date; name: string }[]) => {
      holidays = h;
    },
  };
}

describe('V2.4.32 · 假期变更后顺延在途申请', () => {
  const createdAt = FRIDAY;

  it('补录假期会把截止日往后推，并撤销被误标的逾期', async () => {
    const { prisma, updates, setHolidays } = fakePrisma([
      { id: 'r1', createdAt, dueAt: new Date('2026-11-17T15:59:59Z'), slaOverdue: false },
      { id: 'r2', createdAt, dueAt: new Date('2026-11-17T15:59:59Z'), slaOverdue: true },
    ]);
    setHolidays([{ date: new Date('2026-11-16T00:00:00Z'), name: '校庆' }]);
    const svc = new HolidaysService(prisma as never);
    // 钉住「现在」：否则用例会随日历漂移（截止日 11-18 一过就假失败）
    const r = await svc.resyncPendingDue(new Date('2026-11-15T00:00:00Z'));
    expect(r.scanned).toBe(2);
    expect(r.updated).toBe(2);
    expect(r.restored).toBe(1);
    expect(updates.find((u) => u.id === 'r2')?.data.slaOverdue).toBe(false);
    const due = updates.find((u) => u.id === 'r1')?.data.dueAt as Date;
    expect(due.toISOString().slice(0, 10)).toBe('2026-11-18');
  });

  it('幂等：基准是提交时间，反复重算不会一路往后推', async () => {
    const settled = addWorkdays(createdAt, SLA_WORKDAYS, ['2026-11-16']);
    const { prisma, updates, setHolidays } = fakePrisma([
      { id: 'r1', createdAt, dueAt: settled, slaOverdue: false },
    ]);
    setHolidays([{ date: new Date('2026-11-16T00:00:00Z'), name: '校庆' }]);
    const svc = new HolidaysService(prisma as never);
    const first = await svc.resyncPendingDue();
    const second = await svc.resyncPendingDue();
    expect(first.updated).toBe(0);
    expect(second.updated).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('slaPreview 把跳过明细暴露给后台', async () => {
    const { prisma, setHolidays } = fakePrisma([]);
    setHolidays([{ date: new Date('2026-11-16T00:00:00Z'), name: '校庆' }]);
    const out = await new HolidaysService(prisma as never).slaPreview('2026-11-13');
    expect(out.workdays).toBe(2);
    expect(out.due_date).toBe('2026-11-18');
    expect(out.skipped_weekends).toBe(2);
    expect(out.skipped_holidays).toEqual([{ date: '2026-11-16', name: '校庆' }]);
  });
});

describe('V2.4.32 · SLA 功能接线契约', () => {
  it('假期接口补齐批量录入、截止日预览、手动重算', () => {
    expect(holidaysCtrl).toContain('@Post("bulk")');
    expect(holidaysCtrl).toContain('@Get("sla-preview")');
    expect(holidaysCtrl).toContain('@Post("resync-sla")');
  });

  it('增 / 改 / 删 / 批量录入后都会自动顺延在途申请', () => {
    // now 参数可注入（测试要钉住时刻），所以匹配时不带参数
    const calls = holidaysSvc.match(/resyncPendingDue\(/g) ?? [];
    // 定义处 1 次 + create / patch / remove / bulkCreate 各 1 次
    expect(calls.length).toBeGreaterThanOrEqual(5);
  });

  it('假期列表与工作日计算都排除软删记录', () => {
    expect(holidaysSvc).toContain('deletedAt: null');
    expect(holidaysSvc).toContain('clearTombstone');
  });

  it('sla_scan 每轮先自愈，模块依赖已接上', () => {
    expect(reconcileSrc).toContain('await this.holidays.resyncPendingDue()');
    expect(reconcileMod).toContain('imports: [HolidaysModule]');
  });

  it('后台假期面板具备增删改、批量录入、预览与重算', () => {
    expect(adminLabs).toContain('<HolidaySlaPanel />');
    expect(adminLabs).not.toContain('holidays.map((h)');
    expect(holidayPanel).toContain('holidaysApi.create');
    expect(holidayPanel).toContain('holidaysApi.patch');
    expect(holidayPanel).toContain('holidaysApi.remove');
    expect(holidayPanel).toContain('holidaysApi.bulk');
    expect(holidayPanel).toContain('holidaysApi.slaPreview');
    expect(holidayPanel).toContain('holidaysApi.resyncSla');
    expect(resources).toContain("bulk: (lines: string[])");
    expect(resources).toContain("slaPreview: (from?: string)");
  });
});
