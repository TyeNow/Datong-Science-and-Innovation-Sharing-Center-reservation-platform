/**
 * V2.4.32 · 平面图点击格子直接设置实验室状态
 *
 * 背景：占用平面图从成长工作台拆成独立页之后，管理员还得跳回
 * 「实验室与节次」翻表格才能改开放状态；而且图例里的「即将使用」「维护中」
 * 都没有对应设置入口 —— maintenance 字段有、界面没，upcoming 干脆只是派生值。
 *
 * 本测试锁住两条设计底线：
 *  1. 场地状态（open/closed/maintenance）只有一份真相，写 labs.open_status，
 *     这样 isBookable() 会立刻拦住新预约，不需要另写一套校验；
 *  2. 「使用中 / 待审核 / 空闲」永远由预约派生，手工标记不能盖掉
 *     「此刻真的有人在用」这个事实，否则图上状态和预约记录会互相矛盾。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { LabFloorPlanService } from '../../src/modules/v2/lab-floor-plan.service';

const API_ROOT = join(__dirname, '..', '..');
const WEB_ROOT = join(API_ROOT, '..', 'web');
const read = (p: string) => readFileSync(p, 'utf8');
const apiSrc = (p: string) => read(join(API_ROOT, 'src', p));
const webSrc = (p: string) => read(join(WEB_ROOT, 'src', p));

const serviceSrc = apiSrc('modules/v2/lab-floor-plan.service.ts');
const controllerSrc = apiSrc('modules/v2/lab-floor-plan.controller.ts');
const migrationSrc = read(
  join(API_ROOT, 'prisma', 'migrations', '0041_lab_status_override', 'migration.sql'),
);
const panelSrc = webSrc('pages/v2/hub/LabFloorPlanPanel.tsx');
const pageSrc = webSrc('pages/v2/LabFloorPlanPage.tsx');
const suiteSrc = webSrc('services/suite.ts');
const adminLabsSrc = webSrc('pages/admin/AdminLabsPage.tsx');

const LAB_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN = { id: '00000000-0000-4000-8000-000000000001', name: '管理员', role: 'admin' } as never;
const TEACHER = { id: '00000000-0000-4000-8000-000000000002', name: '老师', role: 'teacher' } as never;
const STUDENT = { id: '00000000-0000-4000-8000-000000000003', name: '学生', role: 'student' } as never;

const LAB = {
  id: LAB_ID,
  name: '物理实验室一',
  room_code: '101',
  building: '实验楼A',
  open_status: 'open',
  capacity: 40,
};

type SqlLike = { sql?: string; values?: unknown[]; text?: string };
const sqlText = (q: unknown): string => String((q as SqlLike)?.sql ?? (q as SqlLike)?.text ?? q);

/** 只实现 service 用到的 raw SQL 入口；按 SQL 内容分派返回，便于测状态优先级。 */
function fakePrisma(opts: {
  overrides?: Record<string, unknown>[];
  bookings?: Record<string, unknown>[];
  labs?: Record<string, unknown>[];
}) {
  const querySqls: string[] = [];
  const execSqls: string[] = [];
  const prisma = {
    $queryRaw: async (q: unknown) => {
      const s = sqlText(q);
      querySqls.push(s);
      // 线上这条 SQL 是 `l.id::text AS lab_id`，夹具要把 id 映射过去，
      // 否则 occMap 的 key 是空串，格子永远显示 idle。
      if (s.includes('LEFT JOIN reservations')) {
        return (opts.bookings ?? [{ ...LAB, reservation_id: null }]).map((r) => ({
          ...r,
          lab_id: r.lab_id ?? r.id,
        }));
      }
      if (s.includes('FROM v2_lab_status_overrides')) return opts.overrides ?? [];
      if (s.includes('FROM v2_lab_floor_plans')) return [];
      if (s.includes('FROM v2_lab_floor_cells')) return [];
      if (s.includes('FROM labs')) return opts.labs ?? [LAB];
      return [];
    },
    $executeRaw: async (q: unknown) => {
      execSqls.push(sqlText(q));
      return 1;
    },
  };
  return { prisma, querySqls, execSqls };
}

