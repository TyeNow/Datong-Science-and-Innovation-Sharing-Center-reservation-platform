/**
 * V2.4.30 · 后台清理体验四项改动的契约测试
 *
 * 背景：用户在后台清测试数据时发现三件事不顺手——
 *  1. 意见反馈里已回复 / 已关闭的记录删不掉；
 *  2. 学生申请只有待审状态有操作按钮，驳回后想删只能走批量勾选；
 *  3. 占用平面图与班级画像被塞在成长工作台里，但它们是资源现状 / 群体分布，
 *     不是某个学生的成长证据。
 *
 * 本测试锁住：
 *  - 回收站规则放宽后依然「仅管理员、软删、快照、审计、可恢复」；
 *  - 预约「已通过禁删」不动，学生草稿限制不动；
 *  - 两个面板拆成独立页面，旧 ?tab= 链接自动跳转；
 *  - 三个后台 / 工作台页面都真的有单条删除入口。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { RecycleBinService } from '../../src/modules/recycle-bin/recycle-bin.service';

const API_ROOT = join(__dirname, '..', '..');
const WEB_ROOT = join(API_ROOT, '..', 'web');
const SERVICE = join(API_ROOT, 'src', 'modules', 'recycle-bin', 'recycle-bin.service.ts');

const read = (p: string) => readFileSync(p, 'utf8');
const web = (p: string) => read(join(WEB_ROOT, 'src', p));

const svcSrc = read(SERVICE);
const appSrc = web('app.tsx');
const shellSrc = web('components/AppShell.tsx');
const hubSrc = web('pages/v2/V2HubPage.tsx');
const guideSrc = web('pages/v2/guide.ts');
const fbSrc = web('pages/admin/AdminFeedbackPage.tsx');
const reqSrc = web('pages/admin/AdminRequestsPage.tsx');
const familySrc = web('pages/v2/hub/FamilyPanel.tsx');

/** 极简 fake：只实现 batchDelete 用到的两个 Prisma 入口。 */
function fakePrisma(row: Record<string, unknown>) {
  const sqls: string[] = [];
  const tx = {
    $executeRaw: async (q: unknown) => {
      const obj = q as { sql?: string; values?: unknown[] };
      // 连参数值一起记下来，才能验到「整行快照里确实留了 during 这类特殊列」
      sqls.push(`${String(obj.sql ?? q)} :: ${JSON.stringify(obj.values ?? [])}`);
      return 1;
    },
  };
  const prisma = {
    // 线上由 PG 的 row_to_json(t)::text 返回一整行 JSON 文本，而不是裸行对象
    $queryRaw: async () => [{ payload: JSON.stringify(row) }],
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { prisma, sqls };
}

const ADMIN = { id: '00000000-0000-0000-0000-000000000001', name: '管理员', role: 'admin' };
const STUDENT = { id: '00000000-0000-0000-0000-000000000002', name: '学生', role: 'student' };

describe('V2.4.30 · 回收站删除规则', () => {
  it('取消了「已回复 / 已关闭反馈禁删」的状态黑名单', () => {
    expect(svcSrc).not.toContain('FEEDBACK_DONE');
    expect(svcSrc).not.toContain('已回复或已关闭的反馈不能删除');
  });

  it('自主实验申请不再受「已审核通过禁删」限制', () => {
    const block = svcSrc.match(/const APPROVED_BLOCK[\s\S]{0,260}?\};/);
    expect(block).toBeTruthy();
    expect(block![0]).not.toContain('experiment_requests');
  });

  it('预约的「已通过禁删」仍然保留（避免抹掉排课依据）', () => {
    const block = svcSrc.match(/const APPROVED_BLOCK[\s\S]{0,260}?\};/);
    expect(block![0]).toContain("reservations: \"status = 'approved'\"");
  });

  it('意见反馈仍仅管理员可删，学生草稿限制不变', () => {
    expect(svcSrc).toMatch(/const ADMIN_ONLY[^;]*"feedback"/);
    expect(svcSrc).toContain('experiment_requests: ["pending", "withdrawn"]');
  });

  it('删除仍然是软删 + 整行快照 + 审计，而不是物理 DELETE', () => {
    expect(svcSrc).toContain('INSERT INTO v2_recycle_bin');
    expect(svcSrc).toContain('INSERT INTO v2_deletion_audit');
    expect(svcSrc).toContain('SET deleted_at = now()');
    expect(svcSrc).not.toMatch(/DELETE FROM \$\{Prisma\.raw/);
  });

  it('行为：管理员可以删一条已回复（resolved）的意见反馈', async () => {
    const { prisma, sqls } = fakePrisma({ id: 'f-1', title: '测试反馈', status: 'resolved', user_id: STUDENT.id });
    const svc = new RecycleBinService(prisma as never);
    const r = await svc.batchDelete(ADMIN as never, 'feedback', ['f-1']);
    expect(r.deleted).toBe(1);
    expect(r.skipped).toHaveLength(0);
    expect(sqls.some((s) => s.includes('v2_recycle_bin'))).toBe(true);
  });

  it('行为：管理员可以删一条已关闭（closed）的意见反馈', async () => {
    const { prisma } = fakePrisma({ id: 'f-2', title: '测试反馈', status: 'closed', user_id: STUDENT.id });
    const svc = new RecycleBinService(prisma as never);
    const r = await svc.batchDelete(ADMIN as never, 'feedback', ['f-2']);
    expect(r.deleted).toBe(1);
  });

  it('行为：管理员可以删一条已通过（approved）的自主实验申请', async () => {
    const { prisma } = fakePrisma({ id: 'e-1', title: '测试申请', status: 'approved', user_id: STUDENT.id });
    const svc = new RecycleBinService(prisma as never);
    const r = await svc.batchDelete(ADMIN as never, 'experiment_requests', ['e-1']);
    expect(r.deleted).toBe(1);
  });

  it('行为：已通过的预约依旧禁删', async () => {
    const { prisma } = fakePrisma({ id: 'r-1', title: '测试预约', status: 'approved', user_id: STUDENT.id });
    const svc = new RecycleBinService(prisma as never);
    const r = await svc.batchDelete(ADMIN as never, 'reservations', ['r-1']);
    expect(r.deleted).toBe(0);
    expect(r.skipped[0].reason).toContain('撤销审核');
  });

  it('行为：学生仍不能删意见反馈', async () => {
    const { prisma } = fakePrisma({ id: 'f-3', title: '测试反馈', status: 'pending', user_id: STUDENT.id });
    const svc = new RecycleBinService(prisma as never);
    await expect(svc.batchDelete(STUDENT as never, 'feedback', ['f-3'])).rejects.toThrow(/仅管理员/);
  });

  it('行为：学生仍只能删自己的草稿申请', async () => {
    const { prisma } = fakePrisma({ id: 'e-2', title: '测试申请', status: 'approved', user_id: STUDENT.id });
    const svc = new RecycleBinService(prisma as never);
    const r = await svc.batchDelete(STUDENT as never, 'experiment_requests', ['e-2']);
    expect(r.deleted).toBe(0);
    expect(r.skipped[0].reason).toContain('未提交');
  });

  it('行为：含 tstzrange 列的预约也能删，整行快照仍留痕', async () => {
    // reservations.during 是 tstzrange，Prisma $queryRaw 的 SELECT * 会抛
    // "Failed to deserialize column"，线上表现是预约永远删不掉。
    const row = {
      id: 'r-2', status: 'cancelled', user_id: STUDENT.id,
      during: '["2026-01-01 08:00:00+08","2026-01-01 09:00:00+08")',
    };
    const { prisma, sqls } = fakePrisma(row);
    const svc = new RecycleBinService(prisma as never);
    const r = await svc.batchDelete(ADMIN as never, 'reservations', ['r-2']);
    expect(r.deleted).toBe(1);
    expect(sqls.some((s) => s.includes('during'))).toBe(true);
  });

  it('源码用 row_to_json 取快照，不再让驱动直接反序列化裸行', () => {
    expect(svcSrc).toContain('row_to_json(t)::text AS payload');
    expect(svcSrc).toContain('JSON.parse(String(rawPayload))');
  });
});

