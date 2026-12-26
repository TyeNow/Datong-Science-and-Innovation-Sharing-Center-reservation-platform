/**
 * V2.4 · 实验室实时占用平面图 契约测试
 *
 * 锁住七件事：
 *  1. 平面图路由挂上了，且读写权限分开（读所有人，写限教师/管理员）；
 *  2. 三张表建齐：楼层面板 / 格子 / 占用快照；
 *  3. 占用状态是受控枚举六项，且判定顺序固定（维护 > 未开放 > 使用中 > ...）；
 *  4. 学生视角看不到「谁在用」，只看到状态；
 *  5. 颜色只反映状态，不折算成分数、不排名次；
 *  6. 没有底图时按门牌号自动排布，不让老师面对空白页；
 *  7. 底图里的实验室必须属于本层，不能把 3 楼的房间摆进 4 楼。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');

const service = read('src', 'modules', 'v2', 'lab-floor-plan.service.ts');
const controller = read('src', 'modules', 'v2', 'lab-floor-plan.controller.ts');
const migration = read('prisma', 'migrations', '0038_lab_floor_plan', 'migration.sql');
const schema = read('prisma', 'schema.prisma');
const panel = read('..', '..', 'apps', 'web', 'src', 'pages', 'v2', 'hub', 'LabFloorPlanPanel.tsx');
const suite = read('..', '..', 'apps', 'web', 'src', 'services', 'suite.ts');
const css = read('..', '..', 'apps', 'web', 'src', 'styles', 'app.css');
const hub = read('..', '..', 'apps', 'web', 'src', 'pages', 'v2', 'V2HubPage.tsx');
const guide = read('..', '..', 'apps', 'web', 'src', 'pages', 'v2', 'guide.ts');
const app = read('..', '..', 'apps', 'web', 'src', 'app.tsx');
const floorPage = read('..', '..', 'apps', 'web', 'src', 'pages', 'v2', 'LabFloorPlanPage.tsx');

describe('实验室实时占用平面图 · 路由与数据表', () => {
  it('路由挂上了', () => {
    expect(controller).toContain('@Controller("v2-ext/lab-floor-plan")');
    expect(controller).toContain('@Get("plans")');
    expect(controller).toContain('@Post("plans")');
    expect(controller).toContain('@Delete("plans/:id")');
    expect(controller).toContain('@Post("snapshot")');
    expect(controller).toContain('@Get("history")');
  });

  it('三张表建齐', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS v2_lab_floor_plans');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS v2_lab_floor_cells');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS v2_lab_occupancy_snapshots');
  });

  it('Prisma 模型同步了', () => {
    expect(schema).toContain('model V2LabFloorPlan');
    expect(schema).toContain('model V2LabFloorCell');
    expect(schema).toContain('model V2LabOccupancySnapshot');
  });

  it('格子表的软删唯一索引存在（否则重摆格子会撞唯一约束）', () => {
    expect(migration).toContain('v2_lab_floor_cells_plan_lab_key');
  });
});

describe('实验室实时占用平面图 · 占用状态', () => {
  it('状态是受控的六项', () => {
    for (const key of ['busy', 'upcoming', 'pending', 'idle', 'closed', 'maintenance']) {
      expect(service).toContain(`"${key}"`);
    }
  });

  it('维护与未开放优先于任何预约', () => {
    // 判定顺序：先看场地状态，再看预约
    const idxMaint = service.indexOf('openStatus === "maintenance"');
    const idxOpen = service.indexOf('openStatus !== "open"');
    const idxBook = service.indexOf('for (const b of bookings)');
    expect(idxMaint).toBeGreaterThan(-1);
    expect(idxOpen).toBeGreaterThan(idxMaint);
    expect(idxBook).toBeGreaterThan(idxOpen);
  });

  it('使用中与即将使用都看已批准的预约', () => {
    expect(service).toContain('st === "approved" || st === "completed"');
    expect(service).toContain('now >= starts && now < ends');
  });

  it('学生看不到具体是谁在用', () => {
    expect(service).toContain('const showNames = actor.role !== "student"');
    expect(service).toContain('current_user: occ && showNames');
  });

  it('自动排布也裁剪人名（不能只裁已保存底图）', () => {
    // 曾经 autoLayout 自己拼了一份格子、漏了 showNames，
    // 学生从没建底图的楼层照样能读到「下一场是谁」。
    // toCell 4 个字段 + autoLayout 4 个字段，至少要有 8 处受控。
    const hits = service.match(/occ && showNames/g) ?? [];
    expect(hits.length).toBeGreaterThanOrEqual(8);
    expect(service).toContain('this.autoLayout(list, 4, occMap, showNames)');
    expect(service).toContain('private toCell(c: Row, occMap: Map<string, Row>, showNames: boolean)');
  });

  it('快照历史接口对学生也裁剪人名', () => {
    // 学生能直接 GET history，不能让 detail 里的人名从回看里绕出来
    expect(service).toContain('detail: showNames ? (r.detail ?? {}) : {}');
  });

  it('学生不能改底图', () => {
    expect(service).toContain('学生不能修改平面图底图');
  });
});

describe('实验室实时占用平面图 · 底图与自动排布', () => {
  it('没有底图时按门牌号自动排', () => {
    expect(service).toContain('auto_layout');
    expect(service).toContain('autoLayout');
  });

  it('不允许把别的楼层的实验室摆进来', () => {
    expect(service).toContain('不属于本层，无法放进');
  });

  it('同一间实验室不能出现两次', () => {
    expect(service).toContain('同一间实验室不能出现两次');
  });
});

describe('实验室实时占用平面图 · 前端', () => {
  it('API 层挂上了', () => {
    expect(suite).toContain('labFloorPlanApi');
    expect(suite).toContain("/v2-ext/lab-floor-plan");
  });

  it('面板画格子并按状态着色', () => {
    expect(panel).toContain('lfp-grid');
    expect(panel).toContain('lfp-cell');
    for (const state of ['busy', 'upcoming', 'pending', 'idle', 'closed', 'maintenance']) {
      expect(css).toContain(`.lfp-cell--${state}`);
    }
  });

  it('明确写了不折算分数、不排名次', () => {
    expect(panel).toContain('不折算成分数');
    expect(panel).toContain('不排名次');
  });

  it('点格子能看详情', () => {
    expect(panel).toContain('onPick');
    expect(panel).toContain('现在使用');
  });

  it('V2.4.30：平面图拆成独立页面，学生仍可看但没有快照回看', () => {
    // 演变：最初挂在 SUPPORT_TABS，normalizeTab 会把学生强制打回 overview，
    // 后端做的人名裁剪等于白做；后来挪到记录线并进基础视图。
    // 但它是「实验室此刻的资源现状」，不是任何一位学生的成长证据，
    // V2.4.30 起改为侧边栏独立页面，成长工作台里不再保留页签。
    const record = (hub.match(/const RECORD_TABS = \[([^\]]+)\]/) ?? [])[1] ?? '';
    const support = (hub.match(/const SUPPORT_TABS = \[([^\]]+)\]/) ?? [])[1] ?? '';
    expect(record).not.toContain("'floorplan'");
    expect(support).not.toContain("'floorplan'");
    expect(guide).not.toMatch(/export const BASIC_TABS = \[[^\]]*'floorplan'/s);
    // 收藏夹 / 历史验收脚本里的老链接不能 404
    expect(hub).toContain("tabParam === 'floorplan'");
    expect(hub).toContain('/lab-floor-plan');
    expect(app).toContain('path="lab-floor-plan"');
    // 独立页面复用原面板，快照回看依旧只给教师与管理员
    expect(floorPage).toContain('<LabFloorPlanPanel');
    expect(floorPage).toContain('<LabFloorPlanHistoryPanel');
    expect(floorPage).toContain("role !== 'student'");
  });
});
