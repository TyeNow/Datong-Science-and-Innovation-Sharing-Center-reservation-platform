/**
 * V2.6.4 / V2.6.5 · 学生成果公开申请的入口与接线（前端侧契约）
 *
 * 这些守卫只回答「入口是不是真的接上了」：
 *  - 学生能不能进「我的成果」，页面是不是真的调了申请 / 撤回接口；
 *  - 老师与管理员能不能进成果页，能不能真的通过 / 驳回；
 *  - 后台成果管理页有没有「公开申请」筛选与审核操作；
 *  - **成果已经不在成长工作台里了** —— V2.6.5 起成果统一走独立成果页，
 *    旧的 ?tab=showcase 链接要跳过去，不能留在工作台里当空页签。
 *
 * 后端行为测试在 apps/api/test/unit/showcase-public-review.spec.ts。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const app = read('../app.tsx');
const shell = read('../components/AppShell.tsx');
const hub = read('../pages/v2/V2HubPage.tsx');
const guide = read('../pages/v2/guide.ts');
const mine = read('../pages/v2/hub/MyShowcasePanel.tsx');
const review = read('../pages/v2/hub/ShowcaseReviewPanel.tsx');
const reviewPage = read('../pages/v2/StudentShowcasesReviewPage.tsx');
const teacherShowcases = read('../pages/teacher/TeacherShowcasesPage.tsx');
const createModal = read('../components/ShowcaseCreateModal.tsx');
const studentPage = read('../pages/student/StudentMyShowcasesPage.tsx');
const adminPage = read('../pages/admin/AdminShowcasesPage.tsx');
const resources = read('../services/resources.ts');

describe('学生入口：我的成果', () => {
  it('学生有独立的「我的成果」页，三端路由都注册了', () => {
    expect(app).toContain('path="my-showcases"');
    expect(app).toContain('StudentMyShowcasesPage');
    expect(studentPage).toContain('MyShowcasePanel');
  });

  it('侧边栏有入口，窄屏短标签也补齐了', () => {
    expect(shell).toContain("'/student/my-showcases'");
    expect(shell).toContain("'/student/my-showcases': '我的成果'");
    // V2.6.5：成果统一走「成果」入口，不再在侧边栏摆两个近义的成果页
    expect(shell).toContain("'/teacher/showcases'");
    expect(shell).toContain("'/admin/showcases'");
  });

  it('面板真的调了申请 / 撤回接口，并显示审核状态与驳回原因', () => {
    expect(mine).toContain('studentShowcasesApi.requestPublic');
    expect(mine).toContain('studentShowcasesApi.cancelPublicRequest');
    expect(mine).toContain('studentShowcasesApi.mine');
    // 审核状态与驳回原因都要露出给��生
    expect(mine).toContain('publicRequestLabel');
    expect(mine).toContain('驳回原因');
  });

  it('学生页与工作台说明「成果默认不上首页」', () => {
    expect(mine).toContain('未通过时原因会显示在「我的成果」里');
    // 学生页与面板都点明「首页成果墙是另一批数据」
    expect(studentPage).toContain('与首页成果墙是两份数据');
    expect(mine).toContain('首页成果墙是另一批数据');
  });
});

describe('老师与管理员入口：学生成果审核', () => {
  it('两端都有独立的审核页；工作台不再挂成果面板（成果统一走成果页）', () => {
    expect(app).toContain('path="student-showcases"');
    expect(app).toContain("StudentShowcasesReviewPage role=\"admin\"");
    expect(app).toContain("StudentShowcasesReviewPage role=\"teacher\"");
    expect(reviewPage).toContain('ShowcaseReviewPanel');
    // V2.6.5：成果从成长工作台搬出去了，工作台里不该再有这两个面板
    expect(hub).not.toContain('ShowcaseReviewPanel');
    expect(hub).not.toContain('MyShowcasePanel');
  });

  it('面板分「待公开审核」与「学生成果」两个视图，并按角色调用不同接口', () => {
    expect(review).toContain('showcasesApi.reviewList');
    expect(review).toContain('showcasesApi.studentList');
    expect(review).toContain('待公开审核');
    expect(review).toContain('学生成果');
  });

  it('审核动作真的调了 review-public：通过可定可见性，驳回必须写原因', () => {
    expect(review).toContain('showcasesApi.reviewPublic');
    expect(review).toContain('驳回必须填写原因');
    expect(review).toContain('visibilityOptionsFor');
  });

  it('筛选条件覆盖班级 / 申请状态 / 可见性 / 关键词', () => {
    expect(review).toContain('class_name');
    expect(review).toContain('public_request');
    expect(review).toContain('visibility');
    expect(review).toContain('keyword');
  });
});

describe('后台成果管理页：公开申请筛选与审核', () => {
  it('列表支持按公开申请状态与关键词筛选', () => {
    expect(adminPage).toContain('public_request');
    expect(adminPage).toContain('requestFilter');
    expect(adminPage).toContain('公开申请状态');
  });

  it('表格里有公开申请列与通过 / 驳回操作', () => {
    expect(adminPage).toContain('publicRequestLabel');
    expect(adminPage).toContain('canReviewPublic');
    expect(adminPage).toContain('showcasesApi.reviewPublic');
    expect(adminPage).toContain('驳回必须填写原因');
  });
});

describe('接口层与工作台接线', () => {
  it('前端服务层暴露了六个新接口', () => {
    expect(resources).toContain('requestPublic');
    expect(resources).toContain('cancelPublicRequest');
    expect(resources).toContain('reviewList');
    expect(resources).toContain('studentList');
    expect(resources).toContain('reviewPublic');
    expect(resources).toContain('/request-public');
    expect(resources).toContain('/showcases/review');
    expect(resources).toContain('/showcases/students');
    expect(resources).toContain('/review-public');
  });

  it('工作台里没有成果页签与教程文案了（成果归成果页）', () => {
    expect(guide).not.toContain('showcase:');
    expect(guide).not.toContain("'showcase'");
    expect(hub).not.toContain("value: 'showcase'");
  });

  it('旧的 ?tab=showcase 链接跳到对应角色的成果页，不留空页签', () => {
    expect(hub).toContain("tabParam === 'showcase'");
    expect(hub).toContain('/student/my-showcases');
    expect(hub).toContain('/teacher/showcases');
    expect(hub).toContain('/admin/student-showcases');
  });
});

describe('V2.6.5：成果的新建归到成果页，且能指定归属学生', () => {
  it('教师有独立的成果页路由与侧边栏入口', () => {
    expect(app).toContain('path="showcases"');
    expect(app).toContain('TeacherShowcasesPage');
    expect(teacherShowcases).toContain('ShowcaseReviewPanel role="teacher"');
    expect(shell).toContain("'/teacher/showcases'");
  });

  it('新建成果弹窗能选归属学生，也能做不归属学生的平台成果', () => {
    expect(createModal).toContain('author_id');
    expect(createModal).toContain('useStudentOptions');
    // 两种归属口径都要有，且文案要说清区别
    expect(createModal).toContain('平台成果');
    expect(createModal).toContain('记给某个学生');
  });

  it('审核面板带「新建成果」入口，管理员成果页也能指定归属学生', () => {
    expect(review).toContain('ShowcaseCreateModal');
    expect(review).toContain('新建成果');
    expect(adminPage).toContain('author_id');
    expect(adminPage).toContain('useStudentOptions');
  });

  it('归属学生的成果不自动发布，公开要走学生申请与审核', () => {
    // 管理员页：scope=student 时不调 publish
    expect(adminPage).toContain("scope === 'platform'");
    expect(adminPage).toContain('visibility: \'school_only\'');
    // 共享弹窗同样按归属分可见性
    expect(createModal).toContain("visibility = 'school_only'");
  });
});