describe('V2.4.30 · 占用平面图与班级画像拆出成长工作台', () => {
  it('工作台记录线不再有 floorplan，支撑线不再有 classportrait', () => {
    // V2.4.35：tab 分组常量从 V2HubPage 上移到纯数据模块 guide.ts（单一来源）。
    // 注意 V2HubPage 仍要保留 'floorplan' / 'classportrait' 字样做旧链接跳转兼容
    // （下面「旧 ?tab= 链接自动跳到独立页面」会断言它存在），
    // 所以这里只能约束「常量定义体」，不能对整个源码做字符串禁用。
    const recordBody = guideSrc.match(/export const RECORD_TABS = \[([\s\S]*?)\];/)?.[1] ?? '';
    const supportBody = guideSrc.match(/export const SUPPORT_TABS = \[([\s\S]*?)\];/)?.[1] ?? '';
    expect(recordBody).toContain("'overview'");
    expect(supportBody).toContain("'consent'");
    expect(recordBody).not.toContain("'floorplan'");
    expect(supportBody).not.toContain("'classportrait'");
    // 工作台不再自己维护分组常量，只从 guide.ts 导入，避免口径漂移。
    expect(hubSrc).toContain("from './guide'");
    expect(hubSrc).not.toContain('const RECORD_TABS');
    expect(hubSrc).not.toContain('const SUPPORT_TABS');
    expect(hubSrc).not.toContain('const ALL_TABS');
  });

  it('工作台移除占用平面图；班级画像按后续进阶视图需求仅对教职工开放', () => {
    // floorplan 保持独立页；classportrait 后来按进阶视图需求回归支撑线直达页签，
    // 但必须保留教职工角色门槛，学生不可见。
    expect(hubSrc).not.toContain("value: 'floorplan'");
    expect(hubSrc).not.toContain('<LabFloorPlanPanel');
    expect(hubSrc).toContain("value: 'classportrait'");
    expect(hubSrc).toContain("tab === 'classportrait' && role !== 'student'");
    expect(hubSrc).toContain('<ClassPortraitPanel mode="staff" />');
  });

  it('基础视图与教程面板清单不再含 floorplan', () => {
    // V2.4.35：BASIC_TABS 改为从 PANEL_GUIDES 的 level 派生，不再手写数组。
    // 语义仍是「基础视图与面板清单里都没有 floorplan」。
    expect(guideSrc).toContain("Object.values(PANEL_GUIDES)");
    expect(guideSrc).toContain(".filter((p) => p.level === 'basic')");
    expect(guideSrc).not.toContain("'floorplan'");
    expect(guideSrc).not.toMatch(/^ {2}floorplan: \{/m);
  });

  it('旧 ?tab= 链接按现行规则跳转或直达面板', () => {
    expect(hubSrc).toContain("tabParam === 'floorplan'");
    expect(hubSrc).toContain("tabParam === 'classportrait'");
    expect(hubSrc).toContain('<Navigate');
    expect(hubSrc).toContain('/lab-floor-plan');
    // classportrait 留在工作台进阶视图内直接渲染，不再强制 Navigate 到 /class-portrait
    expect(hubSrc).not.toContain('${basePath}/class-portrait');
  });

  it('两个独立页面复用原面板组件，没有复制一套实现', () => {
    expect(web('pages/v2/LabFloorPlanPage.tsx')).toContain('<LabFloorPlanPanel');
    expect(web('pages/v2/LabFloorPlanPage.tsx')).toContain('<LabFloorPlanHistoryPanel');
    expect(web('pages/v2/ClassPortraitPage.tsx')).toContain('<ClassPortraitPanel');
  });

  it('管理员 / 教师 / 学生三端都注册了独立路由', () => {
    expect(appSrc).toContain('path="lab-floor-plan"');
    expect(appSrc).toContain('path="class-portrait"');
    expect(appSrc.match(/path="lab-floor-plan"/g)).toHaveLength(3);
    // V2.6.5：学生端也开放了班级画像（只看自己班，逐人明细隐藏）
    expect(appSrc.match(/path="class-portrait"/g)).toHaveLength(3);
  });

  it('学生端的班级画像走学生视角', () => {
    const studentBlock = appSrc.slice(appSrc.indexOf('path="/student"'));
    expect(studentBlock).toContain('path="class-portrait"');
    // 必须显式传 mode="student"，否则会渲染成教师视角
    expect(studentBlock).toContain('<ClassPortraitPage mode="student" />');
  });

  it('三套侧边栏菜单都有对应入口', () => {
    expect(shellSrc).toContain("'/admin/lab-floor-plan'");
    expect(shellSrc).toContain("'/admin/class-portrait'");
    expect(shellSrc).toContain("'/teacher/lab-floor-plan'");
    expect(shellSrc).toContain("'/teacher/class-portrait'");
    expect(shellSrc).toContain("'/student/lab-floor-plan'");
    expect(shellSrc).toContain("'/student/class-portrait'");
  });
});

describe('V2.4.30 · 后台删除入口', () => {
  it('意见反馈页有单条删除函数与按钮', () => {
    expect(fbSrc).toContain('async function removeOne');
    expect(fbSrc).toContain("batchDeleteRecords('feedback', [it.id])");
    expect(fbSrc).toContain('删除记录');
    expect(fbSrc).toContain('任意状态的反馈都可删除');
  });

  it('意见反馈的勾选框不再按状态禁用', () => {
    expect(fbSrc).not.toContain("disabled={it.status === 'resolved'");
  });

  it('学生申请页有单条删除函数与按钮', () => {
    expect(reqSrc).toContain('async function removeOne');
    expect(reqSrc).toContain("batchDeleteRecords('experiment_requests', [r.id])");
    expect(reqSrc).toContain('删除记录');
    expect(reqSrc).toContain('statusFilter');
  });

  it('学生申请的操作列不再只对 pending 渲染', () => {
    expect(reqSrc).not.toContain("r.status === 'pending' ? (\n                  <Space>");
    expect(reqSrc).toContain("r.status === 'pending' ? (\n                      <>");
  });

  it('驳回仍然保留且带失败提示', () => {
    expect(reqSrc).toContain('requestsApi.reject');
    expect(reqSrc).toContain('<RejectDrawer');
    expect(reqSrc).toContain('驳回失败');
  });

  it('家长回执列表补上了逐条删除入口', () => {
    expect(familySrc).toContain('async function removeFeedback');
    expect(familySrc).toContain('parentFeedbackApi.removeFeedback(id)');
    expect(familySrc).toContain('删除这条家长回执');
  });
});