describe('V2.4.32 · 平面图状态设置 · 源码契约', () => {
  it('迁移建了覆盖表，且一间实验室同时只允许一条有效标记', () => {
    expect(migrationSrc).toContain('CREATE TABLE IF NOT EXISTS v2_lab_status_overrides');
    expect(migrationSrc).toContain('v2_lab_status_overrides_live_key');
    expect(migrationSrc).toContain('WHERE cleared_at IS NULL');
    expect(migrationSrc).toContain('valid_until');
  });

  it('四个可设置状态是白名单，不含派生状态', () => {
    expect(serviceSrc).toMatch(
      /export const SETTABLE_LAB_STATES = \["open", "closed", "maintenance", "upcoming"\]/,
    );
    expect(serviceSrc).not.toMatch(/SETTABLE_LAB_STATES = \[[^\]]*"busy"/);
  });

  it('三个状态接口都只给管理员', () => {
    const block = controllerSrc.slice(controllerSrc.indexOf('@Get("labs/:id/status")'));
    expect(block).toContain('@Roles("admin")');
    expect(block.match(/@Roles\("admin"\)/g)).toHaveLength(3);
    expect(block).toContain('@Post("labs/:id/status")');
    expect(block).toContain('@Delete("labs/:id/status")');
  });

  it('临时标记按查询日期判定，且不会盖掉「使用中」', () => {
    expect(serviceSrc).toContain('valid_from <= ${date}::date');
    expect(serviceSrc).toContain('(valid_until IS NULL OR valid_until >= ${date}::date)');
    expect(serviceSrc).toContain('state !== "busy"');
    expect(serviceSrc).toContain('state !== "maintenance"');
  });

  it('前端平面图有管理员专属设置区与四态选项', () => {
    expect(panelSrc).toContain("getUser()?.role === 'admin'");
    expect(panelSrc).toContain('labFloorPlanApi.setLabStatus');
    expect(panelSrc).toContain('labFloorPlanApi.clearLabStatus');
    for (const s of ['open', 'closed', 'maintenance', 'upcoming']) {
      expect(panelSrc).toContain(`value: '${s}'`);
    }
    expect(suiteSrc).toContain("setLabStatus: (labId: string");
    expect(pageSrc).toContain('直接设置状态');
  });

  it('实验室与节次页补齐三态下拉与批量维护，不再只有开放/关闭两态按钮', () => {
    expect(adminLabsSrc).toContain("{ value: 'maintenance', label: '维护中' }");
    expect(adminLabsSrc).toContain("{ key: 'maintenance', label: '批量维护' }");
    expect(adminLabsSrc).not.toContain("'关闭开放'");
  });
});

describe('V2.4.32 · 状态判定优先级', () => {
  it('开放且无预约 → 空闲，来源是预约派生', async () => {
    const { prisma } = fakePrisma({});
    const out = await new LabFloorPlanService(prisma as never).listPlans(ADMIN, {});
    const cell = (out.items[0].cells as Record<string, unknown>[])[0];
    expect(cell.state).toBe('idle');
    expect(cell.state_source).toBe('booking');
    expect(cell.manual_state).toBeNull();
  });

  it('维护中 / 未开放是场地硬事实，优先于任何预约', async () => {
    const { prisma } = fakePrisma({
      labs: [{ ...LAB, open_status: 'maintenance' }],
      bookings: [{ ...LAB, open_status: 'maintenance', reservation_id: null }],
    });
    const out = await new LabFloorPlanService(prisma as never).listPlans(ADMIN, {});
    const cell = (out.items[0].cells as Record<string, unknown>[])[0];
    expect(cell.state).toBe('maintenance');
    expect(cell.state_source).toBe('lab');
  });

  it('有效的「即将使用」预留会覆盖空闲，并带出备注与设置人', async () => {
    const { prisma } = fakePrisma({
      overrides: [{
        lab_id: LAB_ID,
        state: 'upcoming',
        note: '初三(2)班下午来做电路实验',
        valid_from: '2026-11-13',
        valid_until: '2026-11-20',
        set_by_name: '管理员',
      }],
    });
    const out = await new LabFloorPlanService(prisma as never).listPlans(ADMIN, { date: '2026-11-13' });
    const cell = (out.items[0].cells as Record<string, unknown>[])[0];
    expect(cell.state).toBe('upcoming');
    expect(cell.state_source).toBe('override');
    expect(cell.status_note).toBe('初三(2)班下午来做电路实验');
    expect(cell.status_set_by).toBe('管理员');
  });

  it('学生端看不到当前使用人，也看不到设置人', async () => {
    const { prisma } = fakePrisma({
      overrides: [{ lab_id: LAB_ID, state: 'upcoming', note: '预留', set_by_name: '管理员' }],
      bookings: [{
        ...LAB,
        reservation_id: '22222222-2222-4222-8222-222222222222',
        status: 'approved',
        starts_at: new Date(Date.now() - 3600_000).toISOString(),
        ends_at: new Date(Date.now() + 3600_000).toISOString(),
        user_name: '张三',
        period_names: '第3节',
      }],
    });
    const out = await new LabFloorPlanService(prisma as never).listPlans(STUDENT, {});
    const cell = (out.items[0].cells as Record<string, unknown>[])[0];
    expect(cell.current_user).toBeNull();
    expect(cell.next_user).toBeNull();
    expect(cell.status_set_by).toBeNull();
  });

  it('此刻有人在用，管理员的预留也不能把它抹成「即将使用」', async () => {
    const { prisma } = fakePrisma({
      overrides: [{ lab_id: LAB_ID, state: 'upcoming', note: '预留' }],
      bookings: [{
        ...LAB,
        reservation_id: '22222222-2222-4222-8222-222222222222',
        status: 'approved',
        starts_at: new Date(Date.now() - 3600_000).toISOString(),
        ends_at: new Date(Date.now() + 3600_000).toISOString(),
        user_name: '张三',
      }],
    });
    const out = await new LabFloorPlanService(prisma as never).listPlans(ADMIN, {});
    expect((out.items[0].cells as Record<string, unknown>[])[0].state).toBe('busy');
  });
});

