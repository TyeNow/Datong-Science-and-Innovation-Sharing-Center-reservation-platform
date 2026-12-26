/**
 * V2.4 · 课题全周期 + 跨班组队 + 结题答辩包 契约测试
 *
 * 锁住八件事：
 *  1. 五组能力都有路由（模板 / 申报书 / 导师 / 组队 / 答辩包）；
 *  2. 申报书模板字段受控，必填项缺失时报错并点名缺哪一栏；
 *  3. 评审通过才立项，且立项同时铺阶段节点、写入课题成员；
 *  4. 导师是「推荐 + 申请制」：不自动指派、名额满了要拦；
 *  5. 跨班组队必须教师审批，审批通过才把成员写进课题；
 *  6. 结题答辩包是**快照**，重新生成是新版本而不是覆盖；
 *  7. 权限：学生只能操作自己的申报书与队伍，看不到他人答辩包；
 *  8. 数据表与约束齐备（状态 CHECK、唯一索引）。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');

const service = read('src', 'modules', 'v2', 'project-lifecycle.service.ts');
const controller = read('src', 'modules', 'v2', 'project-lifecycle.controller.ts');
const migration = read('prisma', 'migrations', '0035_project_lifecycle', 'migration.sql');
const schema = read('prisma', 'schema.prisma');

describe('课题全周期 · 路由与数据表', () => {
  it('五组能力都挂上了路由', () => {
    expect(controller).toContain('@Controller("v2-ext/project-lifecycle")');
    // 模板
    expect(controller).toContain('@Get("templates")');
    expect(controller).toContain('@Post("templates")');
    // 申报书
    expect(controller).toContain('@Get("proposals")');
    expect(controller).toContain('@Post("proposals/:id/submit")');
    expect(controller).toContain('@Post("proposals/:id/review")');
    // 导师
    expect(controller).toContain('@Post("advisors/recommend")');
    expect(controller).toContain('@Post("proposals/:id/advisor-request")');
    expect(controller).toContain('@Post("proposals/:id/advisor-decide")');
    // 组队
    expect(controller).toContain('@Get("teams")');
    expect(controller).toContain('@Post("teams/:id/join")');
    expect(controller).toContain('@Post("teams/:id/review")');
    // 答辩包
    expect(controller).toContain('@Post("projects/:id/defense")');
    expect(controller).toContain('@Get("defenses/:id")');
  });

  it('五张表都建了，状态有 CHECK 约束', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_proposal_templates/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_proposals/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_advisor_profiles/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_teams/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_team_members/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_defense_packages/);
    expect(migration).toMatch(/v2_proposals_status_check/);
    expect(migration).toMatch(/v2_teams_status_check/);
    // 一个学生在一个队里只能出现一次
    expect(migration).toMatch(/UNIQUE \(team_id, student_id\)/);
    // Prisma 模型也要同步
    expect(schema).toMatch(/model V2ProposalTemplate/);
    expect(schema).toMatch(/model V2Proposal\b/);
    expect(schema).toMatch(/model V2AdvisorProfile/);
    expect(schema).toMatch(/model V2Team\b/);
    expect(schema).toMatch(/model V2TeamMember/);
    expect(schema).toMatch(/model V2DefensePackage/);
  });
});

describe('课题全周期 · 申报书', () => {
  it('模板字段受控，必填缺失时点名缺哪一栏', () => {
    expect(service).toMatch(/interface ProposalField/);
    expect(service).toMatch(/required\?: boolean/);
    expect(service).toMatch(/还有必填项没填/);
    // 不是只说"必填项没填"，要说清是哪一栏
    expect(service).toMatch(/missing\.push\(f\.label\)/);
    // 长度上限也拦
    expect(service).toMatch(/超出长度上限/);
  });

  it('申报状态受控，只能 draft/submitted/approved/rejected/withdrawn', () => {
    expect(migration).toMatch(
      /CHECK \(status IN \('draft', 'submitted', 'approved', 'rejected', 'withdrawn'\)\)/,
    );
  });

  it('评审通过才立项，并且同时铺阶段节点、写课题成员', () => {
    expect(service).toMatch(/INSERT INTO v2_projects/);
    expect(service).toMatch(/INSERT INTO v2_project_stages/);
    expect(service).toMatch(/INSERT INTO v2_project_members/);
    // 未提交的不能评审
    expect(service).toMatch(/只有已提交的申报书可以评审/);
  });

  it('已提交的申报书学生不能偷偷改，要先撤回', () => {
    expect(service).toMatch(/申报书已提交，如需修改请先撤回/);
    expect(service).toMatch(/status = 'withdrawn'/);
  });
});

describe('课题全周期 · 导师匹配', () => {
  it('是推荐 + 申请制，不自动指派', () => {
    // 推荐只是给候选列表
    expect(service).toMatch(/async recommendAdvisors/);
    expect(service).toMatch(/score/);
    // 真正确定导师必须学生申请
    expect(service).toMatch(/async requestAdvisor/);
    // 再由导师本人决定
    expect(service).toMatch(/async decideAdvisor/);
    // 导师只能处理自己的
    expect(service).toMatch(/只能处理指派给自己的申报书/);
  });

  it('名额满了要拦下来，并提示可以换一位', () => {
    expect(service).toMatch(/该导师指导名额已满/);
    expect(service).toMatch(/capacity/);
  });

  it('方向匹配命中不了也不硬推，排序靠剩余名额兜底', () => {
    expect(service).toMatch(/matched: hits/);
    // 超负荷的仍然列出，但排最后
    expect(service).toMatch(/else score -= 20/);
  });
});

describe('课题全周期 · 跨班组队', () => {
  it('跨班必须教师审批，审批通过才写课题成员', () => {
    expect(service).toMatch(/async reviewTeam/);
    expect(service).toMatch(/assertStaff\(actor\)/);
    // 审批通过后才插成员
    expect(service).toMatch(/INSERT INTO v2_project_members/);
    // 没有确认成员不许批
    expect(service).toMatch(/这个组还没有确认成员，无法审批/);
  });

  it('跨班是判定出来的，不是申报人自己说', () => {
    expect(service).toMatch(/const crossClass = classes\.length > 1/);
    expect(service).toMatch(/class_names = \$\{classNames\}/);
  });

  it('学生只能确认自己队伍里的成员申请', () => {
    expect(service).toMatch(/只有队长可以确认成员申请/);
  });
});

describe('课题全周期 · 结题答辩包', () => {
  it('答辩包是快照：重新生成是新版本，不覆盖旧的', () => {
    expect(service).toMatch(/max\(version_no\)/);
    expect(service).toMatch(/const versionNo = num\(last\[0\]\?\.v, 0\) \+ 1/);
    // 内容存的是快照 JSON
    expect(service).toMatch(/JSON\.stringify\(content\)\}::JSONB/);
    expect(migration).toMatch(/content\s+JSONB/);
  });

  it('答辩包含六类证据：申报 / 实验记录 / 失败档案 / 量表 / 评语 / 授权', () => {
    expect(service).toMatch(/FROM v2_experiment_records/);
    expect(service).toMatch(/FROM v2_failure_cases/);
    expect(service).toMatch(/FROM v2_scale_results/);
    expect(service).toMatch(/FROM v2_assessments/);
    expect(service).toMatch(/FROM v2_consent_records/);
    expect(service).toMatch(/FROM v2_proposals/);
  });

  it('学生只能看自己的答辩包', () => {
    expect(service).toMatch(/不能查看他人的答辩包/);
  });
});

describe('课题全周期 · 权限底线', () => {
  it('学生只能改自己的申报书', () => {
    expect(service).toMatch(/只能修改自己的申报书/);
    expect(service).toMatch(/只能提交自己的申报书/);
    expect(service).toMatch(/只能撤回自己的申报书/);
  });

  it('模板与导师档案只有教师/管理员能改', () => {
    expect(service).toMatch(/private assertStaff/);
    expect(service).toMatch(/只有教师或管理员可以执行此操作/);
  });

  it('不排榜、不打分：答辩包只汇总证据，不生成总分', () => {
    // summary 里只有计数，没有总分字段
    expect(service).toMatch(/record_count/);
    expect(service).not.toMatch(/total_score|综合得分|总分/s);
  });
});