describe('V2.4.32 · 设置接口行为', () => {
  const base = () => fakePrisma({});

  it('只有管理员能设置', async () => {
    const { prisma } = base();
    const svc = new LabFloorPlanService(prisma as never);
    await expect(svc.setLabStatus(STUDENT, LAB_ID, { state: 'closed' })).rejects.toThrow('只有管理员');
    await expect(svc.setLabStatus(TEACHER, LAB_ID, { state: 'closed' })).rejects.toThrow('只有管理员');
  });

  it('维护中直接写 labs.open_status，不写覆盖表', async () => {
    const { prisma, execSqls } = base();
    const r = await new LabFloorPlanService(prisma as never).setLabStatus(ADMIN, LAB_ID, { state: 'maintenance' });
    expect(r.mode).toBe('permanent');
    expect(r.open_status).toBe('maintenance');
    expect(execSqls.join('\n')).toContain('UPDATE labs SET open_status');
    expect(execSqls.join('\n')).toContain('"LabOpenStatus"');
    expect(execSqls.join('\n')).not.toContain('INSERT INTO v2_lab_status_overrides');
  });

  it('「即将使用」只写带生效期的覆盖表，不改场地开放状态', async () => {
    const { prisma, execSqls } = base();
    const r = await new LabFloorPlanService(prisma as never).setLabStatus(ADMIN, LAB_ID, {
      state: 'upcoming',
      note: '下午有外校参观',
      valid_until: '2099-12-31',
    });
    expect(r.mode).toBe('temporary');
    expect(r.valid_until).toBe('2099-12-31');
    const sql = execSqls.join('\n');
    expect(sql).toContain('INSERT INTO v2_lab_status_overrides');
    expect(sql).not.toContain('UPDATE labs SET open_status');
    // 每次设置先让旧标记失效，保证同时只有一条有效
    expect(sql.indexOf('SET cleared_at = now()')).toBeLessThan(sql.indexOf('INSERT INTO'));
  });

  it('非法状态与过期生效期会被挡下', async () => {
    const { prisma } = base();
    const svc = new LabFloorPlanService(prisma as never);
    await expect(svc.setLabStatus(ADMIN, LAB_ID, { state: 'busy' })).rejects.toThrow('不支持的实验室状态');
    await expect(
      svc.setLabStatus(ADMIN, LAB_ID, { state: 'upcoming', valid_until: '2020-01-01' }),
    ).rejects.toThrow('生效期不能早于今天');
    await expect(
      svc.setLabStatus(ADMIN, LAB_ID, { state: 'upcoming', valid_until: '昨天' }),
    ).rejects.toThrow('生效期格式');
  });

  it('清除临时标记只清覆盖表，不动长期场地状态', async () => {
    const { prisma, execSqls } = base();
    const r = await new LabFloorPlanService(prisma as never).clearLabStatus(ADMIN, LAB_ID);
    expect(r.ok).toBe(true);
    const sql = execSqls.join('\n');
    expect(sql).toContain('UPDATE v2_lab_status_overrides SET cleared_at');
    expect(sql).not.toContain('UPDATE labs SET open_status');
  });
});
